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
      type: 'assistant/message', seq: 4, time: 5, surfaceOp: 'append',
      data: {
        turn: 1, step: 1, stream: [],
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
  const sourceSession = { id: 'source', header, snapshotEvents: () => events, inheritedEventCount: 0 }
  const sourceAgent = { id: 'source', ctx: { kind: 'source-agent' }, session: sourceSession }
  const calls = {
    create: [], events: [], prompts: [], attach: [], composeFrom: [], mount: [], listeners: [], selectModel: [], lifecycle: [], defaults: [],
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
  const agentDefaultModel = {
    async saveSelection(value) { calls.defaults.push(value) },
    currentSelection: () => ({ provider: 'cloud', model: 'host-default' }),
  }
  const modelProjection = () => ({ values: { modelSelection: { lastUsed: null, next: events[3].data.header.config } } })
  const ctx = {
    agentDefaultModel,
    sessions: { get: id => !cold && id === 'source' ? sourceSession : undefined },
    sessionPersistence: {
      async load(id) {
        assert.equal(id, 'source')
        return { meta: header, events, inheritedEventCount: 0 }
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
    sessionController: {
      async selectModel(request) {
        await agentDefaultModel.saveSelection(request)
        calls.selectModel.push(request)
        calls.lifecycle.push(`model:${request.sessionId}`)
        return { selected: request }
      },
    },
    sessionProjections: {
      snapshot: modelProjection,
      restore: () => ({ snapshot: modelProjection() }),
    },
    workspaceRegistry: { list: () => [workspace] },
    get(service) { return service === 'agentPresets' ? presets : service === 'agentDefaultModel' ? agentDefaultModel : undefined },
  }
  return { ctx, calls, events, childCtx }
}

test('cold branching reads a native SessionHandle and always releases the read handle', async () => {
  const { ctx, events, calls } = harness({ cold: true })
  const stored = await ctx.sessionPersistence.load('source')
  const operations = []
  ctx.sessionPersistence = {
    async open(id, access) {
      operations.push([id, access])
      return {
        header: stored.meta, inheritedEventCount: 0,
        async read() { return { events } },
        async close() { operations.push('closed') },
      }
    },
  }
  await createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 })
  assert.deepEqual(operations, [['source', 'read'], 'closed'])
  assert.equal(calls.create.length, 1)
  ctx.sessionPersistence.open = async () => ({
    async read() { throw new Error('synthetic read failure') },
    async close() { operations.push('closed-after-failure') },
  })
  await assert.rejects(createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 }), /synthetic read failure/)
  assert.equal(operations.at(-1), 'closed-after-failure')
})

