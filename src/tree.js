/** Pure client-side derivations: sidebar family projection, chat anchors, and 2D Turn Canvas layout. */

export const branchProjectionKey = 'dsh-conversation-tree'
export const lineageAnchorProjectionKey = 'dsh-conversation-tree-anchor'

export const CARD_WIDTH = 264
export const CARD_HEIGHT = 114
export const STACK_HEIGHT = 64
export const H_GAP = 28
export const V_GAP = 42
export const CANVAS_PAD = 36

/** Keep prompt actions mounted when a stopped step never receives turn/end. */
export const interruptedTurnActionsDefinition = {
	kind: 'dsh-conversation-tree-interrupted-actions',
	target: 'chat',
	match: event => {
		const turn = event.data?.turn
		if (!Number.isSafeInteger(turn)) return null
		if (event.type === 'turn/start') return { id: String(turn), role: 'start' }
		return ['step/start', 'step/end', 'turn/end'].includes(event.type)
			? { id: String(turn), role: 'update' }
			: null
	},
	start: (_context, match) => {
		if (match.event.type !== 'turn/start') throw new Error('interrupted actions require turn/start')
		return { turn: match.event.data.turn, ended: false, closed: false, anchorSeq: 0 }
	},
	update: (context, match) => {
		if (match.event.type === 'step/start') return { ...context.state, ended: false }
		if (match.event.type === 'step/end') {
			return { ...context.state, ended: true, anchorSeq: match.event.seq }
		}
		if (match.event.type === 'turn/end') return { ...context.state, closed: true }
		return context.state
	},
	buildViewNode: context => {
		const state = context.state
		if ((state?.anchorSeq ?? 0) === 0) return null
		const location = context.start?.location ?? context.matches[0]?.location ?? { kind: 'unresolved' }
		return {
			key: context.key,
			kind: 'dsh-conversation-tree-interrupted-actions',
			id: context.id,
			target: 'chat',
			anchorSeq: state.anchorSeq,
			location,
			visibility: state.ended && !state.closed ? 'visible' : 'hidden',
			data: { turn: state.turn },
		}
	},
}

export function activeMainSessionId(list) {
	if (typeof list?.current === 'string' && list.current !== '') return list.current
	const byId = list?.byId ?? {}
	for (const id of Object.keys(byId)) {
		if ((byId[id]?.retainedBy?.mainView ?? 0) > 0) return id
	}
	return undefined
}

/**
 * Discover connected conversation family session IDs from the browser's live
 * session summary list, combining `parentId` links and shared first-message
 * lineage anchors (for DSH 0.2.2+ unparented native forks).
 */
export function familyHintIds(list, sessionId) {
	const byId = list?.byId ?? {}
	if (byId[sessionId] === undefined) return { rootId: sessionId, ids: [sessionId] }
	const orderedIds = Array.isArray(list?.ids) ? list.ids : Object.keys(byId)
	const orderIndex = new Map(orderedIds.map((id, idx) => [id, idx]))

	const childrenByParent = new Map()
	const membersByAnchor = new Map()
	for (const id of orderedIds) {
		const row = byId[id]
		if (row === undefined || row.origin === 'subagent') continue
		if (typeof row.parentId === 'string' && byId[row.parentId] !== undefined && byId[row.parentId]?.origin !== 'subagent') {
			const group = childrenByParent.get(row.parentId) ?? []
			group.push(id)
			childrenByParent.set(row.parentId, group)
		}
		const anchor = row.projectionValues?.[lineageAnchorProjectionKey]
		if (typeof anchor === 'string' && anchor !== '') {
			const group = membersByAnchor.get(anchor) ?? []
			group.push(id)
			membersByAnchor.set(anchor, group)
		}
	}

	// Collect full connected component via parentId (both directions) and shared lineage anchors.
	const component = new Set()
	const queue = [sessionId]
	while (queue.length > 0) {
		const id = queue.shift()
		if (component.has(id) || byId[id] === undefined || byId[id]?.origin === 'subagent') continue
		component.add(id)
		const row = byId[id]
		if (typeof row.parentId === 'string' && byId[row.parentId] !== undefined && byId[row.parentId]?.origin !== 'subagent') {
			queue.push(row.parentId)
		}
		for (const childId of childrenByParent.get(id) ?? []) queue.push(childId)
		const anchor = row.projectionValues?.[lineageAnchorProjectionKey]
		if (typeof anchor === 'string' && anchor !== '') {
			for (const peerId of membersByAnchor.get(anchor) ?? []) queue.push(peerId)
		}
	}

	// Pick canonical root among parentless component members (prefer non-branch earliest member).
	const roots = [...component].filter(id => {
		const parent = byId[id]?.parentId
		return typeof parent !== 'string' || !component.has(parent)
	})
	roots.sort((left, right) => {
		const leftBranch = byId[left]?.projectionValues?.[branchProjectionKey] === left ? 1 : 0
		const rightBranch = byId[right]?.projectionValues?.[branchProjectionKey] === right ? 1 : 0
		if (leftBranch !== rightBranch) return leftBranch - rightBranch
		const leftOrder = orderIndex.get(left) ?? Number.MAX_SAFE_INTEGER
		const rightOrder = orderIndex.get(right) ?? Number.MAX_SAFE_INTEGER
		return leftOrder - rightOrder || left.localeCompare(right)
	})
	const root = roots[0] ?? sessionId

	const ids = []
	const seen = new Set()
	const visit = id => {
		if (seen.has(id) || !component.has(id)) return
		seen.add(id)
		ids.push(id)
		for (const childId of childrenByParent.get(id) ?? []) visit(childId)
	}
	visit(root)
	for (const id of roots) visit(id)
	for (const id of component) visit(id)
	return { rootId: root, ids }
}

