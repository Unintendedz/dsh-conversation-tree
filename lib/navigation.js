/** Durable branch inference, inline version counters, and turn-canvas graph builder. */

import { BRANCH_EVENT_TYPE } from './branch-core.js'

const MIGRATED_BRANCH_EVENT_TYPE = `plugin:${BRANCH_EVENT_TYPE}`

function sameJson(left, right) {
	return JSON.stringify(left) === JSON.stringify(right)
}

function visibleContent(content) {
	if (!Array.isArray(content)) return null
	const text = content
		.filter(block => block?.type === 'text' && typeof block.text === 'string')
		.map(block => block.text.trim())
		.filter(Boolean)
		.join('\n\n')
	const nonText = content.some(block => block?.type !== 'text')
	return text === '' && !nonText ? null : { text, nonText }
}

function normalizeModelTag(value) {
	if (typeof value === 'string' && value.trim() !== '') return value.trim()
	if (typeof value === 'object' && value !== null) {
		if (typeof value.model === 'string' && value.model.trim() !== '') return value.model.trim()
	}
	return null
}

function eventFingerprint(event) {
	const type = typeof event?.type === 'string' ? event.type : ''
	const time = typeof event?.time === 'number' ? String(event.time) : ''
	if (type === 'user/message') {
		return `${type}|${time}|${String(event.data?.id ?? '')}|${JSON.stringify(event.data?.content ?? null)}`
	}
	if (type === 'assistant/message') {
		return `${type}|${time}|${String(event.data?.turn ?? '')}|${String(event.data?.message?.id ?? '')}|${JSON.stringify(event.data?.message?.content ?? null)}`
	}
	if (type === 'turn/start' || type === 'turn/end' || type === 'step/start' || type === 'step/end') {
		return `${type}|${time}|${String(event.data?.turn ?? '')}|${String(event.data?.step ?? '')}`
	}
	if (type === BRANCH_EVENT_TYPE || type === MIGRATED_BRANCH_EVENT_TYPE) {
		return `${type}|${time}|${String(event.data?.sessionId ?? '')}`
	}
	return `${type}|${time}`
}

function computePrefixHashes(events) {
	const len = events.length
	const h1 = new Uint32Array(len)
	const h2 = new Uint32Array(len)
	let a = 0x811c9dc5
	let b = 0x01000193
	for (let i = 0; i < len; i++) {
		const text = eventFingerprint(events[i])
		for (let j = 0; j < text.length; j++) {
			const code = text.charCodeAt(j)
			a = Math.imul(a ^ code, 0x01000193) >>> 0
			b = Math.imul(b ^ ((code + j) & 0xffff), 0x85ebca6b) >>> 0
		}
		a = Math.imul(a ^ 0xff, 0x01000193) >>> 0
		b = Math.imul(b ^ 0x55, 0xc2b2ae35) >>> 0
		h1[i] = a
		h2[i] = b
	}
	return { h1, h2 }
}

function matchesInheritedPrefix(parent, child) {
	const len = child?.inheritedEventCount
	if (!Number.isSafeInteger(len) || len <= 0) return false
	if (!parent?.prefixH1 || !child?.prefixH1) return false
	if (parent.eventCount < len || child.eventCount < len) return false
	return parent.prefixH1[len - 1] === child.prefixH1[len - 1]
		&& parent.prefixH2[len - 1] === child.prefixH2[len - 1]
}

export function extractBranchMarker(events, expectedSessionId) {
	if (!Array.isArray(events)) return null
	let matched = null
	for (const event of events) {
		if (event?.type !== BRANCH_EVENT_TYPE && event?.type !== MIGRATED_BRANCH_EVENT_TYPE) continue
		const data = event.data
		if (typeof data?.sessionId !== 'string' || data.sessionId === '') continue
		if (expectedSessionId !== undefined && data.sessionId !== expectedSessionId) continue
		if (data.version === 2
			&& typeof data.parentId === 'string' && data.parentId !== ''
			&& Number.isSafeInteger(data.turn) && data.turn >= 0
			&& (data.role === 'user' || data.role === 'assistant')
			&& ['edit-user', 'regenerate', 'edit-assistant'].includes(data.action)) {
			matched = {
				version: 2,
				sessionId: data.sessionId,
				parentId: data.parentId,
				turn: data.turn,
				role: data.role,
				action: data.action,
				model: normalizeModelTag(data.model),
			}
		} else if (data.version === 1) {
			matched = {
				version: 1,
				sessionId: data.sessionId,
			}
		}
	}
	return matched
}