test('host plugin declares the services it actually needs', () => {
  assert.equal(name, 'dsh-conversation-tree')
  assert.deepEqual(inject, [
    'connection', 'webServer', 'agents', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'sessionController', 'sessionProjections',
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
    cwd: '/workspace', parentSession: 'source', isSeeded: true, agentPreset: 'standard',
  })
  assert.equal(calls.create[0].inheritedEventCount, 0)
  assert.deepEqual(calls.create[0].agentOptions, { provider: 'cloud', model: 'model-b' })
  assert.deepEqual(calls.composeFrom, [{ childCtx, parentCtx: { kind: 'source-agent' } }])
  assert.deepEqual(calls.mount, [])
  assert.deepEqual(calls.attach, ['session-child-uuid'])
  assert.deepEqual(calls.selectModel, [{
    sessionId: 'session-child-uuid', provider: 'cloud', model: 'model-b', reasoningEffort: 'max',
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
    seq: calls.create[0].inheritedEventCount,
    time: calls.create[0].seed.at(-1).time,
    data: { version: 1, sessionId: 'session-cold-child' },
    ignorable: true,
  })
  assert.deepEqual(calls.create[0].agentOptions, { provider: 'cloud', model: 'model-b' })
  assert.equal(calls.selectModel[0].provider, 'cloud')
})

test('a current model selection without reasoning does not inherit the old effort', async () => {
  const { ctx, calls } = harness()
  await createBranch(ctx, {
    sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
    modelSelection: { provider: 'cloud', model: 'model-b' },
  }, { randomUUID: () => 'default-effort', messageUUID: () => 'default-effort-message' })

  assert.deepEqual(calls.selectModel[0], {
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
    snapshotEvents: firstTurn,
    inheritedEventCount: 0,
  }
  const cold = {
    meta: { id: 'regen', parentSession: 'source', isSeeded: true, createdAt: 2 },
    inheritedEventCount: 0,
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

 test('regeneration queues distinct human messages before waking one turn', async () => {
  const { ctx, calls, events } = harness()
  events.splice(-1, 0, {
    type: 'user/message', data: {
      id: 'steer', role: 'user', source: { kind: 'user' },
      content: [{ type: 'text', text: 'Use blue; under 30 words.' }],
    },
  })
  const deliveries = []
  const create = ctx.agents.create
  ctx.agents.create = async options => {
    const handle = await create(options)
    handle.agent.send = (message, target, wakeup) => deliveries.push({ message, target, wakeup })
    return handle
  }
  await createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 })
  assert.deepEqual(deliveries.map(row => [row.message.content[0].text, row.target, row.wakeup]), [
    ['Original question', 'next-step', false],
  ])
  assert.deepEqual(calls.prompts.map(message => message.content[0].text), ['Use blue; under 30 words.'])
 })

test('branch selection preserves native child selection without saving host defaults', async () => {
  const { ctx, calls } = harness()
  const originalSave = ctx.agentDefaultModel.saveSelection
  await createBranch(ctx, { sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Edited reply' })
  assert.equal(calls.selectModel.length, 1)
  assert.deepEqual(calls.defaults, [])
  assert.equal(ctx.agentDefaultModel.saveSelection, originalSave)
})

test('regenerate without client selection uses current source selection instead of old turn config', async () => {
  const { ctx, calls } = harness()
  ctx.sessionProjections.snapshot = session => {
    assert.equal(session.id, 'source')
    return { values: { modelSelection: {
      lastUsed: null, next: { provider: 'cloud', model: 'current', reasoningEffort: 'low' },
    } } }
  }
  await createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 })
  assert.deepEqual(calls.selectModel[0], {
    sessionId: calls.selectModel[0].sessionId,
    provider: 'cloud', model: 'current', reasoningEffort: 'low',
  })
})

test('cold regeneration reads the durable next model without activating the source', async () => {
  const { ctx, calls } = harness({ cold: true })
  ctx.sessionProjections.restore = (_checkpoint, events, from, header, inherited) => {
    assert.equal(header.id, 'source')
    assert.equal(from, 0)
    assert.equal(inherited, 0)
    assert.equal(events[3].data.header.config.model, 'model-a')
    return { snapshot: { values: { modelSelection: {
      lastUsed: null, next: { provider: 'cloud', model: 'pending-after-restart' },
    } } } }
  }
  await createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 })
  assert.equal(calls.selectModel[0].model, 'pending-after-restart')
  assert.deepEqual(calls.composeFrom, [])
})

test('model selection errors remain actionable and restore ordinary default saves', async () => {
  const { ctx, calls } = harness()
  const originalSave = ctx.agentDefaultModel.saveSelection
  ctx.sessionController.selectModel = async () => { throw new Error('synthetic provider unavailable') }
  await assert.rejects(createBranch(ctx, {
    sessionId: 'source', action: 'regenerate', turn: 1,
    modelSelection: { provider: 'cloud', model: 'unavailable' },
  }), error => error.code === 'model-selection-failed' && error.message.includes('synthetic provider unavailable'))
  assert.equal(ctx.agentDefaultModel.saveSelection, originalSave)
  assert.deepEqual(calls.prompts, [])
})

test('regeneration stages earlier human messages before waking the final followup', async () => {
  const { ctx, events } = harness()
  events.splice(-1, 0, { type: 'user/message', data: {
    id: 'steer', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: 'Use blue; under 30 words.' }],
  } })
  const delivered = []
  const create = ctx.agents.create
  ctx.agents.create = async options => {
    const handle = await create(options)
    handle.agent.send = (message, target, wake) => delivered.push({ text: message.content[0].text, target, wake })
    handle.agent.followup = message => delivered.push({ text: message.content[0].text, followup: true })
    return handle
  }
  await createBranch(ctx, { sessionId: 'source', action: 'regenerate', turn: 1 })
  assert.deepEqual(delivered, [
    { text: 'Original question', target: 'next-step', wake: false },
    { text: 'Use blue; under 30 words.', followup: true },
  ])
})


test('cold branch provenance uses read-only inspection and distinguishes inherited native-fork markers', async () => {
  const { branchProvenance } = await import('../lib/index.js')
  assert.equal(typeof branchProvenance, 'function')
  const inspected = []
  const marker = { type: 'dsh-conversation-tree/branch', data: { version: 1, sessionId: 'child' } }
  const ctx = {
    sessions: { get: () => undefined },
    sessionPersistence: {
      async load() { throw new Error('navigation must not resume a session') },
      async inspect(id) {
        inspected.push(id)
        if (id === 'missing') throw new Error('missing')
        return { meta: { id, parentSession: 'root' }, inheritedEventCount: 0, events: [marker] }
      },
    },
  }
  assert.deepEqual(await branchProvenance(ctx, { sessionIds: ['child', 'native-fork', 'missing', 'child'] }), {
    child: true, 'native-fork': false,
  })
  assert.deepEqual(inspected.sort(), ['child', 'missing', 'native-fork'])
  await assert.rejects(branchProvenance(ctx, { sessionIds: [''] }), /non-empty/)
})
