import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
	apply,
	branchNavigation,
	branchProvenance,
	createBranch,
	inject,
	name,
	readSessionPreview,
	updateBranchMetadata,
} from '../lib/index.js'
import { createMetadataStore } from '../lib/metadata-store.js'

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
			data: {
				reason: 'initial',
				header: { config: { provider: 'local', model: 'model-a', reasoningEffort: 'high' } },
			},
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

function harness({ cold = false, projectless = false } = {}) {
	const events = firstTurn()
	const header = {
		version: 4,
		id: 'source',
		createdAt: 1,
		...(projectless ? {} : { cwd: '/workspace' }),
		agentPreset: 'standard',
	}
	const sourceSession = { id: 'source', header, snapshotEvents: () => events, inheritedEventCount: 0 }
	const sourceAgent = { id: 'source', ctx: { kind: 'source-agent' }, session: sourceSession }
	const calls = {
		create: [], prompts: [], attach: [], composeFrom: [], mount: [], selectModel: [], lifecycle: [], defaults: [], clearedInbox: 0,
	}
	const childAgent = {
		inbox: { clear() { calls.clearedInbox++ } },
		followup(message) { calls.prompts.push(message) },
		send() {},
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
	const childCtx = {}
	const agentDefaultModel = {
		async saveSelection(value) { calls.defaults.push(value) },
		currentSelection: () => ({ provider: 'cloud', model: 'host-default' }),
	}
	const modelProjection = () => ({ values: { modelSelection: { lastUsed: null, next: events[3].data.header.config } } })
	const ctx = {
		agentDefaultModel,
		sessions: { get: id => (!cold && id === 'source' ? sourceSession : undefined) },
		sessionPersistence: {
			async load(id) {
				assert.equal(id, 'source')
				return { meta: header, events, inheritedEventCount: 0 }
			},
		},
		agents: {
			get: id => (!cold && id === 'source' ? sourceAgent : undefined),
			async create(options) {
				calls.create.push(options)
				await options.setup(childCtx, childAgent)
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
		workspaceRegistry: { list: () => (projectless ? [] : [workspace]) },
		get(service) {
			return service === 'agentPresets' ? presets : service === 'agentDefaultModel' ? agentDefaultModel : undefined
		},
	}
	return { ctx, calls, events, childCtx }
}

test('host plugin declares required DSH services', () => {
	assert.equal(name, 'dsh-conversation-tree')
	assert.deepEqual(inject, [
		'connection', 'webServer', 'agents', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'sessionController', 'sessionProjections',
	])
})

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
	assert.deepEqual(calls.defaults, [], 'branch model selection must never overwrite global default model')
})

test('edit-user creates a V4 seeded child with explicit v2 lineage marker and isolated model selection', async () => {
	const { ctx, calls, childCtx } = harness()
	const result = await createBranch(ctx, {
		sessionId: 'source', action: 'edit-user', turn: 1, text: 'Edited question',
		modelSelection: { provider: 'cloud', model: 'model-b', reasoningEffort: 'max' },
	}, { randomUUID: () => 'child-uuid', messageUUID: () => 'message-uuid', now: () => 8 })

	assert.deepEqual(result, { sessionId: 'session-child-uuid', mode: 'generate' })
	assert.equal(calls.create.length, 1)
	assert.equal(calls.create[0].inheritedEventCount, 0)
	assert.deepEqual(calls.create[0].seed, [
		{ type: 'session/end-seed', seq: 0, time: 8, data: { inherited: true } },
		{
			type: 'dsh-conversation-tree/branch',
			seq: 1,
			time: 8,
			ignorable: true,
			data: {
				version: 2,
				sessionId: 'session-child-uuid',
				parentId: 'source',
				turn: 1,
				role: 'user',
				action: 'edit-user',
				model: 'model-b',
			},
		},
	])
	assert.deepEqual(calls.create[0].meta, {
		cwd: '/workspace', parentSession: 'source', isSeeded: true, agentPreset: 'standard',
	})
	assert.deepEqual(calls.composeFrom, [{ childCtx, parentCtx: { kind: 'source-agent' } }])
	assert.deepEqual(calls.attach, ['session-child-uuid'])
	assert.equal(calls.clearedInbox, 1)
	assert.deepEqual(calls.selectModel, [{
		sessionId: 'session-child-uuid', provider: 'cloud', model: 'model-b', reasoningEffort: 'max',
	}])
	assert.deepEqual(calls.defaults, [])
	assert.deepEqual(calls.prompts, [{
		id: 'message-uuid', role: 'user', source: { kind: 'user' },
		content: [{ type: 'text', text: 'Edited question' }],
	}])
})

test('createBranch omits historical maxTokens from child agentOptions so adapter defaults re-resolve', async () => {
	const { ctx, calls, events } = harness()
	events[3].data.header = {
		config: {
			provider: 'openrouter',
			model: 'minimax/minimax-m4',
			reasoningEffort: 'xhigh',
			maxTokens: 524288,
		},
		adapterDefaults: { maxTokens: true },
	}
	await createBranch(ctx, {
		sessionId: 'source',
		action: 'edit-user',
		turn: 1,
		text: 'Retry after fixing model cap',
		modelSelection: { provider: 'openrouter', model: 'minimax/minimax-m4', reasoningEffort: 'xhigh' },
	}, { randomUUID: () => 'fresh-cap', messageUUID: () => 'm-cap', now: () => 12 })

	assert.deepEqual(calls.create[0].agentOptions, {
		provider: 'openrouter',
		model: 'minimax/minimax-m4',
	})
	assert.equal('maxTokens' in calls.create[0].agentOptions, false)

	// Even if a previously poisoned branch logged maxTokens without adapterDefaults,
	// re-branching must still omit maxTokens instead of freezing the stale cap.
	events[3].data.header = {
		config: {
			provider: 'openrouter',
			model: 'minimax/minimax-m4',
			reasoningEffort: 'xhigh',
			maxTokens: 524288,
		},
	}
	await createBranch(ctx, {
		sessionId: 'source',
		action: 'regenerate',
		turn: 1,
		modelSelection: { provider: 'openrouter', model: 'minimax/minimax-m4', reasoningEffort: 'max' },
	}, { randomUUID: () => 'fresh-cap-2', messageUUID: () => 'm-cap-2', now: () => 13 })

	assert.deepEqual(calls.create[1].agentOptions, {
		provider: 'openrouter',
		model: 'minimax/minimax-m4',
	})
	assert.equal('maxTokens' in calls.create[1].agentOptions, false)
})

test('cold edit-assistant preserves inherited prefix, appends edited reply after end-seed, and never runs the model', async () => {
	const { ctx, calls, childCtx } = harness({ cold: true })
	const result = await createBranch(ctx, {
		sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Corrected answer',
		modelSelection: { provider: 'cloud', model: 'model-b' },
	}, { randomUUID: () => 'cold-child', messageUUID: () => 'edited-message', now: () => 20 })

	assert.deepEqual(result, { sessionId: 'session-cold-child', mode: 'seed-only' })
	assert.deepEqual(calls.mount, [{ childCtx, id: 'standard' }])
	assert.deepEqual(calls.prompts, [])
	assert.equal(calls.create[0].inheritedEventCount, 4)
	assert.equal(calls.create[0].seed[4].type, 'session/end-seed')
	assert.equal(calls.create[0].seed[5].type, 'assistant/message')
	assert.equal(calls.create[0].seed[5].data.message.content[0].text, 'Corrected answer')
	assert.equal(calls.create[0].seed[5].data.message.id, 'edited-message')
	assert.equal(calls.create[0].seed.at(-1).type, 'dsh-conversation-tree/branch')
})

test('projectless sessions support branching, persistence.list family discovery, digest caching, and metadata persistence', async () => {
	const tmp = await mkdtemp(join(tmpdir(), 'dsh-ct-meta-'))
	try {
		const metadataStore = createMetadataStore(join(tmp, 'metadata.json'))
		const digestCache = new Map()
		const { ctx, calls } = harness({ projectless: true })

		const branchRes = await createBranch(ctx, {
			sessionId: 'source', action: 'regenerate', turn: 1,
			modelSelection: { provider: 'anthropic', model: 'claude-sonnet-4-5' },
		}, { randomUUID: () => 'proj-child', messageUUID: () => 'm1', now: () => 30 }, { digestCache, metadataStore })

		assert.equal(branchRes.sessionId, 'session-proj-child')
		assert.deepEqual(calls.attach, [], 'projectless branch does not require workspace attachment')

		let coldReads = 0
		const childSeed = calls.create[0].seed
		ctx.sessionPersistence = {
			async list() {
				return [
					{ header: { id: 'source', createdAt: 1 }, revision: 'rev-1' },
					{ header: { id: 'session-proj-child', parentSession: 'source', createdAt: 2 }, revision: 'rev-2' },
					{ header: { id: 'unrelated-other', createdAt: 3 }, revision: 'rev-99' },
				]
			},
			async open(id) {
				if (id === 'unrelated-other') throw new Error('must never open unrelated sessions')
				coldReads++
				return {
					header: { id: 'session-proj-child', parentSession: 'source', createdAt: 2, isSeeded: true },
					inheritedEventCount: 0,
					async read() { return { events: childSeed } },
					async close() {},
				}
			},
		}

		await updateBranchMetadata(ctx, {
			action: 'rename',
			sessionId: 'session-proj-child',
			label: 'Claude 对比版',
		}, { metadataStore })
		await updateBranchMetadata(ctx, {
			action: 'detach',
			sessionId: 'session-proj-child',
			detached: true,
		}, { metadataStore })

		const nav1 = await branchNavigation(ctx, { sessionId: 'source' }, { digestCache, metadataStore })
		const nav2 = await branchNavigation(ctx, { sessionId: 'source' }, { digestCache, metadataStore })
		assert.equal(coldReads, 1, 'cold child log is read once and served from digestCache on repeat calls')
		assert.deepEqual(nav1.assistant[1].ids, ['source', 'session-proj-child'])
		assert.equal(nav2.assistant[1].versions[1].label, 'Claude 对比版')
		assert.equal(nav2.assistant[1].versions[1].detached, true)

		const prov = await branchProvenance(ctx, { sessionIds: ['session-proj-child'] }, { digestCache, metadataStore })
		assert.equal(prov['session-proj-child'], true)
		assert.equal(prov.__metadata.labels['session-proj-child'], 'Claude 对比版')
		assert.equal(prov.__metadata.detached['session-proj-child'], true)
	} finally {
		await rm(tmp, { recursive: true, force: true })
	}
})

test('apply registers projections (branch v1/v2 + lineage anchor) and RPC endpoints', async () => {
	let route
	const projections = new Map()
	const ctx = {
		effect(start) { return start() },
		inject(services, start) {
			assert.deepEqual(services, ['sessionProjections'])
			return start({
				sessionProjections: {
					register(definition) { projections.set(definition.key, definition); return () => {} },
				},
			})
		},
		connection: {
			rpc: {
				handle(channel, handler) {
					route = { channel, handler }
					return () => {}
				},
			},
		},
	}
	apply(ctx, { metadataFile: null })

	const branchProj = projections.get('dsh-conversation-tree')
	const anchorProj = projections.get('dsh-conversation-tree-anchor')
	assert.ok(branchProj)
	assert.ok(anchorProj)
	assert.equal(branchProj.apply(null, {
		type: 'plugin:dsh-conversation-tree/branch',
		data: { version: 1, sessionId: 's-v1' },
	}), 's-v1')
	assert.equal(branchProj.apply(null, {
		type: 'dsh-conversation-tree/branch',
		data: { version: 2, sessionId: 's-v2', parentId: 'root', turn: 1, role: 'user', action: 'edit-user' },
	}), 's-v2')
	assert.equal(anchorProj.apply(null, {
		type: 'user/message',
		data: { id: 'msg-1', role: 'user' },
	}), 'u:msg-1')
	assert.equal(anchorProj.apply('u:msg-1', {
		type: 'user/message',
		data: { id: 'msg-2', role: 'user' },
	}), 'u:msg-1', 'anchor stays locked to the first user message')

	assert.equal(route.channel, '/dsh-conversation-tree')
	assert.deepEqual(await route.handler('unknown', {}), {
		ok: false,
		error: { code: 'bad-request', message: 'unknown dsh-conversation-tree endpoint "unknown"', details: {} },
	})
	const invalidPreview = await route.handler('preview', { sessionId: '' })
	assert.equal(invalidPreview.ok, false)
	assert.equal(invalidPreview.error.code, 'bad-request')
})

test('readSessionPreview reads cold archived sessions cleanly, closes read handles, and includes stored labels', async () => {
	const tmp = await mkdtemp(join(tmpdir(), 'dsh-ct-preview-'))
	try {
		const metadataStore = createMetadataStore(join(tmp, 'metadata.json'))
		await metadataStore.setLabel('archived-branch', '归档对照版')
		const events = firstTurn()
		const ops = []
		const ctx = {
			sessions: { get: () => undefined },
			sessionPersistence: {
				async open(id, access) {
					ops.push([id, access])
					if (id !== 'archived-branch') throw new Error('ENOENT')
					return {
						header: { id, createdAt: 99 },
						inheritedEventCount: 0,
						async read() { return { events } },
						async close() { ops.push('closed') },
					}
				},
			},
		}

		const preview = await readSessionPreview(ctx, { sessionId: 'archived-branch' }, { metadataStore })
		assert.deepEqual(ops, [['archived-branch', 'read'], 'closed'])
		assert.equal(preview.sessionId, 'archived-branch')
		assert.equal(preview.label, '归档对照版')
		assert.equal(preview.turns.length, 1)
		assert.equal(preview.turns[0].messages[0].text, 'Original question')
		assert.equal(preview.turns[0].messages[1].text, 'Original answer')

		await assert.rejects(
			readSessionPreview(ctx, { sessionId: 'missing' }, { metadataStore }),
			err => err.code === 'session-not-found',
		)
	} finally {
		await rm(tmp, { recursive: true, force: true })
	}
})
