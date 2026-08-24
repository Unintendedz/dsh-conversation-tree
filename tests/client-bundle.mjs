import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

async function loadBundle(reactOverride) {
  const code = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  let handoff
  const react = reactOverride ?? new Proxy({}, { get: (_target, key) => {
    if (key === 'createElement') return (...args) => ({ args })
    return () => undefined
  } })
  const context = {
    window: {
      __ModuleLoader__: {
        load(record) {
          handoff = record
        },
      },
    },
    console,
    AbortController,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, context, { filename: 'dsh-conversation-tree/client.js' })
  assert.ok(handoff)
  const exports = handoff.factory((id) => {
    if (id === 'react') return react
    if (id === 'react-dom') return { createPortal: child => child }
    if (id === 'react/jsx-runtime') {
      return { jsx: (...args) => ({ args }), jsxs: (...args) => ({ args }), Fragment: Symbol('Fragment') }
    }
    throw new Error(`unexpected browser external: ${id}`)
  })
  return { handoff, exports }
}

function createHookHarness() {
  const slots = []
  let cursor = 0
  let pending = []
  const sameDeps = (left, right) => left?.length === right?.length
    && left.every((value, index) => Object.is(value, right[index]))
  const react = new Proxy({
    useState(initial) {
      const index = cursor++
      if (slots[index]?.kind !== 'state') {
        slots[index] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      }
      return [slots[index].value, next => {
        slots[index].value = typeof next === 'function' ? next(slots[index].value) : next
      }]
    },
    useEffect(effect, deps) {
      const index = cursor++
      const previous = slots[index]
      if (previous?.kind === 'effect' && sameDeps(previous.deps, deps)) return
      pending.push(() => {
        previous?.cleanup?.()
        slots[index] = { kind: 'effect', deps, cleanup: effect() }
      })
    },
    useMemo(factory) {
      cursor++
      return factory()
    },
    useRef(initial) {
      const index = cursor++
      if (slots[index]?.kind !== 'ref') slots[index] = { kind: 'ref', current: initial }
      return slots[index]
    },
  }, { get: (target, key) => target[key] ?? (() => undefined) })
  return {
    react,
    render(Component, props) {
      cursor = 0
      pending = []
      const result = Component(props)
      const effects = pending
      pending = []
      for (const effect of effects) effect()
      return result
    },
  }
}

function workspaceProjection(initial = { archivedSessionIds: [] }) {
  let snapshot = initial
  const listeners = new Set()
  return {
    list: {
      getSnapshot: () => snapshot,
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
      set(next) { snapshot = next; for (const listener of listeners) listener() },
    },
  }
}

test('browser artifact hands off a zero-surprise DSH client plugin', async () => {
  const { handoff, exports } = await loadBundle()
  assert.equal(handoff.id, 'dsh-conversation-tree')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(Array.from(exports.inject), [
    'slots', 'sessions', 'workspaces', 'locale', 'connection', 'conversationEvents', 'modelDirectories',
  ])
  assert.equal(typeof exports.conversationTreeStats, 'function')
  assert.equal(typeof exports.selectTurnActions, 'function')
  assert.equal(typeof exports.interruptedTurnActionsDefinition, 'object')
})

