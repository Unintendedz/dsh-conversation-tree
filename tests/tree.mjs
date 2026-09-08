import assert from 'node:assert/strict'
import test from 'node:test'

import * as tree from '../src/tree.js'
import {
  assistantMessageTurn,
  conversationTreeStats,
  findUserActionSeat,
  logicalConversationArchiveIds,
  turnAssistantText,
  turnUserNodeKey,
  turnUserText,
} from '../src/tree.js'

test('collapses plugin branches while native forks remain independent conversations', () => {
  const list = {
    ids: ['other', 'root', 'older-edit', 'current-edit', 'native-fork', 'subagent'],
    current: 'current-edit',
    byId: {
      other: { id: 'other', updatedAt: 50 },
      root: { id: 'root', updatedAt: 10 },
      'older-edit': {
        id: 'older-edit', parentId: 'root', updatedAt: 20,
        projectionValues: { 'dsh-conversation-tree': 'older-edit' },
      },
      'current-edit': {
        id: 'current-edit', parentId: 'root', updatedAt: 30,
        projectionValues: { 'dsh-conversation-tree': 'current-edit' },
      },
      'native-fork': {
        id: 'native-fork', parentId: 'current-edit', updatedAt: 35,
        projectionValues: { 'dsh-conversation-tree': 'current-edit' },
      },
      subagent: { id: 'subagent', parentId: 'root', origin: 'subagent', updatedAt: 40 },
    },
  }

  assert.deepEqual(logicalConversationArchiveIds(list, ['host-archived']), [
    'host-archived', 'root', 'older-edit',
  ])

  list.current = 'root'
  assert.deepEqual(logicalConversationArchiveIds(list, []), ['older-edit', 'current-edit'])

  list.current = 'other'
  assert.deepEqual(logicalConversationArchiveIds(list, []), ['root', 'older-edit'])
})

test('archiving one plugin branch hides only its logical conversation', () => {
  const list = {
    ids: ['root', 'branch', 'native-fork'],
    current: undefined,
    byId: {
      root: { id: 'root', updatedAt: 10 },
      branch: {
        id: 'branch', parentId: 'root', updatedAt: 20,
        projectionValues: { 'dsh-conversation-tree': 'branch' },
      },
      'native-fork': {
        id: 'native-fork', parentId: 'branch', updatedAt: 30,
        projectionValues: { 'dsh-conversation-tree': 'branch' },
      },
    },
  }

  assert.deepEqual(logicalConversationArchiveIds(list, ['branch']), ['branch', 'root'])
})

test('keeps interrupted prompt actions stable through the eventual turn end', () => {
  const definition = tree.interruptedTurnActionsDefinition
  assert.equal(typeof definition, 'object')

  const turnStart = { type: 'turn/start', seq: 1, time: 1, data: { turn: 3 } }
  const stepStart = { type: 'step/start', seq: 2, time: 2, data: { turn: 3, step: 1 } }
  const stepEnd = { type: 'step/end', seq: 7, time: 7, data: { turn: 3, step: 1 } }
  const turnEnd = { type: 'turn/end', seq: 8, time: 8, data: { turn: 3, reason: { kind: 'aborted' } } }
  let state = definition.start({}, { event: turnStart })
  state = definition.update({ state }, { event: stepStart })
  state = definition.update({ state }, { event: stepEnd })

  const context = {
    key: 'interrupt:3', id: '3', state,
    start: { location: { kind: 'turn', turn: { turn: 3 } } },
    matches: [],
  }
  assert.deepEqual(definition.buildViewNode(context), {
    key: 'interrupt:3',
    kind: 'dsh-conversation-tree-interrupted-actions',
    id: '3',
    target: 'chat',
    anchorSeq: 7,
    location: { kind: 'turn', turn: { turn: 3 } },
    visibility: 'visible',
    data: { turn: 3 },
  })

  state = definition.update({ state }, { event: turnEnd })
  assert.deepEqual(definition.buildViewNode({ ...context, state }), {
    key: 'interrupt:3',
    kind: 'dsh-conversation-tree-interrupted-actions',
    id: '3',
    target: 'chat',
    anchorSeq: 7,
    location: { kind: 'turn', turn: { turn: 3 } },
    visibility: 'hidden',
    data: { turn: 3 },
  })
})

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
    { getAttribute: () => 'other', querySelector: () => ({ firstElementChild: { lastElementChild: { kind: 'wrong' } } }) },
    { getAttribute: () => 'u1', querySelector: selector => {
      assert.equal(selector, '[data-slot="conversation.chat.node"]')
      return { firstElementChild: { lastElementChild: expected } }
    } },
  ]
  const root = { querySelectorAll: selector => {
    assert.equal(selector, '[data-chat-anchor-key]')
    return rows
  } }
  assert.equal(findUserActionSeat(root, 'u1'), expected)
  assert.equal(findUserActionSeat(root, 'missing'), null)
})
