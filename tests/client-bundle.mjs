import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

async function loadBundle(reactOverride, globals = {}) {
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
    ...globals,
  }
  vm.runInNewContext(code, context, { filename: 'dsh-conversation-tree/client.js' })
  assert.ok(handoff)
  const exports = handoff.factory((id) => {
    if (id === 'react') return react
    if (id === 'react-dom') return { createPortal: (portal, target) => ({ portal, target }) }
    if (id === 'react/jsx-runtime') {
      return { jsx: (...args) => ({ args }), jsxs: (...args) => ({ args }), Fragment: Symbol('Fragment') }
    }
    throw new Error(`unexpected browser external: ${id}`)
  })
  return { handoff, exports }
}

function jsxNodes(value, found = []) {
  if (Array.isArray(value)) {
    for (const item of value) jsxNodes(item, found)
    return found
  }
  if (value === null || typeof value !== 'object') return found
  if ('portal' in value) {
    found.push(value)
    jsxNodes(value.portal, found)
    return found
  }
  if (Array.isArray(value.args)) {
    const [type, props] = value.args
    found.push({ type, props })
    jsxNodes(props?.children, found)
  }
  return found
}

function createHookHarness({ mountRef } = {}) {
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
      for (const node of jsxNodes(result)) {
        if (node.props?.['data-ct-pending-root'] && node.props.ref) node.props.ref.current = mountRef
      }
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
    },
    hostSnapshot: () => snapshot,
    hostUpdate(next) { snapshot = next; for (const listener of listeners) listener() },
  }
}

test('browser artifact hands off a zero-surprise DSH client plugin', async () => {
  const { handoff, exports } = await loadBundle()
  assert.equal(handoff.id, 'dsh-conversation-tree')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(Array.from(exports.inject), [
    'slots', 'sessions', 'workspaces', 'locale', 'connection', 'uiConversation', 'modelDirectories',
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
  const pendingSnapshot = { queue: [], subagent: null }
  const sessionScope = { sessionId: 'source' }
  const ctx = {
    effect(start) { return start() },
    locale: {
      register(namespace, dictionaries) { localeCalls.push({ namespace, dictionaries }); return () => {} },
      bind() { return key => key },
    },
    uiConversation: { events: {
      register(definition) { definitions.push(definition); return () => {} },
    } },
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
      scope: id => id === 'source' ? sessionScope : undefined,
      sessionOf: scope => scope === sessionScope ? { getSnapshot: () => pendingSnapshot } : undefined,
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
  const injected = registrations[4].options.inject('source', {})
  assert.equal(injected.getPendingSnapshot(), pendingSnapshot, 'native scoped session face supplies the authoritative queue')
  assert.equal(registrations[4].options.inject('removed', {}).getPendingSnapshot(), undefined)
})

function pendingRows(count) {
  const rows = Array.from({ length: count }, () => {
    const attributes = new Map()
    const nativeButton = { className: 'native-copy-button' }
    const actions = { querySelector: () => nativeButton }
    const stack = { lastElementChild: { className: 'native-bubble', hasAttribute: () => false } }
    return { firstElementChild: stack, lastElementChild: actions,
      setAttribute: (key, value) => attributes.set(key, value),
      removeAttribute: key => attributes.delete(key), getAttribute: key => attributes.get(key),
    }
  })
  const scope = { querySelectorAll: () => rows }
  return { rows, scope, mountRef: { closest: () => scope } }
}

test('waiting input actions use the native bubble toolbar and edit the exact item while running', async () => {
  const dom = pendingRows(2)
  const hooks = createHookHarness(dom)
  const { exports } = await loadBundle(hooks.react)
  assert.ok(exports.PendingInputControls, 'the bundle must provide controls for waiting steering messages')
  const queue = [
    { id: 'one', placement: 'steering', content: [{ type: 'text', text: 'Same text' }], text: 'Same text' },
    { id: 'two', placement: 'steering', content: [{ type: 'text', text: 'Same text' }], text: 'Same text' },
    { id: 'native-queued', placement: 'queued', content: [{ type: 'text', text: 'Native' }], text: 'Native' },
    { id: 'hidden', placement: 'context', content: [{ type: 'text', text: 'Hidden' }], text: 'Hidden' },
  ]
  let snapshot = { running: true, subagent: null, queue }
  const calls = []
  let finish
  const props = {
    sessionId: 'source', useSession: select => select(snapshot), getPendingSnapshot: () => snapshot, t: key => key,
    updatePendingInput: payload => { calls.push(payload); return new Promise(resolve => { finish = resolve }) },
  }
  const render = () => jsxNodes(hooks.render(exports.PendingInputControls, props))
  render()
  let nodes = render()
  assert.equal(nodes.some(node => node.type === 'section'), false, 'do not add a second queue panel')
  assert.ok(nodes.some(node => node.target === dom.rows[1].lastElementChild), 'actions mount beside native Copy')
  const edits = nodes.filter(node => node.type === 'button' && node.props['aria-label'] === 'pending.edit')
  assert.equal(edits.length, 2)
  assert.ok(edits[1].props.className.includes('native-copy-button'))
  edits[1].props.onClick()
  nodes = render()
  assert.ok(nodes.some(node => node.target === dom.rows[1].firstElementChild), 'editor mounts inside the original bubble stack')
  assert.ok(nodes.filter(node => node.props?.['data-ct-pending-action']).every(node => node.props.disabled), 'another message action must not discard the open draft')
  assert.equal(nodes.find(node => node.type === 'textarea').props.value, 'Same text')
  nodes.find(node => node.type === 'textarea').props.onChange({ target: { value: 'Changed\n中文' } })
  nodes = render()
  nodes.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  nodes.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ sessionId: 'source', itemId: 'two', action: 'edit', text: 'Changed\n中文', expectedText: 'Same text' }])
  assert.equal(render().find(node => node.type === 'textarea').props.disabled, true)
  finish({ ok: false, error: { code: 'queue-item-not-found', message: 'claimed' } })
  await new Promise(resolve => setImmediate(resolve))
  snapshot = { ...snapshot, queue: [queue[0]] }
  dom.rows.pop()
  render()
  nodes = render()
  assert.equal(nodes.find(node => node.type === 'textarea').props.value, 'Changed\n中文')
  assert.equal(nodes.find(node => node.type === 'button' && node.props.type === 'submit').props.disabled, true)
  assert.ok(nodes.some(node => node.props?.role === 'alert'))
})

