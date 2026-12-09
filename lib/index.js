import { withSessionModelSelection } from './session-model-selection.js'
import { BRANCH_EVENT_TYPE, BranchInputError, buildChildSeed, editedContent, planBranch } from './branch-core.js'
import { buildBranchNavigation, buildSessionPreview, digestSessionSource, extractBranchMarker } from './navigation.js'
import { createMetadataStore, resolveMetadataFilePath } from './metadata-store.js'

export const name = 'dsh-conversation-tree'
export const inject = [
	'connection',
	'webServer',
	'agents',
	'sessions',
	'sessionPersistence',
	'workspaceRegistry',
	'sessionController',
	'sessionProjections',
]

const MIGRATED_BRANCH_EVENT_TYPE = `plugin:${BRANCH_EVENT_TYPE}`
const MAX_DIGEST_CACHE = 512

function parseBranchId(value) {
	if (value !== null && (typeof value !== 'string' || value === '')) {
		throw new Error(`dsh-conversation-tree projection: invalid branch id ${JSON.stringify(value)}`)
	}
	return value
}

const branchIdSchema = { parse: parseBranchId }
export const branchProjection = {
	key: 'dsh-conversation-tree',
	stateSchema: branchIdSchema,
	init: () => null,
	apply: (state, event) => {
		if (event.type !== BRANCH_EVENT_TYPE && event.type !== MIGRATED_BRANCH_EVENT_TYPE) return state
		const marker = event.data
		return (marker?.version === 1 || marker?.version === 2)
			&& typeof marker.sessionId === 'string' && marker.sessionId !== ''
			? marker.sessionId
			: null
	},
	wire: { viewSchema: branchIdSchema, view: state => state },
	stateVersion: 2,
}

function parseAnchor(value) {
	if (value !== null && (typeof value !== 'string' || value === '')) {
		throw new Error(`dsh-conversation-tree anchor projection: invalid anchor ${JSON.stringify(value)}`)
	}
	return value
}

const anchorSchema = { parse: parseAnchor }
export const lineageAnchorProjection = {
	key: 'dsh-conversation-tree-anchor',
	stateSchema: anchorSchema,
	init: () => null,
	apply: (state, event) => {
		if (state !== null) return state
		if (event?.type === 'user/message' && event.data?.role === 'user') {
			if (typeof event.data?.id === 'string' && event.data.id !== '') {
				return `u:${event.data.id}`
			}
			if (Number.isSafeInteger(event.time) && event.time > 0) {
				return `t:${String(event.time)}`
			}
		}
		return state
	},
	wire: { viewSchema: anchorSchema, view: state => state },
	stateVersion: 1,
}

export class BranchOperationError extends Error {
	constructor(code, message, details = {}) {
		super(message)
		this.name = 'BranchOperationError'
		this.code = code
		this.details = details
	}
}

function selectedPreset(header, events) {
	for (let index = events.length - 1; index >= 0; index--) {
		const event = events[index]
		if (event?.type === 'agent-preset/selected' && typeof event.data?.agentPreset === 'string') {
			return event.data.agentPreset
		}
	}
	return header.agentPreset
}

async function readStoredSource(ctx, sessionId, inspect = false) {
	const persistence = ctx.sessionPersistence
	if (typeof persistence.open === 'function') {
		const handle = await persistence.open(sessionId, 'read')
		try {
			return {
				meta: handle.header,
				inheritedEventCount: handle.inheritedEventCount,
				events: (await handle.read()).events,
			}
		} finally {
			await handle.close()
		}
	}
	return inspect && typeof persistence.inspect === 'function'
		? persistence.inspect(sessionId)
		: persistence.load(sessionId)
}

async function sourceFor(ctx, sessionId) {
	const live = ctx.sessions?.get?.(sessionId)
	if (live !== undefined) {
		return {
			header: live.header,
			events: live.snapshotEvents(),
			inheritedEventCount: live.inheritedEventCount,
			agent: ctx.agents?.get?.(sessionId),
		}
	}
	try {
		const loaded = await readStoredSource(ctx, sessionId)
		return {
			header: loaded.meta,
			events: loaded.events,
			inheritedEventCount: loaded.inheritedEventCount,
			agent: undefined,
		}
	} catch (error) {
		throw new BranchOperationError(
			'session-not-found',
			`dsh-conversation-tree could not load session "${sessionId}": ${String(error)}`,
			{ sessionId },
		)
	}
}

function liveRevisionKey(events) {
	const last = events.at(-1)
	return `live:${String(events.length)}:${String(last?.seq ?? -1)}:${String(last?.time ?? 0)}`
}