test('client apply puts prompt editing on the user turn and reply actions in the assistant action strip', async () => {
  const { exports } = await loadBundle()
  const registrations = []
  const definitions = []
  const localeCalls = []
  const sessionStore = {}
  const ctx = {
    effect(start) { return start() },
    locale: {
      register(namespace, dictionaries) { localeCalls.push({ namespace, dictionaries }); return () => {} },
      bind() { return key => key },
    },
    conversationEvents: {
      register(definition) { definitions.push(definition); return () => {} },
    },
    modelDirectories: { directoryFor() { throw new Error('not used') } },
    workspaces: workspaceProjection(),
    slots: {
      inject(_name, mount) { return mount() },
      entries(name) { return name === 'conversation.session' ? [{ store: sessionStore }] : [] },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    sessions: {
      list: { getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} },
      async refresh() {},
      open() {},
    },
    connection: { rpc: { async call() { return { ok: true, value: {} } } } },
  }
  exports.apply(ctx)

  assert.equal(localeCalls[0].namespace, 'dsh-conversation-tree')
  assert.deepEqual(registrations.map(row => row.options.name), [
    'conversation.view',
    'conversation.chat.turnTail',
    'conversation.chat.assistant-actions',
    'conversation.chat.node',
    'conversation.session.header.actions',
  ])
  assert.deepEqual(definitions.map(definition => definition.kind), [
    'dsh-conversation-tree-interrupted-actions',
  ])
  assert.equal(registrations[0].options.id, 'branches')
  assert.equal(registrations[0].options.label(), 'view.tree')
  assert.equal(typeof registrations[0].options.inject().loadNavigation, 'function')
  assert.deepEqual(JSON.parse(JSON.stringify(registrations[1].options.select({
    turn: { turn: 3, status: 'closed', data: { get: key => key === 'turn-tail' ? { closing: {} } : undefined } },
  }))), { turn: 3 })
  assert.deepEqual(JSON.parse(JSON.stringify(registrations[1].options.select({
    turn: { turn: 4, status: 'closed', data: { get: () => undefined } },
  }))), { turn: 4 })
  assert.equal(registrations[1].options.select({
    turn: { turn: 5, status: 'open', data: { get: () => undefined } },
  }), null)
  assert.equal(registrations[2].options.id, 'branch-actions')
  assert.equal(registrations[2].options.order, 20)
  assert.equal(registrations[3].options.key, 'dsh-conversation-tree-interrupted-actions')
})

test('client projection folds plugin branches without hiding native forks', async () => {
  const { exports } = await loadBundle()
  const workspaces = workspaceProjection({ items: [], archivedSessionIds: ['host-archived'] })
  const ctx = {
    effect(start) { return start() },
    conversationEvents: { register: () => () => {} },
    modelDirectories: { directoryFor() { throw new Error('not used') } },
    workspaces,
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      entries: name => name === 'conversation.session' ? [{ store: {} }] : [],
      register: () => () => {},
    },
    sessions: {
      list: {
        getSnapshot: () => ({
          ids: ['root', 'child', 'native-fork'],
          current: 'child',
          byId: {
            root: { id: 'root', updatedAt: 1 },
            child: {
              id: 'child', parentId: 'root', updatedAt: 2,
              projectionValues: { 'dsh-conversation-tree': 'child' },
            },
            'native-fork': {
              id: 'native-fork', parentId: 'child', updatedAt: 3,
              projectionValues: { 'dsh-conversation-tree': 'child' },
            },
          },
        }),
        subscribe: () => () => {},
      },
      refresh: async () => {},
      open() {},
    },
    connection: { rpc: { async call() { return { ok: true, value: {} } } } },
  }

  exports.apply(ctx)

  assert.deepEqual(Array.from(workspaces.list.getSnapshot().archivedSessionIds), [
    'host-archived', 'root',
  ])
})