function previewUserMessage(event) {
	if (event?.type !== 'user/message' || event.data?.role !== 'user') return null
	if (event.data?.source !== undefined && event.data?.source?.kind !== 'user') return null
	const content = Array.isArray(event.data?.content) ? event.data.content : []
	const text = content
		.filter(block => block?.type === 'text' && typeof block.text === 'string')
		.map(block => block.text.trim())
		.filter(Boolean)
		.join('\n\n')
	const attachments = content.filter(block => block?.type !== 'text').length
	if (text === '' && attachments === 0) return null
	return {
		role: 'user',
		text,
		attachments,
		toolCalls: [],
		model: null,
		time: typeof event.time === 'number' ? event.time : 0,
	}
}

function previewAssistantMessage(event) {
	if (event?.type !== 'assistant/message') return null
	const message = event.data?.message
	const content = Array.isArray(message?.content) ? message.content : []
	const text = content
		.filter(block => block?.type === 'text' && typeof block.text === 'string')
		.map(block => block.text.trim())
		.filter(Boolean)
		.join('\n\n')
	const toolCalls = content
		.filter(block => (block?.type === 'tool-call' || block?.type === 'tool_use') && typeof block.name === 'string' && block.name.trim() !== '')
		.map(block => block.name.trim())
	const attachments = content.filter(block =>
		block?.type !== 'text'
		&& block?.type !== 'reasoning'
		&& block?.type !== 'thinking'
		&& block?.type !== 'tool-call'
		&& block?.type !== 'tool_use').length
	if (text === '' && toolCalls.length === 0 && attachments === 0) return null
	return {
		role: 'assistant',
		text,
		attachments,
		toolCalls,
		model: normalizeModelTag(message?.source?.model),
		time: typeof event.time === 'number' ? event.time : 0,
	}
}

/**
 * Extract a compact, read-only turn-by-turn transcript for previewing an
 * archived (or any persisted) session without mutating archive state.
 */
export function buildSessionPreview(source, metadata = { labels: {} }) {
	const header = source?.header ?? {}
	const sessionId = typeof header.id === 'string' ? header.id : ''
	const events = Array.isArray(source?.events) ? source.events : []

	let title = null
	for (let index = events.length - 1; index >= 0; index--) {
		const event = events[index]
		if (event?.type === 'session/title' && typeof event.data?.title === 'string' && event.data.title.trim() !== '') {
			title = event.data.title.trim()
			break
		}
	}

	const starts = []
	for (let index = 0; index < events.length; index++) {
		const turn = events[index]?.type === 'turn/start' ? events[index].data?.turn : undefined
		if (Number.isSafeInteger(turn)) starts.push({ index, turn })
	}

	const turns = []
	for (let row = 0; row < starts.length; row++) {
		const { index: startIndex, turn } = starts[row]
		const endExclusive = starts[row + 1]?.index ?? events.length
		let completed = false
		let model = null
		const messages = []

		for (let index = startIndex + 1; index < endExclusive; index++) {
			const event = events[index]
			if (event?.type === 'turn/end' && event.data?.turn === turn) {
				completed = true
				continue
			}
			if (event?.type === 'request/header') {
				const reqModel = normalizeModelTag(event.data?.header?.config?.model)
				if (reqModel !== null) model = reqModel
				continue
			}
			const userMessage = previewUserMessage(event)
			if (userMessage !== null) {
				messages.push(userMessage)
				continue
			}
			if (event?.type === 'assistant/message' && event.data?.turn === turn) {
				const assistantMessage = previewAssistantMessage(event)
				if (assistantMessage !== null) {
					if (assistantMessage.model !== null) model = assistantMessage.model
					messages.push(assistantMessage)
				}
			}
		}

		if (messages.length > 0) {
			turns.push({ turn, completed, model, messages })
		}
	}

	const label = typeof metadata?.labels?.[sessionId] === 'string' && metadata.labels[sessionId] !== ''
		? metadata.labels[sessionId]
		: null

	return {
		sessionId,
		title,
		label,
		createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
		turns,
	}
}

