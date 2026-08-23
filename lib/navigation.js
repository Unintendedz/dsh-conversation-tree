/** Durable branch inference and ChatGPT-style per-message navigation groups. */

function sameJson(left, right) {
	return JSON.stringify(left) === JSON.stringify(right)
}

function userContent(events, turn, startAt = 0) {
	for (let index = startAt; index < events.length; index++) {
		const event = events[index]
		if (event?.type === 'turn/end' && event.data?.turn === turn) break
		if (event?.type === 'user/message'
			&& event.data?.role === 'user'
			&& Array.isArray(event.data?.content)) return event.data.content
	}
	return undefined
}

/** Infer the immutable operation represented by one persisted child session. */
export function inferBranchDescriptor(parent, child) {
	const parentId = child?.header?.parentSession
	const seedLength = child?.header?.seedLength
	if (typeof parentId !== 'string' || parent?.header?.id !== parentId
		|| !Number.isSafeInteger(seedLength) || seedLength < 0
		|| !Array.isArray(parent.events) || !Array.isArray(child.events)) return null

	// An assistant edit is a seed-only branch whose inherited assistant event is
	// deliberately replaced before Session appends its end-seed marker.
	for (let index = 0; index < Math.min(seedLength, parent.events.length, child.events.length); index++) {
		const before = parent.events[index]
		const after = child.events[index]
		if (before?.type !== 'assistant/message' || after?.type !== 'assistant/message'
			|| before.data?.turn !== after.data?.turn || sameJson(before.data, after.data)) continue
		const turn = after.data?.turn
		if (Number.isSafeInteger(turn) && turn >= 0) {
			return { parentId, turn, role: 'assistant', action: 'edit-assistant' }
		}
	}

	// Generate branches seed immediately before the target turn. The first own
	// prompt therefore identifies both the target turn and whether it was edited.
	const ownStart = child.events.findIndex((event, index) =>
		index >= seedLength && event?.type === 'turn/start' && Number.isSafeInteger(event.data?.turn))
	if (ownStart === -1) return null
	const turn = child.events[ownStart].data.turn
	const nextContent = userContent(child.events, turn, ownStart + 1)
	const parentStart = parent.events.findIndex(event => event?.type === 'turn/start' && event.data?.turn === turn)
	const previousContent = parentStart === -1 ? undefined : userContent(parent.events, turn, parentStart + 1)
	if (nextContent === undefined || previousContent === undefined) return null
	return sameJson(nextContent, previousContent)
		? { parentId, turn, role: 'assistant', action: 'regenerate' }
		: { parentId, turn, role: 'user', action: 'edit-user' }
}

function sourceOrder(sources, leftId, rightId) {
	const left = sources.get(leftId)?.header
	const right = sources.get(rightId)?.header
	return (left?.createdAt ?? 0) - (right?.createdAt ?? 0) || leftId.localeCompare(rightId)
}

function samePoint(descriptor, role, turn) {
	return descriptor?.role === role && descriptor.turn === turn
}

/** Build only the branch counters that address a message visible in `currentId`. */
export function buildBranchNavigation(sources, currentId) {
	const empty = { user: {}, assistant: {} }
	if (!(sources instanceof Map) || !sources.has(currentId)) return empty

	const descriptors = new Map()
	const children = new Map()
	for (const [id, source] of sources) {
		const parentId = source?.header?.parentSession
		if (typeof parentId !== 'string' || !sources.has(parentId)) continue
		const descriptor = inferBranchDescriptor(sources.get(parentId), source)
		if (descriptor === null) continue
		descriptors.set(id, descriptor)
		const rows = children.get(parentId) ?? []
		rows.push(id)
		children.set(parentId, rows)
	}
	for (const rows of children.values()) rows.sort((left, right) => sourceOrder(sources, left, right))

	const result = { user: {}, assistant: {} }
	const seen = new Set()
	for (const descriptor of descriptors.values()) {
		const { role, turn } = descriptor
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
		const index = ids.indexOf(currentId)
		if (index >= 0 && ids.length > 1) result[role][turn] = { ids, index }
	}
	return result
}