function rememberDigest(cache, sessionId, revision, digest) {
	if (!(cache instanceof Map)) return digest
	if (cache.has(sessionId)) cache.delete(sessionId)
	cache.set(sessionId, { revision, digest })
	while (cache.size > MAX_DIGEST_CACHE) {
		const oldest = cache.keys().next().value
		if (oldest === undefined) break
		cache.delete(oldest)
	}
	return digest
}

async function digestFor(ctx, sessionId, knownRevision, digestCache) {
	const live = ctx.sessions?.get?.(sessionId)
	if (live !== undefined) {
		const events = live.snapshotEvents()
		const rev = liveRevisionKey(events)
		const cached = digestCache?.get(sessionId)
		if (cached?.revision === rev) return cached.digest
		const digest = digestSessionSource({
			header: live.header,
			events,
			inheritedEventCount: live.inheritedEventCount,
		})
		return rememberDigest(digestCache, sessionId, rev, digest)
	}
	if (knownRevision !== undefined && digestCache?.get(sessionId)?.revision === knownRevision) {
		return digestCache.get(sessionId).digest
	}
	try {
		const loaded = await readStoredSource(ctx, sessionId, true)
		const digest = digestSessionSource({
			header: loaded.meta,
			events: loaded.events,
			inheritedEventCount: loaded.inheritedEventCount,
		})
		return rememberDigest(digestCache, sessionId, knownRevision ?? `cold:${String(loaded.events.length)}`, digest)
	} catch (error) {
		throw new BranchOperationError(
			'session-not-found',
			`dsh-conversation-tree could not inspect session "${sessionId}": ${String(error)}`,
			{ sessionId },
		)
	}
}

async function compositionFor(ctx, source) {
	const presets = ctx.get?.('agentPresets')
	if (presets === undefined) return { setup: async () => {} }
	const livePreset = source.agent === undefined ? undefined : presets.composedPreset(source.agent.ctx)
	if (source.agent !== undefined && livePreset !== undefined) {
		return {
			agentPreset: livePreset,
			setup: async childCtx => { presets.composeFrom(childCtx, source.agent.ctx) },
		}
	}
	const resolved = await presets.resolve(selectedPreset(source.header, source.events))
	return {
		agentPreset: resolved.id,
		setup: async childCtx => { await presets.mount(childCtx, resolved.id) },
	}
}

function agentOptions(selection) {
	// Match DSH core fork behavior: omit historical maxTokens so the child branch
	// resolves current adapter defaults cleanly and never carries stale or cross-model caps.
	return {
		provider: selection.provider,
		model: selection.model,
	}
}

function modelSelection(selected) {
	if (typeof selected !== 'object' || selected === null || Array.isArray(selected)
		|| typeof selected.provider !== 'string' || selected.provider === ''
		|| typeof selected.model !== 'string' || selected.model === ''
		|| (selected.reasoningEffort !== undefined
			&& (typeof selected.reasoningEffort !== 'string' || selected.reasoningEffort === ''))) {
		throw new BranchInputError(
			'invalid-model-selection',
			'modelSelection must contain non-empty provider/model strings and an optional reasoningEffort string',
		)
	}
	return {
		provider: selected.provider,
		model: selected.model,
		...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
	}
}

async function selectBranchModel(ctx, sessionId, selection) {
	try {
		await withSessionModelSelection(ctx, () => ctx.sessionController.selectModel({
			sessionId,
			...selection,
		}))
	} catch (error) {
		throw new BranchOperationError(
			'model-selection-failed',
			`branch "${sessionId}" was created but its model selection failed: ${String(error)}`,
			{ sessionId },
		)
	}
}

function workspaceFor(ctx, sessionId) {
	return ctx.workspaceRegistry?.list?.().find(workspace => workspace.sessionIds.includes(sessionId))
}

function badRequest(message, details = {}) {
	return { ok: false, error: { code: 'bad-request', message, details } }
}

function defaultMetadataStore(ctx, explicitStore) {
	if (explicitStore !== undefined) return explicitStore
	return createMetadataStore(resolveMetadataFilePath(ctx, ctx.sessionPersistence?.root ? undefined : null))
}

/**
 * Discover all sessions in the same conversation family as `sessionId`, covering
 * both explicit `parentSession` links and DSH 0.2.2+ unparented native forks
 * (`isSeeded: true` without `parentSession`), for workspace and projectless sessions.
 */
