import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

// Native Session commands, durable projection, and request selection stay real.
// The provider catalog and Agent driver are synthetic; no profile is loaded.
test('native Session commands preserve branch selection and concurrent ordinary defaults', {
  skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for native DSH integration',
}, async () => {
  const root = process.env.DSH_NATIVE_ROOT
  const nativeImport = path => import(pathToFileURL(`${root}/node_modules/@deepseek-ai/${path}`))
  const { Context } = await nativeImport('cordis/lib/index.js')
  const { SessionStore } = await nativeImport('dsh-session/lib/index.js')
  const { SessionProjectionRegistry } = await nativeImport('dsh-session-projection/lib/index.js')
  const { installModelSelectionProjection } = await nativeImport('dsh-api-session-controller/lib/types/model-selection-projection.js')
  const { ApiSessionAgentController } = await nativeImport('dsh-api-session-controller/lib/types/agent.js')
  const { SessionCommandController } = await nativeImport('dsh-api-session-controller/lib/types/commands.js')
  const { default: Persistence } = await nativeImport('dsh-session-persistence-jsonl/lib/index.js')
  const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-tree-selection-'))
  const owner = new Context()
  new SessionStore(owner)
  new Persistence(owner, { root: storageRoot, compression: 'none' })
  new SessionProjectionRegistry(owner)
  installModelSelectionProjection(owner)
  const saves = []
  const agents = new Map()
  const old = { provider: 'synthetic', model: 'old', reasoningEffort: 'high' }
  const next = { provider: 'synthetic', model: 'next', reasoningEffort: 'low' }
  const service = { async saveSelection(value) { saves.push(value) }, currentSelection: () => old }
  const gate = deferred()
  const entered = deferred()
  let delayBranch = true
  const llm = {
    async resolveCallConfig(value) {
      if (delayBranch && value.model === 'next') { entered.resolve(); await gate.promise }
      return value
    },
  }
  const ctx = {
    agents: { get: id => agents.get(id), isOwnedBy: () => false },
    sessions: owner.sessions,
    sessionPersistence: owner.sessionPersistence,
    sessionProjections: owner.sessionProjections,
    llm,
    agentDefaultModel: service,
    typert: { lookups: { configure() {} }, contexts: { configureHost() {} } },
    get: key => key === 'agentDefaultModel' ? service : key === 'llm' ? llm : undefined,
  }
  function agent(id, options) {
    const listeners = new Map()
    const value = {
      id,
      session: owner.sessions.create(id, options),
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
  const commands = new SessionCommandController(ctx, new ApiSessionAgentController(ctx), process.env.DSH_HOME)
  ctx.sessionController = commands
  const pick = (sessionId, selection) => commands.selectModel({ sessionId, ...selection })
  const projected = session => owner.sessionProjections.snapshot(session, ['modelSelection']).values.modelSelection.next
  try {
    const branching = withSessionModelSelection(ctx, () => pick('child', next))
    await entered.promise
    const ordinary = { provider: 'synthetic', model: 'ordinary' }
    assert.deepEqual((await pick('ordinary', ordinary)).selected, ordinary)
    gate.resolve()
    assert.deepEqual((await branching).selected, next)
    assert.deepEqual(saves, [ordinary])
    assert.deepEqual(projected(child.session), next)
    assert.deepEqual((await child.request()).config, next)
    assert.deepEqual((await child.request()).assembly.variables, { provider: 'synthetic', model: 'next' })
    delayBranch = false
    const later = { provider: 'synthetic', model: 'later' }
    await pick('child', later)
    assert.deepEqual(saves, [ordinary, later])
    assert.deepEqual((await child.request()).config, later)

    child.session.append('turn/start', { turn: 1 })
    child.session.append('step/start', { turn: 1, step: 1 })
    child.session.append('user/message', { id: 'question', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Synthetic question' }] }, { surfaceOp: 'append' })
    child.session.append('request/header', { reason: 'initial', header: { config: old } })
    child.session.append('assistant/message', { turn: 1, step: 1, stream: [], message: { id: 'answer', role: 'assistant', source: { kind: 'model', ...old }, content: [{ type: 'text', text: 'Synthetic answer' }] } }, { surfaceOp: 'append' })
    child.session.append('step/end', { turn: 1, step: 1 })
    child.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    ctx.workspaceRegistry = { list: () => [] }
    ctx.agents.create = async options => {
      const created = agent(options.sessionId, options)
      await options.setup(created.ctx)
      return { agent: created }
    }
    ctx.agents.resume = async options => {
      const stored = await owner.sessionPersistence.open(options.resumeSessionId, 'read')
      let created
      try { created = agent(options.resumeSessionId, { seed: (await stored.read()).events, meta: stored.header, inheritedEventCount: stored.inheritedEventCount, eventState: 'detached' }) } finally { await stored.close() }
      await options.setup(created.ctx)
      return { agent: created }
    }
    const branch = await createBranch(ctx, { sessionId: 'child', action: 'edit-assistant', turn: 1, text: 'Edited synthetic answer', modelSelection: next })
    const branchAgent = agents.get(branch.sessionId)
    assert.equal(branch.mode, 'seed-only')
    assert.deepEqual(saves, [ordinary, later])
    assert.deepEqual(projected(branchAgent.session), next)
    assert.deepEqual((await branchAgent.request()).config, next)
    const ordinaryAfter = { provider: 'synthetic', model: 'after' }
    await pick(branch.sessionId, ordinaryAfter)
    assert.deepEqual(saves.at(-1), ordinaryAfter)
  } finally {
    gate.resolve()
    await owner.fiber.dispose()
    await rm(storageRoot, { recursive: true, force: true })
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