/**
 * Summarize a raw session into a compact, cacheable digest so host memory never
 * retains multi-megabyte tool outputs or streaming deltas across cold reads.
 */
export function digestSessionSource(source) {
	if (source?.kind === 'digest') return source
	const header = source?.header ?? {}
	const id = header.id ?? ''
	const events = Array.isArray(source?.events) ? source.events : []
	const inheritedEventCount = source?.inheritedEventCount ?? header.seedLength ?? 0
	const ordinary = header.origin !== 'subagent'
		&& !events.some(event => event?.type === 'subagent/descriptor')
	const branchMarker = extractBranchMarker(events, id || undefined)

	const starts = []
	for (let index = 0; index < events.length; index++) {
		const turn = events[index]?.type === 'turn/start' ? events[index].data?.turn : undefined
		if (Number.isSafeInteger(turn)) starts.push({ index, turn })
	}

	const turns = []
	for (let row = 0; row < starts.length; row++) {
		const { index: startIndex, turn } = starts[row]
		const endExclusive = starts[row + 1]?.index ?? events.length
		let completed = false
		let user = null
		let userSignature = null
		let assistant = null
		let assistantIndex = -1
		let assistantSignature = null
		let model = null

		for (let index = startIndex + 1; index < endExclusive; index++) {
			const event = events[index]
			if (event?.type === 'turn/end' && event.data?.turn === turn) {
				completed = true
			}
			if (event?.type === 'request/header') {
				const reqModel = normalizeModelTag(event.data?.header?.config?.model)
				if (reqModel !== null) model = reqModel
			}
			if (user === null && event?.type === 'user/message' && event.data?.role === 'user'
				&& (event.data?.source === undefined || event.data?.source?.kind === 'user')) {
				const parsed = visibleContent(event.data.content)
				if (parsed !== null) {
					user = parsed
					userSignature = JSON.stringify(event.data.content)
				}
			}
			if (event?.type === 'assistant/message' && event.data?.turn === turn) {
				const msgModel = normalizeModelTag(event.data?.message?.source?.model)
				if (msgModel !== null) model = msgModel
				const parsed = visibleContent(event.data?.message?.content)
				if (parsed !== null) {
					assistant = parsed
					assistantIndex = index
					assistantSignature = JSON.stringify(event.data?.message?.content)
				}
			}
		}

		if (user !== null || assistant !== null) {
			turns.push({
				turn,
				startIndex,
				completed,
				userText: user?.text ?? '',
				userNonText: user?.nonText ?? false,
				hasUser: user !== null,
				userSignature,
				assistantIndex,
				assistantText: assistant?.text ?? '',
				assistantNonText: assistant?.nonText ?? false,
				hasAssistant: assistant !== null,
				assistantSignature,
				model,
			})
		}
	}

	const endSeed = Number.isSafeInteger(inheritedEventCount)
		&& inheritedEventCount >= 0
		&& events[inheritedEventCount]?.type === 'session/end-seed'
	const postCutAssistantTurn = endSeed && events[inheritedEventCount + 1]?.type === 'assistant/message'
		&& Number.isSafeInteger(events[inheritedEventCount + 1]?.data?.turn)
		? events[inheritedEventCount + 1].data.turn
		: null

	let title = null
	for (let index = events.length - 1; index >= 0; index--) {
		const event = events[index]
		if (event?.type === 'session/title' && typeof event.data?.title === 'string' && event.data.title.trim() !== '') {
			title = event.data.title.trim()
			break
		}
	}

	let rootAnchor = null
	for (const event of events) {
		if (event?.type === 'user/message' && event.data?.role === 'user') {
			if (typeof event.data?.id === 'string' && event.data.id !== '') {
				rootAnchor = `u:${event.data.id}`
				break
			}
			if (Number.isSafeInteger(event.time) && event.time > 0) {
				rootAnchor = `t:${String(event.time)}`
				break
			}
		}
	}

	const { h1: prefixH1, h2: prefixH2 } = computePrefixHashes(events)

	return {
		kind: 'digest',
		id,
		header: {
			id,
			parentSession: header.parentSession,
			createdAt: header.createdAt ?? 0,
			origin: header.origin,
			isSeeded: header.isSeeded === true,
		},
		inheritedEventCount,
		ordinary,
		branchMarker,
		postCutAssistantTurn,
		title,
		rootAnchor,
		eventCount: events.length,
		prefixH1,
		prefixH2,
		turns,
	}
}