test('waiting attachment controls can withdraw one item and cancel editing without a mutation', async () => {
  const dom = pendingRows(1)
  const hooks = createHookHarness(dom)
  const { exports } = await loadBundle(hooks.react)
  assert.ok(exports.PendingInputControls, 'waiting messages must expose withdrawal and inline edit cancellation')
  const item = { id: 'file', placement: 'steering', text: null, content: [
    { type: 'text', text: 'With attachment' }, { type: 'file', attachment: { name: 'synthetic.txt' } },
  ] }
  let snapshot = { running: true, subagent: null, queue: [item] }
  const calls = []
  const props = {
    sessionId: 'source', useSession: select => select(snapshot), getPendingSnapshot: () => snapshot, t: key => key,
    updatePendingInput: async payload => { calls.push(payload); return { ok: true, value: { accepted: true } } },
  }
  const render = () => jsxNodes(hooks.render(exports.PendingInputControls, props))
  render()
  render().find(node => node.type === 'button' && node.props['aria-label'] === 'pending.edit').props.onClick()
  let nodes = render()
  assert.equal(nodes.find(node => node.type === 'textarea').props.value, 'With attachment')
  nodes.find(node => node.type === 'form').props.onKeyDown({ key: 'Escape', preventDefault() {} })
  assert.equal(render().some(node => node.type === 'textarea'), false)
  assert.deepEqual(calls, [])
  render().find(node => node.type === 'button' && node.props['aria-label'] === 'pending.remove').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ sessionId: 'source', itemId: 'file', action: 'remove' }])
  snapshot = { ...snapshot, subagent: { address: { mode: 'continuable' } } }
  assert.equal(render().some(node => node.type === 'button'), false, 'the plugin must not mutate delegated sessions')
})

