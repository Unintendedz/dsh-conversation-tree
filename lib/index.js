import { withSessionModelSelection } from './session-model-selection.js'
import { BranchInputError, editedContent, planBranch } from './branch-core.js'
import { buildBranchNavigation } from './navigation.js'
import { installLegacyBranchMigration } from './legacy-format.js'

export const name = 'dsh-conversation-tree'
export const inject = ['connection', 'webServer', 'agents', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'sessionController', 'sessionProjections']

const branchEvent = 'dsh-conversation-tree/branch'

function parseBranchId(value) {
	if (value !== null && (typeof value !== 'string' || value === '')) {
		throw new Error(`dsh-conversation-tree projection: invalid branch id ${JSON.stringify(value)}`)
	}
	return value
}

const branchIdSchema = { parse: parseBranchId }
const branchProjection = {
	key: 'dsh-conversation-tree',
	stateSchema: branchIdSchema,
	init: () => null,
	apply: (state, event) => {
		if (event.type !== branchEvent) return state
		const marker = event.data
		return marker?.version === 1 && typeof marker.sessionId === 'string' && marker.sessionId !== ''
			? marker.sessionId
			: null
	},
	wire: { viewSchema: branchIdSchema, view: state => state },
	stateVersion: 1,
}

class BranchOperationError extends Error {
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
			return { meta: handle.header, inheritedEventCount: handle.inheritedEventCount, events: (await handle.read()).events }
		} finally { await handle.close() }
	}
	return inspect && typeof persistence.inspect === 'function'
		? persistence.inspect(sessionId)
		: persistence.load(sessionId)
}

async function sourceFor(ctx, sessionId) {
	const live = ctx.sessions.get(sessionId)
	if (live !== undefined) {
		return { header: live.header, events: live.snapshotEvents(), inheritedEventCount: live.inheritedEventCount, agent: ctx.agents.get(sessionId) }
	}
	try {
		const loaded = await readStoredSource(ctx, sessionId)
		return { header: loaded.meta, events: loaded.events, inheritedEventCount: loaded.inheritedEventCount, agent: undefined }
	} catch (error) {
		throw new BranchOperationError(
			'session-not-found',
			`dsh-conversation-tree could not load session "${sessionId}": ${String(error)}`,
			{ sessionId },
		)
	}
}

async function navigationSourceFor(ctx, sessionId) {
	const live = ctx.sessions.get(sessionId)
	if (live !== undefined) return { header: live.header, events: live.snapshotEvents(), inheritedEventCount: live.inheritedEventCount, agent: ctx.agents.get(sessionId) }
	try {
		const loaded = await readStoredSource(ctx, sessionId, true)
		return { header: loaded.meta, events: loaded.events, inheritedEventCount: loaded.inheritedEventCount, agent: undefined }
	} catch (error) {
		throw new BranchOperationError(
			'session-not-found',
			`dsh-conversation-tree could not inspect session "${sessionId}": ${String(error)}`,
			{ sessionId },
		)
	}
}

async function compositionFor(ctx, source) {
	const presets = ctx.get('agentPresets')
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

function agentOptions(config) {
	return {
		provider: config.provider,
		model: config.model,
		...(typeof config.maxTokens === 'number' ? { maxTokens: config.maxTokens } : {}),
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
			sessionId, ...selection,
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
	return ctx.workspaceRegistry.list().find(workspace => workspace.sessionIds.includes(sessionId))
}

function badRequest(message, details = {}) {
	return { ok: false, error: { code: 'bad-request', message, details } }
}

function ordinarySource(source) {
	return !source.events.some(event => event?.type === 'subagent/descriptor')
}

/** Read branch ownership omitted from DSH's cold seeded-session summaries. */
export async function branchProvenance(ctx, payload) {
	if (!Array.isArray(payload?.sessionIds) || payload.sessionIds.length > 64
		|| payload.sessionIds.some(id => typeof id !== 'string' || id === '')) {
		throw new BranchInputError('invalid-session', 'sessionIds must contain at most 64 non-empty session ids')
	}
	const entries = await Promise.all([...new Set(payload.sessionIds)].map(async sessionId => {
		try {
			const source = await navigationSourceFor(ctx, sessionId)
			const marker = source.events.reduce(branchProjection.apply, branchProjection.init())
			return [sessionId, ordinarySource(source) && marker === sessionId]
		} catch {
			return null
		}
	}))
	return Object.fromEntries(entries.filter(entry => entry !== null))
}

/** Load the ordinary connected sessions in this workspace and derive all counters for one branch. */
export async function branchNavigation(ctx, payload) {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)
		|| typeof payload.sessionId !== 'string' || payload.sessionId === '') {
		throw new BranchInputError('invalid-session', 'sessionId must be a non-empty string')
	}
	const current = await navigationSourceFor(ctx, payload.sessionId)
	if (!ordinarySource(current)) return { user: {}, assistant: {} }
	const workspace = workspaceFor(ctx, payload.sessionId)
	const ids = new Set(workspace?.sessionIds ?? [payload.sessionId])
	ids.add(payload.sessionId)
	const sources = new Map([[payload.sessionId, current]])
	await Promise.all([...ids].filter(id => id !== payload.sessionId).map(async id => {
		try {
			const source = await navigationSourceFor(ctx, id)
			if (ordinarySource(source)) sources.set(id, source)
		} catch {
			// One stale workspace attachment must not remove navigation for healthy branches.
		}
	}))
	return buildBranchNavigation(sources, payload.sessionId)
}

