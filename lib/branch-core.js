/** Pure branch planning for the dsh-conversation-tree host plugin. */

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
	const start = events.findIndex(event => event.type === 'turn/start' && event.data?.turn === turn)
	if (start === -1) {
		throw new BranchInputError('turn-not-found', `turn ${String(turn)} was not found`, { turn })
	}
	let end = events.findIndex((event, index) =>
		index >= start && event.type === 'turn/end' && event.data?.turn === turn)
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
		event.type === 'user/message'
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
		const config = event?.type === 'request/header' ? event.data?.header?.config : undefined
		if (typeof config === 'object' && config !== null
			&& typeof config.provider === 'string' && typeof config.model === 'string') {
			return clone(config)
		}
	}
	throw new BranchInputError('request-config-not-found', `turn ${String(turn)} has no model request configuration`, { turn })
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
 * Plan one immutable branch mutation.
 * Generate actions seed the child immediately before the selected turn and
 * return the user prompt to replay. Assistant edits seed through the selected
 * closed turn and replace only its final visible assistant message.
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
	if (action === 'edit-assistant') {
		const assistantIndex = assistantEventIndex(events, start, end, turn)
		const seed = clone(events.slice(0, branchCut(events, end)))
		const edited = seed[assistantIndex]
		const original = edited.data.message
		const { replayState: _replayState, ...source } = original.source
		const { usage: _usage, interrupted: _interrupted, ...eventData } = edited.data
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
		return { mode: 'seed-only', seed, config: requestConfig(events, end, turn) }
	}

	const prompts = promptEvents(events, start, end, turn).map((event, index) => ({
		content: index === 0 && action === 'edit-user'
			? editedContent(event.data.content, options.text)
			: clone(event.data.content),
		source: { kind: 'user' },
	}))
	return {
		mode: 'generate',
		seed: clone(events.slice(0, start)),
		config: requestConfig(events, end, turn),
		prompt: prompts[0],
		prompts,
	}
}