/**
 * Resolve direct parent session IDs across both explicit `header.parentSession`
 * links and DSH 0.2.2+ unparented native forks (`isSeeded: true` with an exact
 * copied event prefix).
 */
export function resolveEffectiveParents(digests) {
	const parentById = new Map()
	for (const [id, digest] of digests) {
		const explicit = digest?.header?.parentSession
		if (typeof explicit === 'string' && explicit !== '' && digests.has(explicit) && explicit !== id) {
			parentById.set(id, explicit)
		}
	}

	for (const [id, digest] of digests) {
		if (parentById.has(id)) continue
		if (digest?.header?.isSeeded !== true || !Number.isSafeInteger(digest.inheritedEventCount) || digest.inheritedEventCount <= 0) {
			continue
		}
		const candidates = []
		for (const [candId, cand] of digests) {
			if (candId === id) continue
			if (cand.inheritedEventCount >= digest.inheritedEventCount) continue
			if (!matchesInheritedPrefix(cand, digest)) continue
			candidates.push(candId)
		}
		if (candidates.length === 0) continue
		candidates.sort((leftId, rightId) => {
			const left = digests.get(leftId)
			const right = digests.get(rightId)
			return (right.inheritedEventCount - left.inheritedEventCount)
				|| sourceOrder(digests, leftId, rightId)
		})
		parentById.set(id, candidates[0])
	}

	return parentById
}

/** Infer or read the immutable branch operation connecting `parent` -> `child`. */
export function inferBranchDescriptor(parentInput, childInput, resolvedParentId) {
	const parent = digestSessionSource(parentInput)
	const child = digestSessionSource(childInput)
	const parentId = resolvedParentId
		?? (typeof child.header.parentSession === 'string' && child.header.parentSession !== ''
			? child.header.parentSession
			: (child.header.isSeeded && matchesInheritedPrefix(parent, child) ? parent.header.id : null))
	const seedLength = child.inheritedEventCount
	if (typeof parentId !== 'string' || parentId === '' || parent.header.id !== parentId
		|| !Number.isSafeInteger(seedLength) || seedLength < 0) {
		return null
	}

	if (child.branchMarker?.version === 2 && child.branchMarker.parentId === parentId) {
		const turnRecord = child.turns.find(item => item.turn === child.branchMarker.turn)
		return {
			parentId,
			turn: child.branchMarker.turn,
			role: child.branchMarker.role,
			action: child.branchMarker.action,
			model: turnRecord?.model ?? child.branchMarker.model ?? null,
		}
	}

	// v1.0 seed-cut assistant edit without an explicit v2 marker (e.g. synthetic tests).
	if (child.postCutAssistantTurn !== null) {
		const childTurn = child.turns.find(item => item.turn === child.postCutAssistantTurn)
		const parentTurn = parent.turns.find(item => item.turn === child.postCutAssistantTurn)
		if (childTurn !== undefined && parentTurn !== undefined
			&& childTurn.assistantSignature !== parentTurn.assistantSignature) {
			return {
				parentId,
				turn: child.postCutAssistantTurn,
				role: 'assistant',
				action: 'edit-assistant',
				model: childTurn.model ?? parentTurn.model ?? null,
			}
		}
	}

	// Historical v0.8/v0.9 assistant edit where the assistant event sat inside seedLength.
	for (const childTurn of child.turns) {
		if (childTurn.assistantIndex < 0 || childTurn.assistantIndex >= seedLength) continue
		const parentTurn = parent.turns.find(item => item.turn === childTurn.turn)
		if (parentTurn === undefined || !parentTurn.hasAssistant) continue
		if (childTurn.assistantSignature !== parentTurn.assistantSignature) {
			return {
				parentId,
				turn: childTurn.turn,
				role: 'assistant',
				action: 'edit-assistant',
				model: childTurn.model ?? parentTurn.model ?? null,
			}
		}
	}

	// Plugin-owned generate branches (`v1` marker or `seedLength === 0`): first own turn replaces a parent turn.
	if (child.branchMarker?.version === 1 || seedLength === 0) {
		const ownTurn = child.turns.find(item => item.startIndex >= seedLength)
		if (ownTurn === undefined || !ownTurn.hasUser) return null
		const parentTurn = parent.turns.find(item => item.turn === ownTurn.turn)
		if (parentTurn === undefined || !parentTurn.hasUser) return null
		const isRegenerate = ownTurn.userSignature === parentTurn.userSignature
		return {
			parentId,
			turn: ownTurn.turn,
			role: isRegenerate ? 'assistant' : 'user',
			action: isRegenerate ? 'regenerate' : 'edit-user',
			model: ownTurn.model ?? null,
		}
	}

	// Native DSH fork (`ctx.sessions.fork`): seeded after a parent turn without a plugin branch marker.
	const ownTurn = child.turns.find(item => item.startIndex >= seedLength)
	const lastInherited = child.turns.findLast(item => item.startIndex < seedLength)
	if (ownTurn === undefined && lastInherited === undefined) return null
	const turn = ownTurn !== undefined ? ownTurn.turn : lastInherited.turn + 1
	return {
		parentId,
		turn,
		role: null,
		action: 'fork',
		model: ownTurn?.model ?? null,
	}
}