function isPluginOwnedBranch(byId, branchOwnership, id) {
	return byId[id]?.projectionValues?.[branchProjectionKey] === id
		|| branchOwnership.get(id) === true
}

/**
 * Group sessions into logical sidebar conversation families without touching
 * host `archivedSessionIds`.
 *
 * - Only plugin-authored branches (`dsh-conversation-tree` marker matching own id)
 *   whose `detached[id]` is NOT true fold into their ancestor.
 * - Native DSH forks and manually promoted (`detached`) branches remain independent roots.
 * - Works identically for workspace-attached and projectless conversations.
 */
export function projectSidebarFamilies(list, hostArchivedIds = [], branchOwnership = new Map(), detached = {}, rememberedTargets = new Map(), labels = {}) {
	const byId = list?.byId ?? {}
	const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(byId)
	const archived = new Set(hostArchivedIds)
	const current = activeMainSessionId(list)

	const rootFor = id => {
		const seen = new Set()
		let cursor = id
		while (isPluginOwnedBranch(byId, branchOwnership, cursor) && detached?.[cursor] !== true) {
			if (seen.has(cursor)) return null
			seen.add(cursor)
			const parent = byId[cursor]?.parentId
			if (typeof parent !== 'string' || byId[parent] === undefined || byId[parent]?.origin === 'subagent') {
				return cursor
			}
			cursor = parent
		}
		return cursor
	}

	const families = new Map()
	for (const id of ids) {
		if (byId[id] === undefined || byId[id]?.origin === 'subagent') continue
		const root = rootFor(id)
		if (root === null) continue
		const members = families.get(root) ?? []
		members.push(id)
		families.set(root, members)
	}

	const hiddenIds = new Set()
	const projectedById = { ...byId }
	const familyMembersByRep = new Map()
	const openTargetByRep = new Map()

	let rowMutated = false
	for (const [root, members] of families) {
		if (members.length < 2) {
			familyMembersByRep.set(root, members)
			openTargetByRep.set(root, root)
			const customLabel = typeof labels?.[root] === 'string' && labels[root] !== '' ? labels[root] : undefined
			if (customLabel !== undefined && projectedById[root] !== undefined && projectedById[root].title !== customLabel) {
				projectedById[root] = { ...projectedById[root], title: customLabel }
				rowMutated = true
			}
			continue
		}

		const unarchived = members.filter(id => !archived.has(id))
		// Choose the canonical visible entry: prefer `root` when unarchived (preserving
		// workspace placement and pin state); if `root` was archived, fall back to the
		// earliest unarchived member; if all are archived, keep `root` for the archive view.
		const rep = !archived.has(root)
			? root
			: (unarchived[0] ?? root)

		for (const id of members) {
			if (id !== rep) {
				hiddenIds.add(id)
				delete projectedById[id]
			}
		}

		const pool = unarchived.length > 0 ? unarchived : members
		familyMembersByRep.set(rep, pool)

		const activeMember = pool.find(id => id === current)
		const remembered = rememberedTargets.get(rep)
		const preferredTarget = activeMember
			?? (remembered !== undefined && pool.includes(remembered) ? remembered : undefined)
			?? [...pool].sort((left, right) => {
				const byTime = (byId[right]?.updatedAt ?? 0) - (byId[left]?.updatedAt ?? 0)
				return byTime || left.localeCompare(right)
			})[0]
			?? rep
		openTargetByRep.set(rep, preferredTarget)

		const maxUpdatedAt = pool.reduce((best, id) => {
			const time = byId[id]?.updatedAt
			return Number.isFinite(time) ? Math.max(best, time) : best
		}, byId[rep]?.updatedAt ?? 0)
		const anyRunning = pool.some(id => byId[id]?.running === true)
		const maxMainView = pool.reduce(
			(best, id) => Math.max(best, byId[id]?.retainedBy?.mainView ?? 0),
			byId[rep]?.retainedBy?.mainView ?? 0,
		)
		const allBlank = pool.every(id => byId[id]?.blank === true)

		const repRow = byId[rep]
		if (repRow !== undefined) {
			const customRootLabel = typeof labels?.[rep] === 'string' && labels[rep] !== '' ? labels[rep] : undefined
			const inheritedTitle = customRootLabel
				?? (typeof repRow.title === 'string' && repRow.title !== ''
					? repRow.title
					: pool.map(id => byId[id]?.title).find(val => typeof val === 'string' && val !== ''))
			projectedById[rep] = {
				...repRow,
				...(inheritedTitle !== undefined ? { title: inheritedTitle } : {}),
				updatedAt: maxUpdatedAt,
				running: anyRunning,
				blank: allBlank,
				retainedBy: maxMainView !== (repRow.retainedBy?.mainView ?? 0)
					? { ...(repRow.retainedBy ?? {}), mainView: maxMainView }
					: repRow.retainedBy,
			}
			rowMutated = true
		}
	}

	const projectedIds = ids.filter(id => !hiddenIds.has(id))
	const projectedCurrent = current !== undefined && hiddenIds.has(current)
		? [...familyMembersByRep.entries()].find(([, pool]) => pool.includes(current))?.[0] ?? current
		: list?.current

	return {
		list: hiddenIds.size === 0 && !rowMutated && projectedCurrent === list?.current
			? list
			: {
				...list,
				ids: projectedIds,
				byId: projectedById,
				...(list?.current !== undefined ? { current: projectedCurrent } : {}),
			},
		hiddenIds,
		familyMembersByRep,
		openTargetByRep,
	}
}

