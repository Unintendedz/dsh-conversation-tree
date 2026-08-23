import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, branchNavigation, createBranch, inject, name } from '../lib/index.js'

function firstTurn() {
  return [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'step/start', seq: 1, time: 2, data: { turn: 1, step: 1 } },
    {
      type: 'user/message', seq: 2, time: 3, surfaceOp: 'append',
      data: {
        id: 'u1', role: 'user', source: { kind: 'user' },
        content: [{ type: 'text', text: 'Original question' }],
      },
    },
    {
      type: 'request/header', seq: 3, time: 4,
      data: { header: { config: {
        provider: 'local', model: 'model-a', reasoningEffort: 'high', temperature: 0.15,
      } } },
    },
    {
      type: 'assistant/message', seq: 4, time: 5, surfaceOp: 'append', sourceEventSeqs: [],
      data: {
        turn: 1, step: 1,
        message: {
          id: 'a1', role: 'assistant',
          source: { kind: 'model', provider: 'local', model: 'model-a', replayState: { stale: 1 } },
          content: [{ type: 'text', text: 'Original answer' }],
        },
      },
    },
    { type: 'step/end', seq: 5, time: 6, data: { turn: 1, step: 1 } },
    { type: 'turn/end', seq: 6, time: 7, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
}

function harness({ cold = false } = {}) {
  const events = firstTurn()
  const header = {
    version: 0,
    id: 'source',
    createdAt: 1,
    cwd: '/workspace',
    agentPreset: 'standard',
  }
  const sourceSession = { id: 'source', header, events }
  const sourceAgent = { id: 'source', ctx: { kind: 'source-agent' }, session: sourceSession }
  const calls = { create: [], prompts: [], attach: [], composeFrom: [], mount: [], listeners: [] }
  const childAgent = {
    followup(message) { calls.prompts.push(message) },
    whenIdle: async () => {},
  }
  const workspace = {
    id: 'workspace-1',
    sessionIds: ['source'],
    async attachSession(id) { calls.attach.push(id) },
  }
  const presets = {
    composedPreset: () => 'standard',
    composeFrom(childCtx, parentCtx) { calls.composeFrom.push({ childCtx, parentCtx }); return 'standard' },
    async resolve(id) { return { id: id ?? 'default' } },
    async mount(childCtx, id) { calls.mount.push({ childCtx, id }) },
  }
  const childCtx = {
    on(event, listener) {
      const record = { event, listener, disposed: false }
      calls.listeners.push(record)
      return () => { record.disposed = true }
    },
  }
  const ctx = {
    sessions: { get: id => !cold && id === 'source' ? sourceSession : undefined },
    sessionPersistence: {
      async load(id) {
        assert.equal(id, 'source')
        return { meta: header, events }
      },
    },
    agents: {
      get: id => !cold && id === 'source' ? sourceAgent : undefined,
      async create(options) {
        calls.create.push(options)
        await options.setup(childCtx)
        return { agent: childAgent }
      },
    },
    workspaceRegistry: { list: () => [workspace] },
    get(service) { return service === 'agentPresets' ? presets : undefined },
  }
  return { ctx, calls, events, childCtx }
}

test('host plugin declares the services it actually needs', () => {
  assert.equal(name, 'dsh-conversation-tree')
  assert.deepEqual(inject, ['connection', 'agents', 'sessions', 'sessionPersistence', 'workspaceRegistry'])
})

test('edit-user creates and attaches a real child, then runs the edited prompt with target config', async () => {
  const { ctx, calls, childCtx } = harness()
  const result = await createBranch(ctx, {
    sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
  }, { randomUUID: () => 'child-uuid', messageUUID: () => 'message-uuid' })

  assert.deepEqual(result, { sessionId: 'session-child-uuid', mode: 'generate' })
  assert.equal(calls.create.length, 1)
  assert.deepEqual(calls.create[0].seed, [])
  assert.deepEqual(calls.create[0].meta, {
    cwd: '/workspace', parentSession: 'source', seedLength: 0, agentPreset: 'standard',
  })
  assert.deepEqual(calls.create[0].agentOptions, { provider: 'local', model: 'model-a' })
  assert.deepEqual(calls.composeFrom, [{ childCtx, parentCtx: { kind: 'source-agent' } }])
  assert.deepEqual(calls.mount, [])
  assert.deepEqual(calls.attach, ['session-child-uuid'])
  assert.deepEqual(calls.prompts, [{
    id: 'message-uuid', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Edited question' }],
  }])

  const requestHook = calls.listeners.find(record => record.event === 'agent/request')
  assert.ok(requestHook)
  const routed = await requestHook.listener({}, async () => ({
    provider: 'wrong', model: 'wrong', reasoningEffort: 'low', maxTokens: 99,
  }))
  assert.deepEqual(routed, {
    provider: 'local', model: 'model-a', reasoningEffort: 'high', temperature: 0.15, maxTokens: 99,
  })
  await Promise.resolve()
  assert.equal(requestHook.disposed, true)
})

test('a cold assistant edit mounts the recorded preset and never runs the model', async () => {
  const { ctx, calls, childCtx } = harness({ cold: true })
  const result = await createBranch(ctx, {
    sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Corrected answer',
  }, { randomUUID: () => 'cold-child', messageUUID: () => 'edited-message' })

  assert.deepEqual(result, { sessionId: 'session-cold-child', mode: 'seed-only' })
  assert.deepEqual(calls.composeFrom, [])
  assert.deepEqual(calls.mount, [{ childCtx, id: 'standard' }])
  assert.deepEqual(calls.prompts, [])
  assert.equal(calls.create[0].seed[4].data.message.content[0].text, 'Corrected answer')
  assert.equal(calls.create[0].seed[4].data.message.id, 'edited-message')
})

test('a target with default reasoning clears a later UI selection during the replay turn', async () => {
  const { ctx, calls } = harness()
  delete ctx.sessions.get('source').events[3].data.header.config.reasoningEffort
  await createBranch(ctx, {
    sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
  }, { randomUUID: () => 'default-effort', messageUUID: () => 'default-effort-message' })

  const requestHook = calls.listeners.find(record => record.event === 'agent/request')
  const routed = await requestHook.listener({}, async () => ({
    provider: 'local', model: 'model-a', reasoningEffort: 'low', maxTokens: 99,
  }))
  assert.deepEqual(routed, {
    provider: 'local', model: 'model-a', temperature: 0.15, maxTokens: 99,
  })
})

test('navigation inspects cold children without resuming them and returns the current message group', async () => {
  const root = {
    id: 'source',
    header: { id: 'source', createdAt: 1 },
    events: firstTurn(),
  }
  const cold = {
    meta: { id: 'regen', parentSession: 'source', seedLength: 0, createdAt: 2 },
    events: [
      { type: 'session/end-seed', seq: 0, time: 8, data: {} },
      { type: 'turn/start', seq: 1, time: 9, data: { turn: 1 } },
      { type: 'step/start', seq: 2, time: 10, data: { turn: 1, step: 1 } },
      {
        type: 'user/message', seq: 3, time: 11, surfaceOp: 'append',
        data: { role: 'user', content: [{ type: 'text', text: 'Original question' }] },
      },
    ],
  }
  let inspected = 0
  const ctx = {
    sessions: { get: id => id === 'source' ? root : undefined },
    agents: { get: () => undefined },
    sessionPersistence: {
      async inspect(id) { inspected++; assert.equal(id, 'regen'); return cold },
      async load() { throw new Error('navigation must not resume a cold session') },
    },
    workspaceRegistry: {
      list: () => [{ id: 'workspace', sessionIds: ['source', 'regen'] }],
    },
  }

  const navigation = await branchNavigation(ctx, { sessionId: 'source' })
  assert.deepEqual({ user: navigation.user, assistant: navigation.assistant }, {
    user: {},
    assistant: { 1: { ids: ['source', 'regen'], index: 0 } },
  })
  assert.equal(navigation.tree.currentId, 'source')
  assert.deepEqual(navigation.tree.sessionIds, ['source', 'regen'])
  assert.equal(navigation.tree.children[0].text, 'Original question')
  assert.equal(inspected, 1)
})

test('apply exposes one trusted-host RPC and maps input errors to bad-request results', async () => {
  let route
  const ctx = {
    effect(start) { return start() },
    connection: {
      rpc: {
        handle(channel, handler, options) {
          route = { channel, handler, options }
          return () => {}
        },
      },
    },
  }
  apply(ctx)

  assert.deepEqual({ channel: route.channel, options: route.options }, {
    channel: '/dsh-conversation-tree', options: { authority: 'trusted-host' },
  })
  assert.deepEqual(await route.handler('unknown', {}), {
    ok: false,
    error: { code: 'bad-request', message: 'unknown dsh-conversation-tree endpoint "unknown"', details: {} },
  })
})
