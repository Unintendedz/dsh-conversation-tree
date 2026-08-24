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
  const calls = {
    create: [], events: [], prompts: [], attach: [], composeFrom: [], mount: [], listeners: [], selectModel: [], lifecycle: [],
  }
  const childAgent = {
    session: {
      append(type, data) {
        const event = { type, data }
        calls.events.push(event)
        calls.lifecycle.push(`event:${type}`)
        return event
      },
    },
    followup(message) { calls.prompts.push(message) },
    whenIdle: async () => {},
  }
  const workspace = {
    id: 'workspace-1',
    sessionIds: ['source'],
    async attachSession(id) { calls.attach.push(id); calls.lifecycle.push(`attach:${id}`) },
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
    apiProxy: {
      sessions: {
        async selectModel(request) {
          calls.selectModel.push(request)
          calls.lifecycle.push(`model:${request.payload.sessionId}`)
          return {
            rpcId: request.rpcId,
            result: { ok: true, value: { selected: request.payload } },
          }
        },
      },
    },
    workspaceRegistry: { list: () => [workspace] },
    get(service) { return service === 'agentPresets' ? presets : undefined },
  }
  return { ctx, calls, events, childCtx }
}

test('host plugin declares the services it actually needs', () => {
  assert.equal(name, 'dsh-conversation-tree')
  assert.deepEqual(inject, [
    'connection', 'agents', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'apiProxy',
  ])
})

test('edit-user creates one physical child using the model selected when edit was submitted', async () => {
  const { ctx, calls, childCtx } = harness()
  const result = await createBranch(ctx, {
    sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
    modelSelection: { provider: 'cloud', model: 'model-b', reasoningEffort: 'max' },
  }, { randomUUID: () => 'child-uuid', messageUUID: () => 'message-uuid', now: () => 8 })

  assert.deepEqual(result, { sessionId: 'session-child-uuid', mode: 'generate' })
  assert.equal(calls.create.length, 1)
  assert.deepEqual(calls.create[0].seed, [{
    type: 'dsh-conversation-tree/branch',
    seq: 0,
    time: 8,
    data: { version: 1, sessionId: 'session-child-uuid' },
    ignorable: true,
  }])
  assert.deepEqual(calls.create[0].meta, {
    cwd: '/workspace', parentSession: 'source', seedLength: 0, agentPreset: 'standard',
  })
  assert.deepEqual(calls.create[0].agentOptions, { provider: 'cloud', model: 'model-b' })
  assert.deepEqual(calls.composeFrom, [{ childCtx, parentCtx: { kind: 'source-agent' } }])
  assert.deepEqual(calls.mount, [])
  assert.deepEqual(calls.attach, ['session-child-uuid'])
  assert.deepEqual(calls.selectModel, [{
    rpcId: 'dsh-conversation-tree:session-child-uuid',
    payload: {
      sessionId: 'session-child-uuid', provider: 'cloud', model: 'model-b', reasoningEffort: 'max',
    },
  }])
  assert.deepEqual(calls.lifecycle, [
    'model:session-child-uuid', 'attach:session-child-uuid',
  ])
  assert.deepEqual(calls.events, [])
  assert.deepEqual(calls.prompts, [{
    id: 'message-uuid', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Edited question' }],
  }])
  assert.deepEqual(calls.listeners, [])
})

test('a cold assistant edit mounts the recorded preset and never runs the model', async () => {
  const { ctx, calls, childCtx } = harness({ cold: true })
  const result = await createBranch(ctx, {
    sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Corrected answer',
    modelSelection: { provider: 'cloud', model: 'model-b' },
  }, { randomUUID: () => 'cold-child', messageUUID: () => 'edited-message' })

  assert.deepEqual(result, { sessionId: 'session-cold-child', mode: 'seed-only' })
  assert.deepEqual(calls.composeFrom, [])
  assert.deepEqual(calls.mount, [{ childCtx, id: 'standard' }])
  assert.deepEqual(calls.prompts, [])
  assert.equal(calls.create[0].seed[4].data.message.content[0].text, 'Corrected answer')
  assert.equal(calls.create[0].seed[4].data.message.id, 'edited-message')
  assert.deepEqual(calls.create[0].seed.at(-1), {
    type: 'dsh-conversation-tree/branch',
    seq: calls.create[0].meta.seedLength,
    time: calls.create[0].seed.at(-1).time,
    data: { version: 1, sessionId: 'session-cold-child' },
    ignorable: true,
  })
  assert.deepEqual(calls.create[0].agentOptions, { provider: 'cloud', model: 'model-b' })
  assert.equal(calls.selectModel[0].payload.provider, 'cloud')
})

test('a current model selection without reasoning does not inherit the old effort', async () => {
  const { ctx, calls } = harness()
  await createBranch(ctx, {
    sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
    modelSelection: { provider: 'cloud', model: 'model-b' },
  }, { randomUUID: () => 'default-effort', messageUUID: () => 'default-effort-message' })

  assert.deepEqual(calls.selectModel[0].payload, {
    sessionId: 'session-default-effort', provider: 'cloud', model: 'model-b',
  })
})

test('invalid client model selections fail before creating a physical branch', async () => {
  const { ctx, calls } = harness()
  await assert.rejects(
    createBranch(ctx, {
      sessionId: 'source', action: 'regenerate', turn: 1,
      modelSelection: { provider: '', model: 'model-b' },
    }),
    error => error?.code === 'invalid-model-selection',
  )
  assert.deepEqual(calls.create, [])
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
  let projection
  const ctx = {
    effect(start) { return start() },
    inject(services, start) {
      assert.deepEqual(services, ['sessionProjections'])
      return start({
        sessionProjections: {
          register(definition) { projection = definition; return () => {} },
        },
      })
    },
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

  assert.equal(projection.key, 'dsh-conversation-tree')
  const initial = projection.init()
  assert.equal(initial, null)
  assert.equal(projection.apply(initial, { type: 'turn/start', data: { turn: 1 } }), initial)
  const marked = projection.apply(initial, {
    type: 'dsh-conversation-tree/branch',
    data: { version: 1, sessionId: 'session-child' },
  })
  assert.equal(marked, 'session-child')
  assert.equal(projection.wire.view(marked), 'session-child')
  assert.equal(projection.stateSchema.parse(marked), marked)
  assert.throws(() => projection.wire.viewSchema.parse(''))

  assert.deepEqual({ channel: route.channel, options: route.options }, {
    channel: '/dsh-conversation-tree', options: { authority: 'trusted-host' },
  })
  assert.deepEqual(await route.handler('unknown', {}), {
    ok: false,
    error: { code: 'bad-request', message: 'unknown dsh-conversation-tree endpoint "unknown"', details: {} },
  })
})
