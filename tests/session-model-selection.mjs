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

test('native Session commands preserve branch selection and concurrent ordinary defaults', {
	skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for native DSH integration',
}, async () => {
	const root = process.env.DSH_NATIVE_ROOT
	const nativeImport = path => import(pathToFileURL(`${root}/node_modules/@deepseek-ai/${path}`).href)
	const { Context } = await nativeImport('cordis/lib/index.js')
	const SessionMod = await nativeImport('dsh-session/lib/index.js')
	const ProjectionMod = await nativeImport('dsh-session-projection/lib/index.js')
	const { AgentModel, modelSelectionProjectionDefinition } = await nativeImport('dsh-agent/lib/index.js')
	const { ApiSessionAgentController } = await nativeImport('dsh-api-session-controller/lib/types/agent.js')
	const { SessionCommandController } = await nativeImport('dsh-api-session-controller/lib/types/commands.js')
	const PersistenceMod = await nativeImport('dsh-session-persistence-jsonl/lib/index.js')

	const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-tree-selection-'))
	const owner = new Context()
	if (typeof SessionMod.SessionStore === 'function') new SessionMod.SessionStore(owner)
	else await owner.plugin(SessionMod).await()

	if (typeof PersistenceMod.default === 'function') new PersistenceMod.default(owner, { root: storageRoot, compression: 'none' })
	else await owner.plugin(PersistenceMod, { root: storageRoot, compression: 'none' }).await()

	if (typeof ProjectionMod.SessionProjectionRegistry === 'function') new ProjectionMod.SessionProjectionRegistry(owner)
	else await owner.plugin(ProjectionMod).await()

	const modelProjHandle = await owner.sessionProjections.register(modelSelectionProjectionDefinition)

	const saves = []
	const agents = new Map()
	const old = { provider: 'synthetic', model: 'old', reasoningEffort: 'high' }
	const next = { provider: 'synthetic', model: 'next', reasoningEffort: 'low' }
	const service = { async saveSelection(value) { saves.push(value) }, currentSelection: () => old }
	const gate = deferred()
	const entered = deferred()
	let delayBranch = true
	const llm = {
		listProviders: () => [{ id: 'synthetic', name: 'Synthetic' }],
		async listModels() {
			return [
				{ id: 'old', name: 'Old' },
				{ id: 'next', name: 'Next' },
				{ id: 'ordinary', name: 'Ordinary' },
				{ id: 'later', name: 'Later' },
				{ id: 'after', name: 'After' },
			]
		},
		async resolveModelInfo(_p, id) {
			return { id, name: id, reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } }
		},
		async resolveCallConfig(value) {
			if (delayBranch && value.model === 'next') { entered.resolve(); await gate.promise }
			return value
		},
	}
	const logger = { warn() {}, info() {}, error() {}, debug() {} }
	const ctx = {
		logger,
		agents: {
			get: id => agents.get(id),
			isOwnedBy: () => false,
			serializeImageAdmission: (_agent, fn) => fn(),
		},
		sessions: owner.sessions,
		sessionPersistence: owner.sessionPersistence,
		sessionProjections: owner.sessionProjections,
		llm,
		agentDefaultModel: service,
		typert: { lookups: { configure() {} }, contexts: { configureHost() {} } },
		get: key => (key === 'agentDefaultModel' ? service : key === 'llm' ? llm : undefined),
	}

	function createSyntheticAgent(id, options) {
		const session = owner.sessions.create(id, options)
		const value = {
			id,
			session,
			inbox: { clear() {} },
			model: new AgentModel(() => modelProjHandle.stateOf(session), session, old),
			ctx: { on: () => () => {} },
		}
		agents.set(id, value)
		return value
	}

	const child = createSyntheticAgent('child')
	createSyntheticAgent('ordinary')
	const commands = new SessionCommandController(ctx, new ApiSessionAgentController(ctx), storageRoot)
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
		assert.deepEqual(child.model.current(), next)

		delayBranch = false
		const later = { provider: 'synthetic', model: 'later' }
		await pick('child', later)
		assert.deepEqual(saves, [ordinary, later])
		assert.deepEqual(child.model.current(), later)

		child.session.append('turn/start', { turn: 1 })
		child.session.append('step/start', { turn: 1, step: 1 })
		child.session.append('user/message', { id: 'question', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Synthetic question' }] }, { surfaceOp: 'append' })
		child.session.append('request/header', { turn: 1, step: 1, reason: 'initial', header: { config: old, messagesCount: 1 } })
		child.session.append('assistant/message', { turn: 1, step: 1, stream: [], message: { id: 'answer', role: 'assistant', source: { kind: 'model', ...old }, content: [{ type: 'text', text: 'Synthetic answer' }] } }, { surfaceOp: 'append' })
		child.session.append('step/end', { turn: 1, step: 1 })
		child.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

		ctx.workspaceRegistry = { list: () => [] }
		ctx.agents.create = async options => {
			const created = createSyntheticAgent(options.sessionId, {
				seed: options.seed,
				inheritedEventCount: options.inheritedEventCount,
				meta: options.meta,
			})
			await options.setup(created.ctx, created)
			return { agent: created }
		}

		const branch = await createBranch(ctx, {
			sessionId: 'child',
			action: 'edit-assistant',
			turn: 1,
			text: 'Edited synthetic answer',
			modelSelection: next,
		})
		const branchAgent = agents.get(branch.sessionId)
		assert.equal(branch.mode, 'seed-only')
		assert.deepEqual(saves, [ordinary, later])
		assert.deepEqual(projected(branchAgent.session), next)
		assert.deepEqual(branchAgent.model.current(), next)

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
	const { Context, Service, symbols } = await import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/cordis/lib/index.js`).href)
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