async function discoverFamilyCandidates(ctx, sessionId, hintSessionIds = []) {
	const parentById = new Map()
	const metaById = new Map()
	const revisions = new Map()

	const recordHeader = (header, revision) => {
		const id = header?.id
		if (typeof id !== 'string' || id === '' || header?.origin === 'subagent') return
		const parentSession = typeof header.parentSession === 'string' && header.parentSession !== ''
			? header.parentSession
			: null
		parentById.set(id, parentSession)
		metaById.set(id, {
			cwd: typeof header.cwd === 'string' ? header.cwd : null,
			isSeeded: header.isSeeded === true,
			parentSession,
			createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
		})
		if (revision !== undefined) revisions.set(id, String(revision))
	}

	if (typeof ctx.sessionPersistence?.list === 'function') {
		try {
			const snapshots = await ctx.sessionPersistence.list()
			for (const item of snapshots) recordHeader(item?.header, item?.revision)
		} catch {
			// Fall back to workspace and hint discovery if persistence.list is unavailable.
		}
	}

	const liveSessions = typeof ctx.sessions?.list === 'function'
		? ctx.sessions.list()
		: (typeof ctx.sessions?.values === 'function' ? ctx.sessions.values() : [])
	for (const live of liveSessions) recordHeader(live?.header, undefined)

	if (parentById.size > 0 && parentById.has(sessionId)) {
		const childrenByParent = new Map()
		for (const [id, parentId] of parentById) {
			if (typeof parentId !== 'string' || !parentById.has(parentId)) continue
			const list = childrenByParent.get(parentId) ?? []
			list.push(id)
			childrenByParent.set(parentId, list)
		}

		const component = new Set()
		const addParentComponent = seedId => {
			if (!parentById.has(seedId) || component.has(seedId)) return
			let root = seedId
			const seenUp = new Set([root])
			while (typeof parentById.get(root) === 'string' && parentById.has(parentById.get(root))) {
				const next = parentById.get(root)
				if (seenUp.has(next)) break
				seenUp.add(next)
				root = next
			}
			const queue = [root]
			while (queue.length > 0) {
				const current = queue.shift()
				if (component.has(current)) continue
				component.add(current)
				for (const childId of childrenByParent.get(current) ?? []) {
					if (!component.has(childId)) queue.push(childId)
				}
			}
		}

		addParentComponent(sessionId)
		for (const id of hintSessionIds) {
			if (typeof id !== 'string' || id === '') continue
			if (parentById.has(id)) addParentComponent(id)
			else component.add(id)
		}

		const componentCwds = new Set()
		let hasUnseededRoot = false
		let hasUnparentedSeeded = false
		let maxSeededCreatedAt = 0
		for (const id of component) {
			const meta = metaById.get(id)
			if (!meta) continue
			componentCwds.add(meta.cwd)
			if (!meta.isSeeded) hasUnseededRoot = true
			if (meta.isSeeded && meta.parentSession === null) {
				hasUnparentedSeeded = true
				if (meta.createdAt > maxSeededCreatedAt) maxSeededCreatedAt = meta.createdAt
			}
		}

		for (const [id, meta] of metaById) {
			if (component.has(id) || !componentCwds.has(meta.cwd)) continue
			if (meta.isSeeded && meta.parentSession === null) {
				addParentComponent(id)
			}
		}

		if (hasUnparentedSeeded && !hasUnseededRoot) {
			for (const [id, meta] of metaById) {
				if (component.has(id) || !componentCwds.has(meta.cwd)) continue
				if (meta.createdAt <= maxSeededCreatedAt) {
					addParentComponent(id)
				}
			}
		}

		return { ids: component, revisions }
	}

	const workspace = workspaceFor(ctx, sessionId)
	const ids = new Set(workspace?.sessionIds ?? [sessionId])
	ids.add(sessionId)
	for (const id of hintSessionIds) {
		if (typeof id === 'string' && id !== '') ids.add(id)
	}
	return { ids, revisions }
}

/** Read cold branch ownership plus mutable labels/detached flags for sidebar projection. */
export async function branchProvenance(ctx, payload, options = {}) {
	if (!Array.isArray(payload?.sessionIds) || payload.sessionIds.length > 128
		|| payload.sessionIds.some(id => typeof id !== 'string' || id === '')) {
		throw new BranchInputError('invalid-session', 'sessionIds must contain at most 128 non-empty session ids')
	}
	const uniqueIds = [...new Set(payload.sessionIds)]
	const entries = await Promise.all(uniqueIds.map(async sessionId => {
		try {
			const digest = await digestFor(ctx, sessionId, undefined, options.digestCache)
			const owns = digest.ordinary && digest.branchMarker?.sessionId === sessionId
			return [sessionId, owns]
		} catch {
			return null
		}
	}))
	const ownership = Object.fromEntries(entries.filter(entry => entry !== null))
	const store = defaultMetadataStore(ctx, options.metadataStore)
	const meta = await store.snapshot()
	return {
		...ownership,
		__metadata: meta,
	}
}