/** Create one immutable child branch from a completed source turn. */
export async function createBranch(ctx, payload, ids = {}) {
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
		const live = ctx.sessions.get(payload.sessionId)
		const projection = live === undefined
			? ctx.sessionProjections.restore([], source.events, 0, source.header, source.inheritedEventCount).snapshot
			: ctx.sessionProjections.snapshot(live, ['modelSelection'])
		current = projection.values.modelSelection?.next ?? ctx.get('agentDefaultModel').currentSelection()
	}
	const selection = modelSelection(current)
	const composition = await compositionFor(ctx, source)
	const sessionId = `session-${(ids.randomUUID ?? (() => crypto.randomUUID()))()}`
	const seed = [...plan.seed, {
		type: branchEvent,
		seq: plan.seed.length,
		time: (ids.now ?? Date.now)(),
		data: { version: 1, sessionId },
		ignorable: true,
	}]
	const setup = async (childCtx, agent) => {
		await composition.setup(childCtx)
		// A cut before turn/start may retain the parent's pending inbox splice.
		// Resume must discard that pending copy before our explicit prompt replay.
		if (source.header.version === 3 && agent?.inbox) agent.inbox.clear()
	}

	let handle
	try {
		const options = {
			sessionId,
			seed,
			inheritedEventCount: plan.seed.length,
			meta: {
				...(source.header.cwd === undefined ? {} : { cwd: source.header.cwd }),
				parentSession: payload.sessionId,
				isSeeded: true,
				...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
			},
			agentOptions: agentOptions(selection),
			setup,
		}
		if (source.header.version === 3) {
			// The V3 create API accepts only inherited events as its seed. Persist
			// the complete child snapshot through the native handle, then resume it
			// so our ignorable ownership record remains outside the inherited cut.
			const header = { version: 3, id: sessionId, createdAt: (ids.now ?? Date.now)(), delegationDepth: 0, ...options.meta }
			const marker = { ...seed.at(-1), seq: plan.seed.length + 1 }
			const events = [...plan.seed, {
				type: 'session/end-seed', seq: plan.seed.length, time: marker.time, data: { inherited: true },
			}, marker]
			const stored = await ctx.sessionPersistence.create(header, { inheritedEventCount: plan.seed.length })
			try { await stored.append(events) } finally { await stored.close() }
			handle = await ctx.agents.resume({ resumeSessionId: sessionId, agentOptions: options.agentOptions, setup })
		} else {
			handle = await ctx.agents.create(options)
		}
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

	if (plan.mode === 'generate') {
		// Queue the complete human input batch before waking the child. Separate
		// messages preserve the original prompt identity used by branch navigation.
		// Native Inbox claims all next-step inputs before ONE next-turn input.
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

/** Mutate only a live, unclaimed human input; never resume or stop its agent. */
export function updatePendingInput(ctx, payload) {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)
		|| typeof payload.sessionId !== 'string' || payload.sessionId.trim() === ''
		|| typeof payload.itemId !== 'string' || payload.itemId.trim() === ''
		|| !['edit', 'remove'].includes(payload.action)
		|| (payload.action === 'edit' && (typeof payload.text !== 'string' || payload.text.trim() === ''
			|| typeof payload.expectedText !== 'string'))) {
		throw new BranchInputError('invalid-pending-input', 'pending input requires a session, item, action, and non-blank edit text with its original text')
	}
	const agent = ctx.agents.get(payload.sessionId)
	const message = agent?.inbox.nextTurn.find(item => item.id === payload.itemId)
		?? agent?.inbox.nextStep.find(item => item.id === payload.itemId)
	if (message === undefined) {
		throw new BranchOperationError('queue-item-not-found', 'this message is no longer pending')
	}
	if (message.role !== 'user' || message.source?.kind !== 'user'
		|| !ordinarySource({ events: agent.session.snapshotEvents() })) {
		throw new BranchOperationError('queue-not-editable', 'only ordinary sessions with pending human input can be changed')
	}
	if (payload.action === 'remove') {
		// The native removal also retires any prompt attachment receipts.
		return ctx.sessionController.updateQueue({
			sessionId: payload.sessionId, itemId: payload.itemId, action: { kind: 'remove' },
		})
	}
	const originalText = message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
	if (originalText !== payload.expectedText) {
		throw new BranchOperationError('queue-conflict', 'this pending message was changed by another client; reopen it before saving')
	}
	// Read and replace synchronously, preserving native identity, placement, source,
	// and live attachments. Client-supplied attachment references are never accepted.
	if (!agent.inbox.replace(payload.itemId, { ...message, content: editedContent(message.content, payload.text) })) {
		throw new BranchOperationError('queue-item-not-found', 'this message is no longer pending')
	}
	return { accepted: true }
}

/** Mount the dedicated branch RPC channel. */
export function apply(ctx) {
	installLegacyBranchMigration(ctx)
	ctx.inject(['sessionProjections'], projectionCtx => {
		projectionCtx.sessionProjections.register(branchProjection)
	})
	ctx.effect(() => {
		const handler = async (endpoint, payload) => {
		if (!['branch', 'navigation', 'provenance', 'pending-input'].includes(endpoint)) {
			return badRequest(`unknown dsh-conversation-tree endpoint "${endpoint}"`)
		}
		try {
			return {
				ok: true,
				value: endpoint === 'pending-input' ? updatePendingInput(ctx, payload)
					: endpoint === 'branch' ? await createBranch(ctx, payload)
					: endpoint === 'provenance' ? await branchProvenance(ctx, payload)
						: await branchNavigation(ctx, payload),
			}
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
		// Pass the caller context explicitly: the 0.1.5 rpc getter captures a
		// service shadow without the caller's webServer injection.
		return typeof ctx.connection.register === 'function'
			? ctx.connection.register(ctx, '/dsh-conversation-tree', handler)
			: ctx.connection.rpc.handle('/dsh-conversation-tree', handler, { authority: 'trusted-host' })
	}, 'dsh-conversation-tree: rpc')
}

export { BranchInputError, planBranch }