test('pending bubble binding excludes local echoes and refuses stale or rebound DOM rows', async () => {
  const { exports } = await loadBundle()
  assert.ok(exports.findPendingInputSeats, 'waiting controls need a scoped native bubble adapter')
  const { rows, scope } = pendingRows(2)
  let selector
  scope.querySelectorAll = value => { selector = value; return rows }
  const items = [{ id: 'one' }, { id: 'two' }]
  const bindings = new WeakMap()
  const seats = exports.findPendingInputSeats(scope, items, bindings)
  assert.ok(selector.includes(':not([data-submission-echo])'))
  assert.equal(seats[0].row, rows[0])
  assert.equal(seats[1].id, 'two')
  assert.equal(exports.findPendingInputSeats(scope, [items[0]], bindings).length, 0)
  assert.equal(exports.findPendingInputSeats(scope, [items[1], items[0]], bindings).length, 0, 'never remap a reused row to another message')
})

test('client projection folds plugin branches without hiding native forks', async () => {
  const { exports } = await loadBundle()
  const initial = { items: [], archivedSessionIds: ['host-archived'] }
  const workspaces = workspaceProjection(initial)
  const originalRead = workspaces.list.getSnapshot
  const originalSubscribe = workspaces.list.subscribe
  const disposers = []
  let current = 'child'
  const sessionListeners = new Set()
  const ctx = {
    effect(start) { const dispose = start(); disposers.push(dispose); return dispose },
    uiConversation: { events: { register: () => () => {} } },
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
          current,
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
        subscribe(listener) { sessionListeners.add(listener); return () => sessionListeners.delete(listener) },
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
  assert.equal(workspaces.hostSnapshot(), initial, 'view projection must not mutate the Host workspace snapshot')
  let invalidations = 0
  const unsubscribe = workspaces.list.subscribe(() => invalidations++)
  current = 'root'
  for (const listener of sessionListeners) listener()
  assert.equal(invalidations, 1)
  assert.deepEqual(Array.from(workspaces.list.getSnapshot().archivedSessionIds), ['host-archived', 'child'])
  const archived = { items: [], archivedSessionIds: ['host-archived', 'root'] }
  workspaces.hostUpdate(archived)
  assert.equal(invalidations, 2)
  assert.deepEqual(Array.from(workspaces.list.getSnapshot().archivedSessionIds), ['host-archived', 'root', 'child'])
  assert.equal(workspaces.hostSnapshot(), archived)
  unsubscribe()
  for (const dispose of disposers.reverse()) dispose?.()
  assert.equal(workspaces.list.getSnapshot, originalRead)
  assert.equal(workspaces.list.subscribe, originalSubscribe)
  assert.equal(workspaces.list.getSnapshot(), archived)
  assert.equal(sessionListeners.size, 0)
})

test('injected branch transport refreshes only when the pushed child is not listed yet', async () => {
  const { exports } = await loadBundle()
  const calls = []
  let listed = false
  const sessionStore = {}
  const ctx = {
    effect(start) { return start() },
    uiConversation: { events: { register: () => () => {} } },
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

test('injected branch transport preserves an explicitly selected edit model', async () => {
  const { exports } = await loadBundle()
  const registrations = []
  const calls = []
  const sessionStore = {}
  const ctx = {
    effect(start) { return start() },
    uiConversation: { events: { register: () => () => {} } },
    modelDirectories: {
      directoryFor() { throw new Error('explicit selection must not read the current model') },
    },
    workspaces: workspaceProjection(),
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      entries(name) { return name === 'conversation.session' ? [{ store: sessionStore }] : [] },
      register(options) { registrations.push(options); return () => {} },
    },
    sessions: {
      list: { getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} },
      async refresh() {},
      open() {},
    },
    connection: {
      rpc: {
        async call(channel, endpoint, payload) {
          calls.push({ channel, endpoint, payload })
          return { ok: true, value: { sessionId: 'child', mode: 'generate' } }
        },
      },
    },
  }
  exports.apply(ctx)
  const actions = registrations.find(options => options.name === 'conversation.chat.turnTail')
  const modelSelection = { provider: 'edge', model: 'model-c', reasoningEffort: 'high' }

  await actions.inject().createBranch({
    sessionId: 'source', action: 'edit-user', turn: 2, text: 'Edited prompt', modelSelection,
  })

  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), {
    channel: '/dsh-conversation-tree',
    endpoint: 'branch',
    payload: {
      sessionId: 'source', action: 'edit-user', turn: 2, text: 'Edited prompt', modelSelection,
    },
  })
})

