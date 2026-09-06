import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createBranch } from '../lib/index.js'
import { withSessionModelSelection } from '../lib/session-model-selection.js'

const deferred = () => Promise.withResolvers()

test('overlapping branch scopes leave ordinary saves effective and restore the method', async () => {
  const saves = []
  const service = { async saveSelection(value) { saves.push(value) } }
  const original = service.saveSelection
  const ctx = { get: () => service }
  const gate = deferred()
  const entered = deferred()
  const first = withSessionModelSelection(ctx, async () => {
    entered.resolve()
    await gate.promise
    await service.saveSelection('branch-a')
  })
  await entered.promise
  await withSessionModelSelection(ctx, () => service.saveSelection('branch-b'))
  await service.saveSelection('ordinary')
  gate.resolve()
  await first
  assert.deepEqual(saves, ['ordinary'])
  assert.equal(service.saveSelection, original)
})

test('failed operations restore the method without replacing a later wrapper', async () => {
  const service = { async saveSelection() {} }
  const original = service.saveSelection
  const ctx = { get: () => service }
  await assert.rejects(withSessionModelSelection(ctx, async () => { throw new Error('failed') }), /failed/)
  assert.equal(service.saveSelection, original)
  const later = async () => {}
  await withSessionModelSelection(ctx, async () => { service.saveSelection = later })
  assert.equal(service.saveSelection, later)
  await assert.rejects(withSessionModelSelection({ get: () => ({}) }, async () => {}), /requires DSH/)
})

