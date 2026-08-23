import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

async function loadBundle() {
  const code = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  let handoff
  const react = new Proxy({}, { get: (_target, key) => {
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

test('browser artifact hands off a zero-surprise DSH client plugin', async () => {
  const { handoff, exports } = await loadBundle()
  assert.equal(handoff.id, 'dsh-conversation-tree')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(Array.from(exports.inject), ['slots', 'sessions', 'locale', 'connection'])
  assert.equal(typeof exports.conversationTreeStats, 'function')
  assert.equal(typeof exports.selectTurnActions, 'function')
})

test('client apply puts prompt editing on the user turn and reply actions in the assistant action strip', async () => {
  const { exports } = await loadBundle()
  const registrations = []
  const localeCalls = []
  const ctx = {
    effect(start) { return start() },
    locale: {
      register(namespace, dictionaries) { localeCalls.push({ namespace, dictionaries }); return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(_name, mount) { return mount() },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    sessions: {
      list: { getSnapshot: () => ({ byId: {} }) },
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
  ])
  assert.equal(registrations[0].options.id, 'branches')
  assert.equal(registrations[0].options.label(), 'view.tree')
  assert.equal(typeof registrations[0].options.inject().loadNavigation, 'function')
  assert.deepEqual(JSON.parse(JSON.stringify(registrations[1].options.select({
    turn: { turn: 3, status: 'closed', data: { get: key => key === 'turn-tail' ? { closing: {} } : undefined } },
  }))), { turn: 3 })
  assert.equal(registrations[1].options.select({
    turn: { turn: 4, status: 'open', data: { get: () => undefined } },
  }), null)
  assert.equal(registrations[2].options.id, 'branch-actions')
  assert.equal(registrations[2].options.order, 20)
})

test('injected branch transport refreshes only when the pushed child is not listed yet', async () => {
  const { exports } = await loadBundle()
  const calls = []
  let listed = false
  const ctx = {
    effect(start) { return start() },
    locale: { register: () => () => {}, bind: () => key => key },
    slots: {
      inject(_name, mount) { return mount() },
      register(options) { calls.push({ type: 'register', options }); return () => {} },
    },
    sessions: {
      list: { getSnapshot: () => ({ byId: listed ? { child: { id: 'child' } } : {} }) },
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

  assert.deepEqual(calls.filter(call => call.type !== 'register'), [
    {
      type: 'rpc', channel: '/dsh-conversation-tree', endpoint: 'branch',
      payload: { sessionId: 'source', action: 'regenerate', turn: 2 },
    },
    { type: 'refresh' },
    { type: 'open', id: 'child' },
  ])
})