/** Backwards-compatible pure helper returning the set of hidden sibling IDs + host archived IDs. */
export function logicalConversationArchiveIds(list, hostArchivedIds, branchOwnership = new Map(), detached = {}) {
	const projected = projectSidebarFamilies(list, hostArchivedIds, branchOwnership, detached)
	const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(list?.byId ?? {})
	const hostSet = new Set(hostArchivedIds)
	return [
		...hostArchivedIds,
		...ids.filter(id => projected.hiddenIds.has(id) && !hostSet.has(id)),
	]
}

/** Count persisted sessions, turn cards, and fork points in the Turn Canvas tree. */
export function conversationTreeStats(tree) {
	if (tree === null || tree === undefined) return { sessions: 0, turns: 0, forks: 0 }
	let turns = 0
	let forks = tree.children.length > 1 ? 1 : 0
	const walk = node => {
		turns++
		if (node.children.length > 1 || ((node.terminalSessionIds?.length ?? 0) > 0 && node.children.length > 0)) {
			forks++
		}
		for (const child of node.children) walk(child)
	}
	for (const child of tree.children) walk(child)
	return { sessions: tree.sessionIds.length, turns, forks }
}

/** Resolve which session a Turn Card should open (or preview when archived) on click. */
export function resolveTurnCardTarget(item, currentId, archivedIds) {
	if (!item) return undefined
	const archived = archivedIds instanceof Set ? archivedIds : new Set(archivedIds ?? [])
	if (item.currentTerminal) return currentId
	const terminals = Array.isArray(item.terminalSessionIds) ? item.terminalSessionIds : []
	for (let index = terminals.length - 1; index >= 0; index--) {
		if (terminals[index] !== currentId && !archived.has(terminals[index])) return terminals[index]
	}
	if (item.currentPath) return currentId
	const sessions = Array.isArray(item.sessionIds) ? item.sessionIds : []
	for (let index = sessions.length - 1; index >= 0; index--) {
		if (!archived.has(sessions[index])) return sessions[index]
	}
	for (let index = terminals.length - 1; index >= 0; index--) {
		if (terminals[index] !== currentId) return terminals[index]
	}
	return sessions.at(-1)
}

