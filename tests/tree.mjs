import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assistantMessageTurn,
  buildConversationTree,
  conversationTreeStats,
  findUserActionSeat,
  turnAssistantText,
  turnUserNodeKey,
  turnUserText,
} from '../src/tree.js'

function list(current = 'grandchild') {
  const rows = [
    { id: 'root', displayTitle: 'Root', running: false, blank: false, updatedAt: 1 },
    { id: 'branch-a', parentId: 'root', displayTitle: 'Branch A', running: false, blank: false, updatedAt: 2 },
    { id: 'branch-b', parentId: 'root', displayTitle: 'Branch B', running: true, blank: false, updatedAt: 3 },
    { id: 'grandchild', parentId: 'branch-a', displayTitle: 'Grandchild', running: false, blank: false, updatedAt: 4 },
    { id: 'unrelated', displayTitle: 'Other root', running: false, blank: false, updatedAt: 5 },
    { id: 'subagent', parentId: 'root', origin: 'subagent', displayTitle: 'Worker', running: false, blank: false, updatedAt: 6 },
  ]
  return {
    ids: rows.map(row => row.id),
    byId: Object.fromEntries(rows.map(row => [row.id, row])),
    current,
  }
}

test('builds the whole ordinary branch tree around the current descendant', () => {
  const tree = buildConversationTree(list(), 'grandchild')

  assert.equal(tree.id, 'root')
  assert.equal(tree.isCurrent, false)
  assert.deepEqual(tree.children.map(child => child.id), ['branch-a', 'branch-b'])
  assert.equal(tree.children[0].children[0].id, 'grandchild')
  assert.equal(tree.children[0].children[0].isCurrent, true)
  assert.equal(tree.children.some(child => child.id === 'subagent'), false)
  assert.deepEqual(conversationTreeStats(tree), { nodes: 4, branches: 3, depth: 3 })
})

test('returns null for an unlisted or subagent current session', () => {
  assert.equal(buildConversationTree(list(), 'missing'), null)
  assert.equal(buildConversationTree(list('subagent'), 'subagent'), null)
})

test('cycle damage is bounded instead of recursing forever', () => {
  const state = list('branch-a')
  state.byId.root.parentId = 'grandchild'
  const tree = buildConversationTree(state, 'branch-a')
  assert.ok(tree)
  assert.ok(conversationTreeStats(tree).nodes <= 4)
})

function chatSnapshot() {
  const nodes = new Map([
    ['u1', {
      kind: 'user',
      location: { kind: 'turn', turn: { turn: 7 } },
      data: { content: [
        { type: 'text', text: 'First line' },
        { type: 'image', attachment: { id: 'image' } },
        { type: 'text', text: 'Second line' },
      ] },
    }],
    ['a1', {
      kind: 'assistant-step',
      location: { kind: 'step', turn: { turn: 7 } },
      data: { status: 'settled', blocks: [
        { kind: 'reasoning', text: 'private reasoning' },
        { kind: 'text', text: 'Answer one' },
      ], finalNode: { seq: 8 } },
    }],
    ['a2', {
      kind: 'assistant-step',
      location: { kind: 'step', turn: { turn: 7 } },
      data: {
        status: 'settled', blocks: [{ kind: 'text', text: 'Final answer' }],
        finalNode: { seq: 12, messageId: 'answer-final' },
      },
    }],
  ])
  return {
    chat: {
      locations: { getTurn: turn => turn === 7 ? ['u1', 'a1', 'a2'] : [] },
      nodes: { get: key => nodes.get(key), values: () => nodes.values() },
    },
  }
}

test('extracts editable visible text from one completed turn', () => {
  const snapshot = chatSnapshot()
  assert.equal(turnUserText(snapshot, 7), 'First line\n\nSecond line')
  assert.equal(turnAssistantText(snapshot, 7), 'Final answer')
  assert.equal(turnUserNodeKey(snapshot, 7), 'u1')
  assert.equal(assistantMessageTurn(snapshot, 'answer-final'), 7)
  assert.equal(turnUserText(snapshot, 8), '')
  assert.equal(turnAssistantText(snapshot, 8), '')
})

test('finds the native action row belonging to the exact user message seat', () => {
  const expected = { kind: 'native-actions' }
  const rows = [
    { getAttribute: () => 'other', querySelector: () => ({ lastElementChild: { kind: 'wrong' } }) },
    { getAttribute: () => 'u1', querySelector: () => ({ lastElementChild: expected }) },
  ]
  const root = { querySelectorAll: selector => {
    assert.equal(selector, '[data-chat-anchor-key]')
    return rows
  } }
  assert.equal(findUserActionSeat(root, 'u1'), expected)
  assert.equal(findUserActionSeat(root, 'missing'), null)
})
