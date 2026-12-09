import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { branchNavigation, branchProjection, branchProvenance, createBranch, lineageAnchorProjection, readSessionPreview } from '../lib/index.js'
import { createMetadataStore } from '../lib/metadata-store.js'

const native = { skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for native DSH integration' }

async function harness({ compression = 'zstd', projectless = false } = {}) {
	const root = process.env.DSH_NATIVE_ROOT
	const { Context } = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/cordis/lib/index.js`).href)
	const SessionMod = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/dsh-session/lib/index.js`).href)
	const PersistenceMod = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js`).href)

	const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-tree-native-'))
	const owner = new Context()
	if (typeof SessionMod.SessionStore === 'function') {
		new SessionMod.SessionStore(owner)
	} else {
		await owner.plugin(SessionMod).await()
	}
	if (typeof PersistenceMod.default === 'function') {
		new PersistenceMod.default(owner, { root: storageRoot, compression })
	} else {
		await owner.plugin(PersistenceMod, { root: storageRoot, compression }).await()
	}

	const source = owner.sessions.create('source', projectless ? {} : { meta: { cwd: storageRoot } })
	source.append('turn/start', { turn: 1 })
	source.append('step/start', { turn: 1, step: 1 })
	source.append('user/message', {
		id: 'question', role: 'user', source: { kind: 'user' },
		content: [{ type: 'text', text: 'Synthetic question' }],
	}, { surfaceOp: 'append' })
	source.append('request/header', {
		turn: 1, step: 1, reason: 'initial',
		header: { config: { provider: 'synthetic', model: 'old' }, messagesCount: 1 },
	})
	source.append('assistant/message', {
		turn: 1, step: 1, stream: [],
		message: {
			id: 'answer', role: 'assistant',
			source: { kind: 'model', provider: 'synthetic', model: 'old' },
			content: [
				{ type: 'reasoning', text: 'Old internal thought' },
				{ type: 'text', text: 'Synthetic original answer' },
			],
		},
	}, { surfaceOp: 'append' })
	source.append('step/end', { turn: 1, step: 1 })
	source.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

	const sourceHandle = await owner.sessionPersistence.create(source.header, { inheritedEventCount: 0 })
	await sourceHandle.append(source.snapshotEvents())
	await sourceHandle.close()

	const sessions = new Map([[source.id, source]])
	const defaults = []
	const selected = []
	const deliveries = []
	const defaultModel = { async saveSelection(value) { defaults.push(value) } }
	const metadataStore = createMetadataStore(join(storageRoot, 'metadata.json'))
	const digestCache = new Map()

	const ctx = {
		sessions,
		agents: {
			get: () => undefined,
			async create(options) {
				const session = owner.sessions.create(options.sessionId, {
					seed: options.seed,
					inheritedEventCount: options.inheritedEventCount,
					meta: options.meta,
				})
				const handle = await owner.sessionPersistence.create(session.header, {
					inheritedEventCount: session.inheritedEventCount,
				})
				await handle.append(session.snapshotEvents())
				await handle.close()
				sessions.set(session.id, session)
				await options.setup({}, { inbox: { clear() {} } })
				return { agent: { session, followup(message) { deliveries.push(message) }, send() {} } }
			},
		},
		sessionPersistence: owner.sessionPersistence,
		sessionController: {
			async selectModel(request) {
				const { sessionId: _id, ...selection } = request
				selected.push(request)
				await defaultModel.saveSelection(selection)
				return { selected: selection }
			},
		},
		workspaceRegistry: {
			list: () => (projectless ? [] : [{ id: 'synthetic-workspace', sessionIds: [...sessions.keys()], async attachSession() {} }]),
		},
		get: key => (key === 'agentDefaultModel' ? defaultModel : undefined),
	}
	return { owner, ctx, source, sessions, defaults, selected, deliveries, storageRoot, metadataStore, digestCache }
}

test('V4 zstd reply edits preserve inherited prefix, strip old reasoning, and stay navigable on cold projectless reads', native, async () => {
	const { owner, ctx, source, sessions, defaults, selected, deliveries, storageRoot, metadataStore, digestCache } = await harness({
		compression: 'zstd',
		projectless: true,
	})
	try {
		const before = source.snapshotEvents()
		const result = await createBranch(ctx, {
			sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Synthetic edited answer',
			modelSelection: { provider: 'synthetic', model: 'next', reasoningEffort: 'low' },
		}, { randomUUID: () => 'edited' }, { metadataStore, digestCache })

		const child = sessions.get(result.sessionId)
		assert.equal(child.header.isSeeded, true)
		assert.equal(child.inheritedEventCount, 4, 'inherited prefix cuts cleanly right before the edited assistant event')
		assert.equal(child.header.parentSession, 'source')
		assert.deepEqual(source.snapshotEvents(), before)

		const derived = child.deriveMessages()
		assert.equal(derived.length, 2)
		assert.deepEqual(derived[1].content, [{ type: 'text', text: 'Synthetic edited answer' }])

		assert.deepEqual(selected, [{ sessionId: 'session-edited', provider: 'synthetic', model: 'next', reasoningEffort: 'low' }])
		assert.deepEqual(defaults, [])
		assert.deepEqual(deliveries, [])

		// Verify cold zstd read on projectless family via sessionPersistence.list()
		ctx.sessions = new Map()
		const cold = await branchNavigation(ctx, { sessionId: child.id }, { metadataStore, digestCache })
		assert.deepEqual(cold.assistant[1].ids, ['source', 'session-edited'])
		assert.equal(cold.assistant[1].index, 1)
		assert.equal(cold.assistant[1].versions[1].action, 'edit-assistant')

		const prov = await branchProvenance(ctx, { sessionIds: [child.id] }, { metadataStore, digestCache })
		assert.equal(prov[child.id], true)

		const coldPreview = await readSessionPreview(ctx, { sessionId: child.id }, { metadataStore })
		assert.equal(coldPreview.sessionId, child.id)
		assert.equal(coldPreview.turns.length, 1)
		assert.equal(coldPreview.turns[0].messages[0].text, 'Synthetic question')
		assert.equal(coldPreview.turns[0].messages[1].text, 'Synthetic edited answer')
	} finally {
		await owner.fiber.dispose()
		await rm(storageRoot, { recursive: true, force: true })
	}
})

test('regenerating the first turn records an empty inherited prefix in V4 zstd storage', native, async () => {
	const { owner, ctx, source, sessions, defaults, deliveries, storageRoot, metadataStore, digestCache } = await harness({
		compression: 'zstd',
	})
	try {
		const before = source.snapshotEvents()
		const result = await createBranch(ctx, {
			sessionId: 'source', action: 'regenerate', turn: 1,
			modelSelection: { provider: 'synthetic', model: 'claude-sonnet' },
		}, { randomUUID: () => 'regenerated' }, { metadataStore, digestCache })

		const child = sessions.get(result.sessionId)
		assert.equal(child.header.isSeeded, true)
		assert.equal(child.inheritedEventCount, 0)
		assert.equal(child.header.parentSession, 'source')
		assert.deepEqual(source.snapshotEvents(), before)
		assert.equal(deliveries.length, 1)
		assert.equal(deliveries[0].content[0].text, 'Synthetic question')
		assert.deepEqual(defaults, [])
	} finally {
		await owner.fiber.dispose()
		await rm(storageRoot, { recursive: true, force: true })
	}
})

test('native DSH SessionStore.fork() appears in Turn Canvas immediately and after follow-up turns without entering inline switchers or sidebar folding', native, async () => {
	const { owner, ctx, source, sessions, storageRoot, metadataStore, digestCache } = await harness({
		compression: 'zstd',
	})
	try {
		const forked = owner.sessions.fork(source, undefined, 'session-native-fork')
		forked.append('session/title', {
			title: 'Synthetic question (2)',
			messageSeqs: [],
			source: { kind: 'user' },
		})
		const forkHandle = await owner.sessionPersistence.create(forked.header, {
			inheritedEventCount: forked.inheritedEventCount,
		})
		await forkHandle.append(forked.snapshotEvents())
		await forkHandle.close()
		sessions.set(forked.id, forked)

		// 1. Cold read right after native fork (before sending any follow-up message)
		ctx.sessions = new Map()
		const navFromParent = await branchNavigation(ctx, { sessionId: 'source' }, { metadataStore, digestCache })
		assert.deepEqual(navFromParent.user, {})
		assert.deepEqual(navFromParent.assistant, {})
		assert.deepEqual(navFromParent.tree.sessionIds, ['source', 'session-native-fork'])
		const turn1 = navFromParent.tree.children[0]
		assert.deepEqual(turn1.terminalSessionIds, ['source'])
		assert.equal(turn1.children.length, 1)
		assert.equal(turn1.children[0].ownerSessionId, 'session-native-fork')
		assert.equal(turn1.children[0].action, 'fork')
		assert.equal(turn1.children[0].waiting, true)
		assert.equal(turn1.children[0].sessionTitle, 'Synthetic question (2)')
		assert.equal(turn1.children[0].canDetach, false)

		const navFromFork = await branchNavigation(ctx, { sessionId: 'session-native-fork' }, { metadataStore, digestCache })
		assert.equal(navFromFork.tree.currentId, 'session-native-fork')
		assert.equal(navFromFork.tree.children[0].children[0].ownerSessionId, 'session-native-fork')

		// Native fork remains independent in sidebar provenance
		const prov = await branchProvenance(ctx, { sessionIds: ['session-native-fork'] }, { metadataStore, digestCache })
		assert.equal(prov['session-native-fork'], false)

		// 2. Append Turn 2 in the native fork and re-check live + cold navigation
		forked.append('turn/start', { turn: 2 })
		forked.append('step/start', { turn: 2, step: 1 })
		forked.append('user/message', {
			id: 'q2', role: 'user', source: { kind: 'user' },
			content: [{ type: 'text', text: 'Follow-up in native fork' }],
		}, { surfaceOp: 'append' })
		forked.append('assistant/message', {
			turn: 2, step: 1, stream: [],
			message: {
				id: 'a2', role: 'assistant',
				source: { kind: 'model', provider: 'synthetic', model: 'new-model' },
				content: [{ type: 'text', text: 'Answer in native fork' }],
			},
		}, { surfaceOp: 'append' })
		forked.append('step/end', { turn: 2, step: 1 })
		forked.append('turn/end', { turn: 2, reason: { kind: 'completed' } })

		ctx.sessions = sessions
		const navAfterReply = await branchNavigation(ctx, { sessionId: 'session-native-fork' }, { metadataStore, digestCache })
		assert.deepEqual(navAfterReply.user, {})
		assert.deepEqual(navAfterReply.assistant, {})
		const turn2Fork = navAfterReply.tree.children[0].children[0]
		assert.equal(turn2Fork.turn, 2)
		assert.equal(turn2Fork.action, 'fork')
		assert.equal(turn2Fork.waiting, false)
		assert.equal(turn2Fork.userText, 'Follow-up in native fork')
		assert.equal(turn2Fork.assistantText, 'Answer in native fork')
		assert.equal(turn2Fork.model, 'new-model')

		// 3. Verify lineageAnchorProjection + branchProjection on real SessionProjectionRegistry
		const ProjectionMod = await import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/dsh-session-projection/lib/index.js`).href)
		if (typeof ProjectionMod.SessionProjectionRegistry === 'function') {
			new ProjectionMod.SessionProjectionRegistry(owner)
		} else {
			await owner.plugin(ProjectionMod).await()
		}
		await owner.sessionProjections.register(lineageAnchorProjection)
		await owner.sessionProjections.register(branchProjection)
		const sourceAnchor = owner.sessionProjections.snapshot(source, ['dsh-conversation-tree-anchor']).values['dsh-conversation-tree-anchor']
		const forkAnchor = owner.sessionProjections.snapshot(forked, ['dsh-conversation-tree-anchor']).values['dsh-conversation-tree-anchor']
		assert.equal(sourceAnchor, 'u:question')
		assert.equal(forkAnchor, 'u:question', 'native fork inherits the exact same anchor projection value as source')
	} finally {
		await owner.fiber.dispose()
		await rm(storageRoot, { recursive: true, force: true })
	}
})
