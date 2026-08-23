import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assistantMessageTurn,
  conversationTreeStats,
  findUserActionSeat,
  turnAssistantText,
  turnUserNodeKey,
  turnUserText,
} from '../src/tree.js'

test('counts message forks without treating every continued message as another branch level', () => {
  const tree = {
    currentId: 'edited',
    sessionIds: ['root', 'edited'],
    children: [
      { children: [{ children: [{ children: [{ children: [] }] }] }] },
      { children: [{ children: [] }] },
    ],
  }

  assert.deepEqual(conversationTreeStats(tree), {
    sessions: 2,
    messages: 6,
    forks: 1,
  })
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
