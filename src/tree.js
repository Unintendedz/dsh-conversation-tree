/** Pure client-side derivations shared by the message tree and its tests. */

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