/** Load the connected conversation family and derive inline counters + Turn Canvas tree. */
export async function branchNavigation(ctx, payload, options = {}) {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)
		|| typeof payload.sessionId !== 'string' || payload.sessionId === '') {
		throw new BranchInputError('invalid-session', 'sessionId must be a non-empty string')
	}
	const hintIds = Array.isArray(payload.hintSessionIds)
		? payload.hintSessionIds.filter(id => typeof id === 'string' && id !== '').slice(0, 128)
		: []
	const { ids, revisions } = await discoverFamilyCandidates(ctx, payload.sessionId, hintIds)
	const current = await digestFor(ctx, payload.sessionId, revisions.get(payload.sessionId), options.digestCache)
	const store = defaultMetadataStore(ctx, options.metadataStore)
	if (!current.ordinary) {
		return { user: {}, assistant: {}, tree: null, metadata: await store.snapshot() }
	}
	const sources = new Map([[payload.sessionId, current]])
	await Promise.all([...ids].filter(id => id !== payload.sessionId).map(async id => {
		try {
			const digest = await digestFor(ctx, id, revisions.get(id), options.digestCache)
			if (digest.ordinary) sources.set(id, digest)
		} catch {
			// One unreadable sibling must not break navigation for healthy branches.
		}
	}))
	const metadata = await store.getForSessions(sources.keys())
	return buildBranchNavigation(sources, payload.sessionId, metadata)
}

/** Load a read-only turn-by-turn preview of any persisted or live session. */
export async function readSessionPreview(ctx, payload, options = {}) {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)
		|| typeof payload.sessionId !== 'string' || payload.sessionId.trim() === '') {
		throw new BranchInputError('invalid-session', 'sessionId must be a non-empty string')
	}
	const sessionId = payload.sessionId.trim()
	const source = await sourceFor(ctx, sessionId)
	const store = defaultMetadataStore(ctx, options.metadataStore)
	const metadata = await store.getForSessions([sessionId])
	return buildSessionPreview({ ...source, header: { id: sessionId, ...(source.header ?? {}) } }, metadata)
}

/** Update mutable branch label or standalone sidebar detachment flag. */
export async function updateBranchMetadata(ctx, payload, options = {}) {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)
		|| typeof payload.sessionId !== 'string' || payload.sessionId.trim() === '') {
		throw new BranchInputError('invalid-session', 'sessionId must be a non-empty string')
	}
	const store = defaultMetadataStore(ctx, options.metadataStore)
	const sessionId = payload.sessionId.trim()
	if (payload.action === 'rename') {
		if (payload.label !== null && payload.label !== undefined && typeof payload.label !== 'string') {
			throw new BranchInputError('invalid-label', 'label must be a string or null')
		}
		try {
			const updated = await store.setLabel(sessionId, payload.label ?? '')
			return { ...updated, metadata: await store.snapshot() }
		} catch (error) {
			throw new BranchInputError('invalid-label', error instanceof Error ? error.message : String(error))
		}
	}
	if (payload.action === 'detach') {
		if (typeof payload.detached !== 'boolean') {
			throw new BranchInputError('invalid-detached', 'detached must be a boolean')
		}
		const updated = await store.setDetached(sessionId, payload.detached)
		return { ...updated, metadata: await store.snapshot() }
	}
	throw new BranchInputError('invalid-metadata-action', `unsupported metadata action "${String(payload.action)}"`)
}