// Optional installed-host integration: no profile is loaded, only public code.
// The provider transport is synthetic; native proxy routing/selection stays real.
test('native proxy keeps child picker and request selection while suppressing only branch defaults', {
  skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT to run installed-host integration',
}, async () => {
  const { createApiProxy } = await import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/dsh-host-apiproxy/lib/index.js`))
  const saves = []
  const effects = []
  const agents = new Map()
  const service = { async saveSelection(value) { saves.push(value) } }
  const old = { provider: 'synthetic', model: 'old', reasoningEffort: 'high' }
  const next = { provider: 'synthetic', model: 'next', reasoningEffort: 'low' }
  const gate = deferred()
  const entered = deferred()
  let delayBranch = true
  const llm = {
    listProviders: () => [{ id: 'synthetic', name: 'Synthetic' }],
    listModels: async () => [],
    async resolveCallConfig(value) {
      if (delayBranch && value.model === 'next') { entered.resolve(); await gate.promise }
      return value
    },
  }
  const ctx = {
    agents: { get: id => agents.get(id), isOwnedBy: () => false },
    sessions: { get: id => agents.get(id)?.session },
    llm,
    userQuestions: { registerProvider: () => () => {} },
    on: () => () => {}, inject() {},
    effect(start) { effects.push(start()) },
    get: key => key === 'agentDefaultModel' ? service : key === 'llm' ? llm : undefined,
  }
  function agent(id) {
    const listeners = new Map()
    const value = {
      id,
      session: { header: {}, requestHeader: () => ({ config: old }) },
      ctx: { on(event, callback) {
        const list = listeners.get(event) ?? []
        list.push(callback); listeners.set(event, list)
        return () => list.splice(list.indexOf(callback), 1)
      } },
    }
    value.request = async () => {
      const run = (event, args, initial) => {
        const callbacks = listeners.get(event) ?? []
        const at = index => index === callbacks.length ? Promise.resolve(initial) : callbacks[index](...args, () => at(index + 1))
        return at(0)
      }
      const assembly = await run('system-prompt/assemble', [{}, {}], { variables: {} })
      const config = await run('agent/request', [{}], old)
      return { assembly, config }
    }
    agents.set(id, value)
    return value
  }
  const child = agent('child')
  agent('ordinary')
  const api = createApiProxy(ctx, { defaultModelSelection: () => old, saveDefaultModelSelection: value => service.saveSelection(value), cwd: process.env.DSH_HOME })
  const pick = (sessionId, selection) => api.sessions.selectModel({ rpcId: sessionId, payload: { sessionId, ...selection } })
  try {
    const branching = withSessionModelSelection(ctx, () => pick('child', next))
    await entered.promise
    const ordinary = { provider: 'synthetic', model: 'ordinary' }
    assert.equal((await pick('ordinary', ordinary)).result.ok, true)
    gate.resolve()
    assert.equal((await branching).result.ok, true)
    assert.deepEqual(saves, [ordinary])
    const picker = await api.sessions.models({ rpcId: 'models', payload: { sessionId: 'child' } })
    assert.deepEqual(picker.result.value.current, next)
    assert.deepEqual((await child.request()).config, next)
    assert.deepEqual((await child.request()).assembly.variables, { provider: 'synthetic', model: 'next' })
    delayBranch = false
    const later = { provider: 'synthetic', model: 'later' }
    await pick('child', later)
    assert.deepEqual(saves, [ordinary, later])
    assert.deepEqual((await child.request()).config, later)

    // Exercise seed-only branch creation through the real native proxy too.
    child.session.header = { id: 'child' }
    child.session.events = [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Synthetic question' }] } },
      { type: 'request/header', data: { header: { config: old } } },
      { type: 'assistant/message', data: { turn: 1, message: { source: { kind: 'model', ...old }, content: [{ type: 'text', text: 'Synthetic answer' }] } } },
      { type: 'turn/end', data: { turn: 1 } },
    ]
    ctx.apiProxy = api
    ctx.workspaceRegistry = { list: () => [] }
    ctx.agents.create = async options => {
      const created = agent(options.sessionId)
      created.session.header = options.meta
      created.session.events = options.seed
      await options.setup(created.ctx)
      return { agent: created }
    }
    const branch = await createBranch(ctx, { sessionId: 'child', action: 'edit-assistant', turn: 1, text: 'Edited synthetic answer', modelSelection: next })
    assert.equal(branch.mode, 'seed-only')
    assert.deepEqual(saves, [ordinary, later])
    const branchPicker = await api.sessions.models({ rpcId: 'branch-models', payload: { sessionId: branch.sessionId } })
    assert.deepEqual(branchPicker.result.value.current, next)
    assert.deepEqual((await agents.get(branch.sessionId).request()).config, next)
  } finally {
    for (const dispose of effects.reverse()) dispose?.()
  }
})

test('real Cordis service proxies share one wrapper and restore the raw method', {
  skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for Cordis integration',
}, async () => {
  const { Context, Service, symbols } = await import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/cordis/lib/index.js`))
  const ctx = new Context()
  const saves = []
  class Defaults extends Service {
    constructor(context) { super(context, 'agentDefaultModel') }
    async saveSelection(value) { saves.push({ value, caller: this.ctx.caller }) }
  }
  const raw = new Defaults(ctx)
  const original = raw.saveSelection
  const branchCtx = ctx.extend({ caller: 'branch' })
  const ordinaryCtx = ctx.extend({ caller: 'ordinary' })
  assert.equal(branchCtx.get('agentDefaultModel')[symbols.original], raw)
  const gate = deferred()
  const entered = deferred()
  try {
    const first = withSessionModelSelection(branchCtx, async () => {
      entered.resolve()
      await gate.promise
      await branchCtx.get('agentDefaultModel').saveSelection('branch-a')
    })
    await entered.promise
    const wrapper = raw.saveSelection
    await withSessionModelSelection(branchCtx, async () => {
      assert.equal(raw.saveSelection, wrapper, 'overlapping lookups must reuse one raw wrapper')
      await branchCtx.get('agentDefaultModel').saveSelection('branch-b')
    })
    await ordinaryCtx.get('agentDefaultModel').saveSelection('ordinary')
    gate.resolve()
    await first
    assert.deepEqual(saves, [{ value: 'ordinary', caller: 'ordinary' }])
    assert.equal(raw.saveSelection, original)
    await withSessionModelSelection(branchCtx, () => branchCtx.get('agentDefaultModel').saveSelection('branch-c'))
    assert.equal(raw.saveSelection, original)
    await ordinaryCtx.get('agentDefaultModel').saveSelection('after')
    assert.deepEqual(saves.at(-1), { value: 'after', caller: 'ordinary' })
  } finally {
    gate.resolve()
    await ctx.fiber.dispose()
  }
})
