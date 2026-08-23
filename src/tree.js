/** Pure client-side derivations shared by the tree view and its tests. */

function ordinary(summary) {
  return summary !== undefined && summary.origin !== 'subagent'
}

function orderedChildren(rows, parentId) {
  return rows
    .filter(row => ordinary(row) && row.parentId === parentId)
    .sort((left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id))
}

/** Build the connected ordinary-session tree containing `currentId`. */
export function buildConversationTree(list, currentId) {
  const current = list?.byId?.[currentId]
  if (!ordinary(current)) return null

  let root = current
  const ancestry = new Set([root.id])
  while (root.parentId !== undefined) {
    const parent = list.byId[root.parentId]
    if (!ordinary(parent) || ancestry.has(parent.id)) break
    ancestry.add(parent.id)
    root = parent
  }

  const rows = Object.values(list.byId)
  const visit = (summary, path) => {
    const nextPath = new Set(path)
    nextPath.add(summary.id)
    return {
      ...summary,
      isCurrent: summary.id === currentId,
      children: orderedChildren(rows, summary.id)
        .filter(child => !nextPath.has(child.id))
        .map(child => visit(child, nextPath)),
    }
  }
  return visit(root, new Set())
}

/** Count nodes, non-root branches, and maximum visible depth. */
export function conversationTreeStats(tree) {
  if (tree === null) return { nodes: 0, branches: 0, depth: 0 }
  let nodes = 0
  let depth = 0
  const walk = (node, level) => {
    nodes++
    depth = Math.max(depth, level)
    for (const child of node.children) walk(child, level + 1)
  }
  walk(tree, 1)
  return { nodes, branches: Math.max(0, nodes - 1), depth }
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

/** Turn addressed by the finalized assistant message action strip. */
export function assistantMessageTurn(snapshot, messageId) {
  const nodes = snapshot?.chat?.nodes?.values?.()
  if (nodes === undefined) return undefined
  for (const node of nodes) {
    if (node?.kind === 'assistant-step' && node.data?.finalNode?.messageId === messageId) {
      return nodeTurn(node)
    }
  }
  return undefined
}

/** Locate the native IconActions row below one exact user message bubble. */
export function findUserActionSeat(root, nodeKey) {
  if (root?.querySelectorAll === undefined || typeof nodeKey !== 'string') return null
  for (const row of root.querySelectorAll('[data-chat-anchor-key]')) {
    if (row.getAttribute?.('data-chat-anchor-key') !== nodeKey) continue
    return row.querySelector?.('[data-time-hover-root]')?.lastElementChild ?? null
  }
  return null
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