test('prompt editing mounts over the original message instead of opening a body dialog', async () => {
  const hooks = createHookHarness()
  const actionSeat = { kind: 'native-actions' }
  const attributes = new Map()
  const row = {
    getAttribute(name) { return name === 'data-chat-anchor-key' ? 'u1' : attributes.get(name) },
    setAttribute(name, value) { attributes.set(name, value) },
    removeAttribute(name) { attributes.delete(name) },
    querySelector(selector) {
      assert.equal(selector, '[data-slot="conversation.chat.node"]')
      return { firstElementChild: { lastElementChild: actionSeat } }
    },
  }
  const body = { kind: 'document-body' }
  const document = {
    body,
    querySelector: () => ({}),
    querySelectorAll(selector) {
      assert.equal(selector, '[data-chat-anchor-key]')
      return [row]
    },
  }
  const { exports } = await loadBundle(hooks.react, { document })
  const userNode = {
    key: 'u1',
    kind: 'user',
    location: { kind: 'turn', turn: { turn: 3, status: 'closed' } },
    data: { content: [{ type: 'text', text: 'Original prompt' }] },
  }
  const snapshot = {
    running: false,
    chat: {
      locations: { getTurn: turn => turn === 3 ? ['u1'] : [] },
      nodes: { get: key => key === 'u1' ? userNode : undefined },
    },
  }
  const props = {
    matched: { turn: 3 },
    sessionId: 'source',
    useSession: select => select({ running: snapshot.running }),
    useChat: select => select(snapshot.chat),
    createBranch: async () => ({ ok: true, value: { sessionId: 'child' } }),
    loadNavigation: async () => ({ ok: true, value: { user: {}, assistant: {} } }),
    openBranch: async () => {},
    getModelDirectory: () => ({
      store: { getSnapshot: () => ({ current: null, groups: [], status: 'idle', error: null }), subscribe: () => () => {} },
      load: async () => {},
    }),
    t: key => key,
  }

  hooks.render(exports.UserBranchActions, props)
  let rendered = hooks.render(exports.UserBranchActions, props)
  const edit = jsxNodes(rendered).find(node => node.type?.name === 'EditButton' && node.props?.label === 'action.editUser')
  assert.ok(edit)
  edit.props.onClick()
  rendered = hooks.render(exports.UserBranchActions, props)
  const portals = jsxNodes(rendered).filter(node => 'portal' in node)
  const editor = portals.find(portal => portal.target === row)

  assert.ok(editor, 'the inline editor should replace the original message row')
  assert.equal(portals.some(portal => portal.target === body), false)
  assert.equal(editor.portal.args[1].initialText, 'Original prompt')
})