test('injected branch transport refreshes only when the pushed child is not listed yet', async () => {
  const { exports } = await loadBundle()
  const calls = []
  let listed = false
  const sessionStore = {}
  const ctx = {
    effect(start) { return start() },
    conversationEvents: { register: () => () => {} },
    modelDirectories: {
      directoryFor(id) {
        assert.equal(id, 'source')
        return {
          store: { getSnapshot: () => ({
            current: { provider: 'cloud', model: 'model-b', reasoningEffort: 'max' },
          }) },
        }
      },
    },
    workspaces: workspaceProjection(),
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      entries(name) { return name === 'conversation.session' ? [{ store: sessionStore }] : [] },
      register(options) { calls.push({ type: 'register', options }); return () => {} },
    },
    sessions: {
      list: {
        getSnapshot: () => ({ ids: listed ? ['child'] : [], byId: listed ? { child: { id: 'child' } } : {} }),
        subscribe: () => () => {},
      },
      async refresh() { calls.push({ type: 'refresh' }); listed = true },
      open(id) { calls.push({ type: 'open', id }) },
    },
    connection: {
      rpc: {
        async call(channel, endpoint, payload) {
          calls.push({ type: 'rpc', channel, endpoint, payload })
          return { ok: true, value: { sessionId: 'child', mode: 'generate' } }
        },
      },
    },
  }
  exports.apply(ctx)
  const actionEntry = calls.find(call => call.type === 'register' && call.options.name === 'conversation.chat.turnTail')
  const injected = actionEntry.options.inject()
  const result = await injected.createBranch({ sessionId: 'source', action: 'regenerate', turn: 2 })
  await injected.openBranch(result.value.sessionId)

  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter(call => call.type !== 'register'))), [
    {
      type: 'rpc', channel: '/dsh-conversation-tree', endpoint: 'branch',
      payload: {
        sessionId: 'source', action: 'regenerate', turn: 2,
        modelSelection: { provider: 'cloud', model: 'model-b', reasoningEffort: 'max' },
      },
    },
    { type: 'refresh' },
    { type: 'open', id: 'child' },
  ])
})

test('tree reloads navigation when a generating branch settles', async () => {
  const hooks = createHookHarness()
  const { exports } = await loadBundle(hooks.react)
  const registrations = []
  const sessionStore = {}
  let running = true
  let navigationCalls = 0
  const ctx = {
    effect(start) { return start() },
    conversationEvents: { register: () => () => {} },
    modelDirectories: { directoryFor() { throw new Error('not used') } },
    workspaces: workspaceProjection(),
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      entries(name) { return name === 'conversation.session' ? [{ store: sessionStore }] : [] },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    sessions: {
      list: { getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} },
      async refresh() {},
      open() {},
    },
    connection: { rpc: { async call(_channel, endpoint) {
      if (endpoint === 'navigation') navigationCalls++
      return { ok: true, value: { tree: null } }
    } } },
  }
  exports.apply(ctx)
  const treeEntry = registrations.find(row => row.options.name === 'conversation.view')
  const props = {
    sessionId: 'child',
    useSession: select => select({ running }),
    openSession() {},
    t: key => key,
    ...treeEntry.options.inject(),
  }

  hooks.render(treeEntry.component, props)
  await new Promise(resolve => setImmediate(resolve))
  running = false
  hooks.render(treeEntry.component, props)
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(navigationCalls, 2)
})

test('inline branch navigation activates Chat in the target session', async () => {
  const hooks = createHookHarness()
  const { exports } = await loadBundle(hooks.react)
  const registrations = []
  const calls = []
  const sessionStore = {}
  const ctx = {
    effect(start) { return start() },
    conversationEvents: { register: () => () => {} },
    modelDirectories: { directoryFor() { throw new Error('not used') } },
    workspaces: workspaceProjection(),
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      entries(name) { return name === 'conversation.session' ? [{ store: sessionStore }] : [] },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    sessions: {
      list: {
        getSnapshot: () => ({ ids: ['child'], byId: { child: { id: 'child' } } }),
        subscribe: () => () => {},
      },
      async refresh() {},
      open(id) { calls.push({ type: 'open', id }) },
    },
    connection: { rpc: { async call() { return { ok: true, value: {} } } } },
  }
  exports.apply(ctx)
  const actionsEntry = registrations.find(row => row.options.name === 'conversation.chat.turnTail')
  await actionsEntry.options.inject().openBranch('child')
  const guardEntry = registrations.find(row => row.options.id === 'branch-chat-navigation')
  assert.ok(guardEntry)
  assert.equal(guardEntry.options.store, sessionStore)
  hooks.render(guardEntry.component, {
    sessionId: 'child',
    ...guardEntry.options.inject('child', { setView: view => { calls.push({ type: 'view', view }) } }),
  })

  assert.deepEqual(calls, [
    { type: 'open', id: 'child' },
    { type: 'view', view: 'chat' },
  ])
})