/**
 * Collapse consecutive unbranched linear runs of >= `minChain` non-terminal,
 * unlabeled, non-forked Turn nodes into single expandable stack cards, then
 * compute deterministic 2D coordinates and smooth cubic Bézier connector edges.
 */
export function buildCanvasLayout(tree, options = {}) {
	if (!tree || !Array.isArray(tree.children) || tree.children.length === 0) {
		return { items: [], edges: [], width: 0, height: 0, currentItemId: null, collapsibleCount: 0 }
	}
	const currentId = options.currentId ?? tree.currentId
	const collapseLongRuns = options.collapseLongRuns !== false
	const expandedIds = typeof options.expandedStackIds?.has === 'function' ? options.expandedStackIds : new Set()
	const archived = options.archivedSessionIds instanceof Set
		? options.archivedSessionIds
		: new Set(options.archivedSessionIds ?? [])
	const minChain = options.minChain ?? 3
	let collapsibleCount = 0

	function isCollapsiblePassThrough(node, isRootChild, siblingCount) {
		if (siblingCount !== 1) return false
		if (node.children.length !== 1) return false
		if (!isRootChild && node.action !== null) return false
		if (node.label !== null && node.label !== undefined && node.label !== '') return false
		if (node.detached === true) return false
		if ((node.terminalSessionIds?.length ?? 0) > 0) return false
		return true
	}

	function compressChildren(nodes, isRootLevel) {
		const out = []
		for (const node of nodes) {
			if (isCollapsiblePassThrough(node, isRootLevel, nodes.length)) {
				const chain = [node]
				let cursor = node.children[0]
				while (cursor !== undefined && isCollapsiblePassThrough(cursor, false, 1)) {
					chain.push(cursor)
					cursor = cursor.children[0]
				}
				if (chain.length >= minChain) {
					collapsibleCount++
					const stackId = `stack-${chain[0].id}-${chain.at(-1).id}`
					if (collapseLongRuns && !expandedIds.has(stackId)) {
						const tailChildren = cursor !== undefined ? compressChildren([cursor], false) : []
						const allSessionIds = [...new Set(chain.flatMap(item => item.sessionIds))]
						out.push({
							kind: 'stack',
							id: stackId,
							startTurn: chain[0].turn,
							endTurn: chain.at(-1).turn,
							count: chain.length,
							firstPrompt: chain[0].userText,
							currentPath: allSessionIds.includes(currentId),
							currentTerminal: false,
							allArchived: allSessionIds.length > 0 && allSessionIds.every(id => archived.has(id)),
							sessionIds: allSessionIds,
							turns: chain,
							children: tailChildren,
						})
						continue
					}
				}
			}
			const sessionIds = Array.isArray(node.sessionIds) ? node.sessionIds : []
			const terminalSessionIds = Array.isArray(node.terminalSessionIds) ? node.terminalSessionIds : []
			out.push({
				kind: 'turn',
				...node,
				currentPath: sessionIds.includes(currentId),
				currentTerminal: terminalSessionIds.includes(currentId),
				allArchived: sessionIds.length > 0 && sessionIds.every(id => archived.has(id)),
				archivedTerminalIds: terminalSessionIds.filter(id => archived.has(id)),
				children: compressChildren(node.children, false),
			})
		}
		return out
	}

	const visualRoots = compressChildren(tree.children, true)
	const items = []
	const edges = []
	let leafCursorX = 0
	let maxRight = 0
	let maxBottom = 0
	let currentItemId = null

	function place(node, topY) {
		const width = CARD_WIDTH
		const height = node.kind === 'stack' ? STACK_HEIGHT : CARD_HEIGHT
		const nextTopY = topY + height + V_GAP
		let centerX

		if (node.children.length === 0) {
			centerX = leafCursorX + width / 2
			leafCursorX += width + H_GAP
		} else {
			const childCenters = node.children.map(child => place(child, nextTopY))
			centerX = (childCenters[0] + childCenters.at(-1)) / 2
		}

		const x = Math.round(CANVAS_PAD + centerX - width / 2)
		const y = Math.round(CANVAS_PAD + topY)
		maxRight = Math.max(maxRight, x + width + CANVAS_PAD)
		maxBottom = Math.max(maxBottom, y + height + CANVAS_PAD)

		if (node.currentTerminal) currentItemId = node.id
		else if (currentItemId === null && node.currentPath) currentItemId = node.id

		const placed = { ...node, x, y, width, height }
		items.push(placed)

		for (const child of node.children) {
			const placedChild = items.find(candidate => candidate.id === child.id)
			if (placedChild !== undefined) {
				const x1 = x + width / 2
				const y1 = y + height
				const x2 = placedChild.x + placedChild.width / 2
				const y2 = placedChild.y
				const midY = (y1 + y2) / 2
				edges.push({
					id: `${node.id}->${placedChild.id}`,
					d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
					active: Boolean(node.currentPath && placedChild.currentPath),
					waiting: Boolean(placedChild.waiting),
					archived: Boolean(placedChild.allArchived),
				})
			}
		}
		return centerX
	}

	for (const root of visualRoots) {
		place(root, 0)
	}
	items.sort((left, right) => (left.y - right.y) || (left.x - right.x))

	return {
		items,
		edges,
		width: Math.max(maxRight, CARD_WIDTH + CANVAS_PAD * 2),
		height: Math.max(maxBottom, CARD_HEIGHT + CANVAS_PAD * 2),
		currentItemId,
		collapsibleCount,
	}
}