function sourceOrder(digests, leftId, rightId) {
	const left = digests.get(leftId)?.header
	const right = digests.get(rightId)?.header
	return (left?.createdAt ?? 0) - (right?.createdAt ?? 0) || leftId.localeCompare(rightId)
}

function samePoint(descriptor, role, turn) {
	return descriptor?.role === role && descriptor.turn === turn
}

export function connectedFamilyIds(digests, currentId, parentById = resolveEffectiveParents(digests)) {
	let root = currentId
	const ancestry = new Set([root])
	while (typeof parentById.get(root) === 'string') {
		const parentId = parentById.get(root)
		if (!digests.has(parentId) || ancestry.has(parentId)) break
		ancestry.add(parentId)
		root = parentId
	}
	const children = new Map()
	for (const id of digests.keys()) {
		const parentId = parentById.get(id)
		if (typeof parentId !== 'string' || !digests.has(parentId)) continue
		const rows = children.get(parentId) ?? []
		rows.push(id)
		children.set(parentId, rows)
	}
	for (const rows of children.values()) rows.sort((left, right) => sourceOrder(digests, left, right))
	const result = []
	const visit = (id, path) => {
		if (path.has(id)) return
		result.push(id)
		const next = new Set(path)
		next.add(id)
		for (const childId of children.get(id) ?? []) visit(childId, next)
	}
	visit(root, new Set())
	return { rootId: root, sessionIds: result }
}

function lineageChain(descriptors, rootId, sessionId) {
	const chain = []
	const seen = new Set()
	let id = sessionId
	while (!seen.has(id) && id !== rootId) {
		seen.add(id)
		const descriptor = descriptors.get(id)
		if (descriptor === undefined) return null
		chain.unshift({ sessionId: id, ...descriptor })
		id = descriptor.parentId
	}
	if (id !== rootId) return null
	return [{ sessionId: rootId, turn: -1, role: null, action: null, model: null }, ...chain]
}

