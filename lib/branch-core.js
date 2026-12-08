/** Pure branch planning and V4 seed assembly for dsh-conversation-tree. */

export const BRANCH_EVENT_TYPE = 'dsh-conversation-tree/branch'

export class BranchInputError extends Error {
	constructor(code, message, details = {}) {
		super(message)
		this.name = 'BranchInputError'
		this.code = code
		this.details = details
	}
}

function clone(value) {
	return structuredClone(value)
}

function nonBlankText(value) {
	return typeof value === 'string' && value.trim() !== ''
}

function messageHasText(message) {
	return Array.isArray(message?.content)
		&& message.content.some(block => block?.type === 'text' && typeof block.text === 'string')
}

export function editedContent(content, text) {
	const result = []
	let replaced = false
	for (const block of content) {
		if (block?.type === 'text') {
			if (!replaced) {
				result.push({ type: 'text', text })
				replaced = true
			}
			continue
		}
		result.push(clone(block))
	}
	if (!replaced) result.unshift({ type: 'text', text })
	return result
}

function turnBounds(events, turn, allowInterrupted) {
	const start = events.findIndex(event => event?.type === 'turn/start' && event.data?.turn === turn)
	if (start === -1) {
		throw new BranchInputError('turn-not-found', `turn ${String(turn)} was not found`, { turn })
	}
	let end = events.findIndex((event, index) =>
		index >= start && event?.type === 'turn/end' && event.data?.turn === turn)
	if (end === -1 && allowInterrupted) {
		for (let index = events.length - 1; index >= start; index--) {
			if (events[index]?.type === 'step/end' && events[index].data?.turn === turn) {
				end = index
				break
			}
		}
	}
	if (end === -1) {
		throw new BranchInputError('turn-incomplete', `turn ${String(turn)} has not completed`, { turn })
	}
	return { start, end }
}

function promptEvents(events, start, end, turn) {
	const found = events.slice(start, end + 1).filter(event =>
		event?.type === 'user/message'
		&& event.data?.role === 'user'
		&& event.data?.source?.kind === 'user'
		&& Array.isArray(event.data?.content))
	if (found.length === 0) {
		throw new BranchInputError('user-message-not-found', `turn ${String(turn)} has no editable user message`, { turn })
	}
	return found
}

function requestConfig(events, end, turn) {
	for (let index = end; index >= 0; index--) {
		const event = events[index]
		const header = event?.type === 'request/header' ? event.data?.header : undefined
		const config = header?.config
		if (typeof config === 'object' && config !== null
			&& typeof config.provider === 'string' && typeof config.model === 'string') {
			const proposal = clone(config)
			if (header.adapterDefaults?.maxTokens === true) delete proposal.maxTokens
			if (header.adapterDefaults?.reasoningEffort === true) delete proposal.reasoningEffort
			return proposal
		}
	}
	return null
}

function assistantEventIndex(events, start, end, turn) {
	for (let index = end; index >= start; index--) {
		const event = events[index]
		if (event?.type === 'assistant/message'
			&& event.data?.turn === turn
			&& messageHasText(event.data?.message)) return index
	}
	throw new BranchInputError('assistant-message-not-found', `turn ${String(turn)} has no editable assistant reply`, { turn })
}

function branchCut(events, turnEnd) {
	let cut = turnEnd + 1
	while (cut < events.length && events[cut]?.type !== 'turn/start') cut++
	return cut
}

/**
 * Plan one immutable branch operation.
 *
 * - `edit-user` and `regenerate` inherit `events[0 .. start - 1]` unchanged and
 *   return human prompts to replay on the child agent.
 * - `edit-assistant` inherits `events[0 .. assistantIndex - 1]` unchanged so the
 *   inherited prefix stays byte-identical to the parent, then places the edited
 *   assistant reply and closing step/turn events in `tailEvents` right after
 *   `session/end-seed`, stripping stale reasoning blocks.
 */
export function planBranch(events, options) {
	if (!Array.isArray(events)) {
		throw new BranchInputError('invalid-events', 'events must be an array')
	}
	const action = options?.action
	const turn = options?.turn
	if (!['regenerate', 'edit-user', 'edit-assistant'].includes(action)) {
		throw new BranchInputError('invalid-action', 'unsupported branch action', { action })
	}
	if (!Number.isSafeInteger(turn) || turn < 0) {
		throw new BranchInputError('invalid-turn', 'turn must be a non-negative safe integer', { turn })
	}
	if (action !== 'regenerate' && !nonBlankText(options?.text)) {
		throw new BranchInputError('invalid-text', 'edited text cannot be blank')
	}

	const { start, end } = turnBounds(events, turn, action !== 'edit-assistant')
	const config = requestConfig(events, end, turn)

	if (action === 'edit-assistant') {
		const assistantIndex = assistantEventIndex(events, start, end, turn)
		const cut = branchCut(events, end)
		const inheritedPrefix = clone(events.slice(0, assistantIndex))
		const tailEvents = clone(events.slice(assistantIndex, cut))
		const edited = tailEvents[0]
		const original = edited.data.message
		const { replayState: _replayState, ...source } = original.source ?? { kind: 'model' }
		const { usage: _usage, interrupted: _interrupted, ...eventData } = edited.data
		edited.surfaceOp = edited.surfaceOp ?? 'append'
		edited.data = {
			...eventData,
			...(Object.hasOwn(eventData, 'stream') ? { stream: [] } : {}),
			message: {
				...original,
				id: (options.newMessageId ?? (() => crypto.randomUUID()))(),
				content: [{ type: 'text', text: options.text }],
				source,
			},
		}
		return {
			mode: 'seed-only',
			role: 'assistant',
			action,
			turn,
			inheritedEventCount: inheritedPrefix.length,
			seed: inheritedPrefix,
			tailEvents,
			config,
		}
	}

	const prompts = promptEvents(events, start, end, turn).map((event, index) => ({
		content: index === 0 && action === 'edit-user'
			? editedContent(event.data.content, options.text)
			: clone(event.data.content),
		source: { kind: 'user' },
	}))
	const inheritedPrefix = clone(events.slice(0, start))
	return {
		mode: 'generate',
		role: action === 'edit-user' ? 'user' : 'assistant',
		action,
		turn,
		inheritedEventCount: inheritedPrefix.length,
		seed: inheritedPrefix,
		tailEvents: [],
		config,
		prompt: prompts[0],
		prompts,
	}
}

/**
 * Assemble the complete child constructor seed with contiguous `seq` numbers,
 * an exact `session/end-seed` boundary at `plan.inheritedEventCount`, any
 * post-cut turn closers (`tailEvents`), and the plugin's v2 lineage marker.
 */
export function buildChildSeed(plan, markerData, now = Date.now()) {
	const count = plan.inheritedEventCount
	const result = plan.seed.map((event, index) => (event.seq === index ? event : { ...event, seq: index }))
	let seq = count
	const cutTime = count > 0 ? (result[count - 1]?.time ?? now) : now
	result.push({
		type: 'session/end-seed',
		seq: seq++,
		time: cutTime,
		data: { inherited: true },
	})
	for (const [index, tail] of (plan.tailEvents ?? []).entries()) {
		result.push({
			...tail,
			seq: seq++,
			time: index === 0 ? Math.max(now, cutTime) : Math.max(tail.time ?? now, cutTime),
		})
	}
	result.push({
		type: BRANCH_EVENT_TYPE,
		seq: seq++,
		time: Math.max(now, cutTime),
		data: markerData,
		ignorable: true,
	})
	return result
}
