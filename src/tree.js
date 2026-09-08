/** Pure client-side derivations shared by the message tree and its tests. */

const branchProjectionKey = 'dsh-conversation-tree'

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
    // DSH nodes may become hidden after publication, but cannot be withdrawn.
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

/**
 * Project only plugin-authored branches as one logical conversation. A native
 * fork may inherit an ancestor's marker, but only a marker matching its own id
 * opts a session into folding. The returned ids are a client-only visibility
 * mask; no session is archived on the host.
 */
export function logicalConversationArchiveIds(list, hostArchivedIds, branchOwnership = new Map()) {
  const byId = list?.byId ?? {}
  const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(byId)
  const hostArchived = new Set(hostArchivedIds)
  const families = new Map()
  const pluginBranch = id => byId[id]?.projectionValues?.[branchProjectionKey] === id
    || branchOwnership.get(id) === true

  const rootFor = id => {
    const seen = new Set()
    let current = id
    while (pluginBranch(current)) {
      if (seen.has(current)) return null
      seen.add(current)
      const parent = byId[current]?.parentId
      if (typeof parent !== 'string' || byId[parent] === undefined
        || byId[parent]?.origin === 'subagent') return current
      current = parent
    }
    return current
  }

  for (const id of ids) {
    if (byId[id]?.origin === 'subagent') continue
    const root = rootFor(id)
    if (root === null) continue
    const family = families.get(root) ?? []
    family.push(id)
    families.set(root, family)
  }

  const hidden = new Set(hostArchived)
  for (const family of families.values()) {
    if (family.length < 2) continue
    if (family.some(id => hostArchived.has(id))) {
      for (const id of family) hidden.add(id)
      continue
    }
    const visible = family.includes(list.current)
      ? list.current
      : [...family].sort((left, right) => {
          const byTime = (byId[right]?.updatedAt ?? 0) - (byId[left]?.updatedAt ?? 0)
          return byTime || left.localeCompare(right)
        })[0]
    for (const id of family) if (id !== visible) hidden.add(id)
  }

  return [
    ...hostArchivedIds,
    ...ids.filter(id => hidden.has(id) && !hostArchived.has(id)),
  ]
}

/** Count persisted sessions, visible messages, and actual fork points. */
export function conversationTreeStats(tree) {
  if (tree === null) return { sessions: 0, messages: 0, forks: 0 }
  let messages = 0
  let forks = tree.children.length > 1 ? 1 : 0
  const walk = node => {
    messages++
    if (node.children.length > 1) forks++
    for (const child of node.children) walk(child)
  }
  for (const child of tree.children) walk(child)
  return { sessions: tree.sessionIds.length, messages, forks }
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