function effectiveTurnsForSession(digests, descriptors, sessionId) {
	const digest = digests.get(sessionId)
	if (digest === undefined) return []
	const turns = [...digest.turns]
	const descriptor = descriptors.get(sessionId)
	if (descriptor !== undefined && !turns.some(item => item.turn === descriptor.turn)) {
		if (descriptor.action === 'fork') {
			turns.push({
				turn: descriptor.turn,
				startIndex: digest.inheritedEventCount,
				completed: false,
				pending: false,
				waiting: true,
				userText: '',
				userNonText: false,
				hasUser: false,
				userSignature: null,
				assistantIndex: -1,
				assistantText: '',
				assistantNonText: false,
				hasAssistant: false,
				assistantSignature: null,
				model: descriptor.model ?? null,
			})
		} else {
			const parentTurn = digests.get(descriptor.parentId)?.turns.find(item => item.turn === descriptor.turn)
			turns.push({
				turn: descriptor.turn,
				startIndex: digest.inheritedEventCount,
				completed: false,
				pending: true,
				waiting: false,
				userText: descriptor.action === 'regenerate' ? (parentTurn?.userText ?? '') : '',
				userNonText: descriptor.action === 'regenerate' ? (parentTurn?.userNonText ?? false) : false,
				hasUser: true,
				userSignature: null,
				assistantIndex: -1,
				assistantText: '',
				assistantNonText: false,
				hasAssistant: false,
				assistantSignature: null,
				model: descriptor.model ?? null,
			})
		}
		turns.sort((a, b) => a.turn - b.turn)
	}
	return turns
}

function buildTurnTree(digests, currentId, descriptors, metadata, parentById) {
	const labels = metadata?.labels ?? {}
	const detached = metadata?.detached ?? {}
	const { rootId, sessionIds } = connectedFamilyIds(digests, currentId, parentById)
	const lineages = new Map()
	const reachableIds = []
	for (const id of sessionIds) {
		const lineage = lineageChain(descriptors, rootId, id)
		if (lineage === null) continue
		lineages.set(id, lineage)
		reachableIds.push(id)
	}
	const tree = {
		rootSessionId: rootId,
		currentId,
		sessionIds: reachableIds,
		terminalSessionIds: [],
		labels,
		detached,
		children: [],
	}

	for (const sessionId of reachableIds) {
		const lineage = lineages.get(sessionId)
		const turns = effectiveTurnsForSession(digests, descriptors, sessionId)
		let owner = tree
		for (const [turnIdx, item] of turns.entries()) {
			const ownerStep = lineage.findLast(step => step.turn <= item.turn) ?? lineage[0]
			const ownerSessionId = ownerStep.sessionId
			const forkedHere = ownerStep.turn === item.turn
			const isRootFirstTurn = ownerSessionId === rootId && turnIdx === 0
			const key = `${String(item.turn)}\u0000${ownerSessionId}`
			let node = owner.children.find(child => child.key === key)
			if (node === undefined) {
				const ownerDigest = digests.get(ownerSessionId)
				const isNativeFork = forkedHere && ownerStep.action === 'fork'
				node = {
					key,
					turn: item.turn,
					ownerSessionId,
					action: forkedHere ? ownerStep.action : null,
					role: forkedHere ? ownerStep.role : null,
					samePromptAsParent: forkedHere && (ownerStep.action === 'regenerate' || ownerStep.action === 'edit-assistant'),
					userText: item.userText,
					userNonText: item.userNonText,
					assistantText: item.assistantText,
					assistantNonText: item.assistantNonText,
					completed: item.completed,
					pending: item.pending === true,
					waiting: item.waiting === true,
					model: item.model ?? (forkedHere ? ownerStep.model : null),
					sessionTitle: (forkedHere || isRootFirstTurn) ? (ownerDigest?.title ?? null) : null,
					label: (forkedHere || isRootFirstTurn) ? (labels[ownerSessionId] ?? null) : null,
					detached: forkedHere && !isNativeFork ? detached[ownerSessionId] === true : false,
					canDetach: ownerSessionId !== rootId && forkedHere && !isNativeFork,
					sessionIds: [],
					terminalSessionIds: [],
					children: [],
				}
				owner.children.push(node)
			} else if (sessionId === ownerSessionId) {
				// Prefer the originating branch's own turn text/status if an earlier child touched it
				node.userText = item.userText || node.userText
				node.assistantText = item.assistantText || node.assistantText
				node.completed = item.completed
				node.pending = item.pending === true
				node.waiting = item.waiting === true
				node.model = item.model ?? node.model
			}
			if (!node.sessionIds.includes(sessionId)) node.sessionIds.push(sessionId)
			owner = node
		}
		if (!owner.terminalSessionIds.includes(sessionId)) owner.terminalSessionIds.push(sessionId)
	}

	const finish = (node, path) => {
		node.id = `turn-${path.join('-')}`
		delete node.key
		node.children.forEach((child, index) => finish(child, [...path, index]))
	}
	tree.children.forEach((child, index) => finish(child, [index]))
	return tree
}