/** Create one immutable child branch from a source turn. */
export async function createBranch(ctx, payload, ids = {}, options = {}) {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
		throw new BranchInputError('invalid-payload', 'branch payload must be an object')
	}
	if (typeof payload.sessionId !== 'string' || payload.sessionId === '') {
		throw new BranchInputError('invalid-session', 'sessionId must be a non-empty string')
	}
	const source = await sourceFor(ctx, payload.sessionId)
	const plan = planBranch(source.events, {
		action: payload.action,
		turn: payload.turn,
		text: payload.text,
		newMessageId: ids.messageUUID,
	})
	let current = payload.modelSelection
	if (current === undefined) {
		const live = ctx.sessions?.get?.(payload.sessionId)
		const projection = live === undefined
			? ctx.sessionProjections.restore([], source.events, 0, source.header, source.inheritedEventCount).snapshot
			: ctx.sessionProjections.snapshot(live, ['modelSelection'])
		current = projection.values.modelSelection?.next
			?? plan.config
			?? ctx.get?.('agentDefaultModel')?.currentSelection?.()
	}
	const selection = modelSelection(current)
	const composition = await compositionFor(ctx, source)
	const sessionId = `session-${(ids.randomUUID ?? (() => crypto.randomUUID()))()}`
	const now = (ids.now ?? Date.now)()
	const markerData = {
		version: 2,
		sessionId,
		parentId: payload.sessionId,
		turn: plan.turn,
		role: plan.role,
		action: plan.action,
		model: selection.model,
	}
	const seed = buildChildSeed(plan, markerData, now)
	const setup = async (childCtx, agent) => {
		await composition.setup(childCtx)
		if (agent?.inbox) agent.inbox.clear()
	}

	let handle
	try {
		handle = await ctx.agents.create({
			sessionId,
			seed,
			inheritedEventCount: plan.inheritedEventCount,
			meta: {
				...(source.header.cwd === undefined ? {} : { cwd: source.header.cwd }),
				parentSession: payload.sessionId,
				isSeeded: true,
				...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
			},
			agentOptions: agentOptions(selection),
			setup,
		})
	} catch (error) {
		throw new BranchOperationError(
			'internal',
			`dsh-conversation-tree failed to create a branch from "${payload.sessionId}": ${String(error)}`,
			{ sessionId: payload.sessionId },
		)
	}

	await selectBranchModel(ctx, sessionId, selection)

	const workspace = workspaceFor(ctx, payload.sessionId)
	if (workspace !== undefined) {
		try {
			await workspace.attachSession(sessionId)
		} catch (error) {
			throw new BranchOperationError(
				'workspace-attach-failed',
				`branch "${sessionId}" was created but could not attach to workspace "${workspace.id}": ${String(error)}`,
				{ sessionId, workspaceId: workspace.id },
			)
		}
	}

	options.digestCache?.delete(sessionId)

	if (plan.mode === 'generate') {
		for (const [index, prompt] of plan.prompts.entries()) {
			const message = {
				id: (ids.messageUUID ?? (() => crypto.randomUUID()))(),
				role: 'user',
				content: prompt.content,
				source: prompt.source,
			}
			if (index === plan.prompts.length - 1) handle.agent.followup(message)
			else handle.agent.send(message, 'next-step', false)
		}
	}
	return { sessionId, mode: plan.mode }
}

/** Mount the dedicated branch RPC channel and summary projection. */
export function apply(ctx, config = {}) {
	const digestCache = new Map()
	const metadataStore = createMetadataStore(resolveMetadataFilePath(ctx, config?.metadataFile))

	ctx.inject(['sessionProjections'], projectionCtx => {
		projectionCtx.sessionProjections.register(lineageAnchorProjection)
		projectionCtx.sessionProjections.register(branchProjection)
	})

	ctx.effect(() => {
		const sharedOptions = { digestCache, metadataStore }
		const handler = async (endpoint, payload) => {
			if (!['branch', 'navigation', 'provenance', 'metadata', 'preview'].includes(endpoint)) {
				return badRequest(`unknown dsh-conversation-tree endpoint "${String(endpoint)}"`)
			}
			try {
				const value = endpoint === 'branch'
					? await createBranch(ctx, payload, {}, sharedOptions)
					: endpoint === 'provenance'
						? await branchProvenance(ctx, payload, sharedOptions)
						: endpoint === 'metadata'
							? await updateBranchMetadata(ctx, payload, sharedOptions)
							: endpoint === 'preview'
								? await readSessionPreview(ctx, payload, sharedOptions)
								: await branchNavigation(ctx, payload, sharedOptions)
				return { ok: true, value }
			} catch (error) {
				if (error instanceof BranchInputError || error instanceof BranchOperationError) {
					return {
						ok: false,
						error: {
							code: error instanceof BranchInputError ? 'bad-request' : error.code,
							message: error.message,
							details: error.details,
						},
					}
				}
				return {
					ok: false,
					error: { code: 'internal', message: `dsh-conversation-tree failed: ${String(error)}`, details: {} },
				}
			}
		}
		// Pass `ctx` explicitly: `connection.rpc`'s getter captures `HostConnectionService`'s
		// own context shadow (which only injects `credentials`, not `webServer`).
		return typeof ctx.connection.register === 'function'
			? ctx.connection.register(ctx, '/dsh-conversation-tree', handler)
			: ctx.connection.rpc.handle('/dsh-conversation-tree', handler)
	}, 'dsh-conversation-tree: rpc')
}

export { BranchInputError, editedContent, planBranch }