test('reply editing mounts over the original assistant message', async () => {
  const hooks = createHookHarness()
  const attributes = new Map()
  const row = {
    getAttribute(name) { return name === 'data-chat-anchor-key' ? 'a1' : attributes.get(name) },
    setAttribute(name, value) { attributes.set(name, value) },
    removeAttribute(name) { attributes.delete(name) },
  }
  const body = { kind: 'document-body' }
  const document = {
    body,
    querySelector: () => ({}),
    querySelectorAll(selector) {
      assert.equal(selector, '[data-chat-anchor-key]')
      return [row]
    },
  }
  const { exports } = await loadBundle(hooks.react, { document })
  const turn = { turn: 3, status: 'closed' }
  const nodes = new Map([
    ['u1', {
      key: 'u1', kind: 'user', location: { kind: 'turn', turn },
      data: { content: [{ type: 'text', text: 'Original prompt' }] },
    }],
    ['a1', {
      key: 'a1', kind: 'assistant-step', location: { kind: 'turn', turn },
      data: {
        status: 'settled',
        blocks: [{ kind: 'text', text: 'Original reply' }],
        finalNode: { seq: 12, messageId: 'reply-final' },
      },
    }],
  ])
  const snapshot = {
    running: false,
    chat: {
      locations: { getTurn: value => value === 3 ? ['u1', 'a1'] : [] },
      nodes: { get: key => nodes.get(key), values: () => nodes.values() },
    },
  }
  const props = {
    messageId: 'reply-final',
    sessionId: 'source',
    useSession: select => select({ running: snapshot.running }),
    useChat: select => select(snapshot.chat),
    createBranch: async () => ({ ok: true, value: { sessionId: 'child' } }),
    loadNavigation: async () => ({ ok: true, value: { user: {}, assistant: {} } }),
    openBranch: async () => {},
    getModelDirectory: () => ({
      store: { getSnapshot: () => ({ current: null, groups: [], status: 'idle', error: null }), subscribe: () => () => {} },
      load: async () => {},
    }),
    t: key => key,
  }

  let rendered = hooks.render(exports.AssistantBranchActions, props)
  const edit = jsxNodes(rendered).find(node => node.type?.name === 'EditButton' && node.props?.label === 'action.editAssistant')
  assert.ok(edit)
  edit.props.onClick()
  rendered = hooks.render(exports.AssistantBranchActions, props)
  const portals = jsxNodes(rendered).filter(node => 'portal' in node)
  const editor = portals.find(portal => portal.target === row)

  assert.ok(editor, 'the inline editor should replace the original assistant message row')
  assert.equal(portals.some(portal => portal.target === body), false)
  assert.equal(editor.portal.args[1].initialText, 'Original reply')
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
    uiConversation: { events: { register: () => () => {} } },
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
    uiConversation: { events: { register: () => () => {} } },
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

test('cold seeded branches fold after a bounded provenance read without changing native forks or Host archives', async () => {
  const { exports } = await loadBundle()
  const raw = { items: [], archivedSessionIds: [] }
  const workspaces = workspaceProjection(raw)
  const list = { ids: ['root', 'child', 'native'], current: 'root', byId: {
    root: { id: 'root', updatedAt: 1 },
    child: { id: 'child', parentId: 'root', updatedAt: 2 },
    native: { id: 'native', parentId: 'child', updatedAt: 3 },
  } }
  const requests = []
  const cleanups = []
  const ctx = {
    effect(start) { const dispose = start(); cleanups.push(dispose); return dispose },
    sessions: { list: { getSnapshot: () => list, subscribe: () => () => {} } },
    workspaces,
    uiConversation: { events: { register: () => () => {} } },
    locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject(_key, start) { return start() }, entries: () => [{ store: {} }], register: () => () => {} },
    connection: { rpc: { async call(channel, endpoint, payload) {
      requests.push({ channel, endpoint, ids: Array.from(payload.sessionIds) })
      return { ok: true, value: { child: true, native: false } }
    } } },
  }
  exports.apply(ctx)
  let invalidations = 0
  const dispose = workspaces.list.subscribe(() => invalidations++)
  assert.deepEqual(Array.from(workspaces.list.getSnapshot().archivedSessionIds), [])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests, [{ channel: '/dsh-conversation-tree', endpoint: 'provenance', ids: ['child', 'native'] }])
  assert.deepEqual(Array.from(workspaces.list.getSnapshot().archivedSessionIds), ['child'])
  assert.equal(workspaces.hostSnapshot(), raw)
  assert.equal(invalidations, 1)
  assert.equal(workspaces.list.getSnapshot(), workspaces.list.getSnapshot(), 'unchanged projection must retain snapshot identity')
  dispose()
  for (const cleanup of cleanups.reverse()) cleanup?.()
})