function versionModel(digests, descriptors, sessionId, turn) {
	const turnItem = digests.get(sessionId)?.turns.find(item => item.turn === turn)
	return turnItem?.model ?? descriptors.get(sessionId)?.model ?? null
}

/**
 * Build inline message counters (`user` and `assistant`) for `currentId` plus
 * the complete family turn-canvas graph (`tree`).
 */
export function buildBranchNavigation(sources, currentId, metadata = { labels: {}, detached: {} }) {
	const empty = { user: {}, assistant: {}, tree: null, metadata: { labels: {}, detached: {} } }
	if (!(sources instanceof Map) || !sources.has(currentId)) return empty

	const digests = new Map()
	for (const [id, source] of sources) {
		const digest = digestSessionSource(source)
		if (digest.ordinary) digests.set(id, digest)
	}
	if (!digests.has(currentId)) return empty

	const parentById = resolveEffectiveParents(digests)
	const descriptors = new Map()
	const children = new Map()
	for (const [id, digest] of digests) {
		const parentId = parentById.get(id)
		if (typeof parentId !== 'string' || !digests.has(parentId)) continue
		const descriptor = inferBranchDescriptor(digests.get(parentId), digest, parentId)
		if (descriptor === null) continue
		descriptors.set(id, descriptor)
		const rows = children.get(parentId) ?? []
		rows.push(id)
		children.set(parentId, rows)
	}
	for (const rows of children.values()) rows.sort((left, right) => sourceOrder(digests, left, right))

	const labels = metadata?.labels ?? {}
	const detached = metadata?.detached ?? {}
	const tree = buildTurnTree(digests, currentId, descriptors, { labels, detached }, parentById)
	const familyIds = new Set([currentId, ...(tree?.sessionIds ?? [])])
	const bySession = Object.fromEntries([...familyIds].map(id => [id, { user: {}, assistant: {} }]))

	const seen = new Set()
	for (const descriptor of descriptors.values()) {
		const { role, turn } = descriptor
		if (role !== 'user' && role !== 'assistant') continue
		let root = descriptor.parentId
		const ancestry = new Set()
		while (!ancestry.has(root) && samePoint(descriptors.get(root), role, turn)) {
			ancestry.add(root)
			root = descriptors.get(root).parentId
		}
		if (ancestry.has(root)) continue
		const groupKey = `${role}:${String(turn)}:${root}`
		if (seen.has(groupKey)) continue
		seen.add(groupKey)
		const ids = [root]
		const visit = (parentId, path) => {
			for (const childId of children.get(parentId) ?? []) {
				if (path.has(childId) || !samePoint(descriptors.get(childId), role, turn)) continue
				ids.push(childId)
				visit(childId, new Set([...path, childId]))
			}
		}
		visit(root, new Set([root]))
		if (ids.length < 2) continue
		const versions = ids.map(id => {
			const own = descriptors.get(id)
			const pointOwn = samePoint(own, role, turn) ? own : null
			return {
				sessionId: id,
				action: pointOwn?.action ?? 'original',
				model: versionModel(digests, descriptors, id, turn),
				label: labels[id] ?? null,
				detached: detached[id] === true,
			}
		})
		for (const [memberIndex, memberId] of ids.entries()) {
			const bucket = bySession[memberId]
			if (bucket !== undefined) {
				bucket[role][turn] = { ids, index: memberIndex, versions }
			}
		}
	}

	const currentCounters = bySession[currentId] ?? { user: {}, assistant: {} }
	return {
		user: currentCounters.user,
		assistant: currentCounters.assistant,
		bySession,
		tree,
		metadata: { labels, detached },
	}
}