function nodeTurn(node) {
	const location = node?.location
	return location?.kind === 'turn' || location?.kind === 'step'
		? location.turn?.turn
		: undefined
}

function joinedText(blocks, kind, field = 'text') {
	return blocks
		.filter(block => block?.[kind.key] === kind.value && typeof block?.[field] === 'string')
		.map(block => block[field].trim())
		.filter(Boolean)
		.join('\n\n')
}

/** Visible user prose for a completed turn, excluding attachments. */
export function turnUserText(snapshot, turn) {
	const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? []
	for (const key of keys) {
		const node = snapshot.chat.nodes.get(key)
		if (node?.kind === 'user' && nodeTurn(node) === turn && Array.isArray(node.data?.content)) {
			return joinedText(node.data.content, { key: 'type', value: 'text' })
		}
	}
	return ''
}

/** Chat anchor key for the user bubble that owns a completed turn. */
export function turnUserNodeKey(snapshot, turn) {
	const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? []
	for (const key of keys) {
		const node = snapshot.chat.nodes.get(key)
		if (node?.kind === 'user' && nodeTurn(node) === turn) return key
	}
	return undefined
}

function assistantMessageNode(snapshot, messageId) {
	const nodes = snapshot?.chat?.nodes?.values?.()
	if (nodes === undefined) return undefined
	for (const node of nodes) {
		if (node?.kind === 'assistant-step' && node.data?.finalNode?.messageId === messageId) {
			return node
		}
	}
	return undefined
}

/** Turn addressed by the finalized assistant message action strip. */
export function assistantMessageTurn(snapshot, messageId) {
	return nodeTurn(assistantMessageNode(snapshot, messageId))
}

/** Chat anchor key for the finalized assistant message action strip. */
export function assistantMessageNodeKey(snapshot, messageId) {
	return assistantMessageNode(snapshot, messageId)?.key
}

/** Locate one exact rendered Chat row by its stable conversation node key. */
export function findMessageEditSeat(root, nodeKey) {
	if (root?.querySelectorAll === undefined || typeof nodeKey !== 'string') return null
	for (const row of root.querySelectorAll('[data-chat-anchor-key]')) {
		if (row.getAttribute?.('data-chat-anchor-key') === nodeKey) return row
	}
	return null
}

/** Locate the native IconActions row below one exact user message bubble. */
export function findUserActionSeat(root, nodeKey) {
	return findMessageEditSeat(root, nodeKey)
		?.querySelector?.('[data-slot="conversation.chat.node"]')?.firstElementChild?.lastElementChild ?? null
}

/** Final visible assistant prose for a completed turn. */
export function turnAssistantText(snapshot, turn) {
	const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? []
	let closing
	for (const key of keys) {
		const node = snapshot.chat.nodes.get(key)
		if (node?.kind !== 'assistant-step' || nodeTurn(node) !== turn
			|| node.data?.finalNode === undefined || !Array.isArray(node.data?.blocks)) continue
		if (closing === undefined || node.data.finalNode.seq > closing.finalNode.seq) closing = node.data
	}
	return closing === undefined
		? ''
		: joinedText(closing.blocks, { key: 'kind', value: 'text' })
}

export function formatShortModel(model) {
	if (typeof model !== 'string' || model.trim() === '') return null
	const raw = model.trim()
	const slash = raw.lastIndexOf('/')
	const base = slash >= 0 ? raw.slice(slash + 1) : raw
	return base.length > 22 ? `${base.slice(0, 20)}…` : base
}
