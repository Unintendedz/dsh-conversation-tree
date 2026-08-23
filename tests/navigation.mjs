import assert from 'node:assert/strict'
import test from 'node:test'

import { buildBranchNavigation, inferBranchDescriptor } from '../lib/navigation.js'

function firstTurn(answer = 'Original answer') {
  return [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'step/start', seq: 1, time: 2, data: { turn: 1, step: 1 } },
    {
      type: 'user/message', seq: 2, time: 3, surfaceOp: 'append',
      data: { role: 'user', content: [{ type: 'text', text: 'Original question' }] },
    },
    {
      type: 'assistant/message', seq: 3, time: 4, surfaceOp: 'append', sourceEventSeqs: [],
      data: { turn: 1, step: 1, message: {
        id: 'a1', role: 'assistant', source: { kind: 'model' },
        content: [{ type: 'text', text: answer }],
      } },
    },
    { type: 'step/end', seq: 4, time: 5, data: { turn: 1, step: 1 } },
    { type: 'turn/end', seq: 5, time: 6, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
}

function completedTurn(turn, userText, assistantText, seq) {
  return [
    { type: 'turn/start', seq, time: seq + 1, data: { turn } },
    { type: 'step/start', seq: seq + 1, time: seq + 2, data: { turn, step: 1 } },
    {
      type: 'user/message', seq: seq + 2, time: seq + 3, surfaceOp: 'append',
      data: { role: 'user', content: [{ type: 'text', text: userText }] },
    },
    {
      type: 'assistant/message', seq: seq + 3, time: seq + 4, surfaceOp: 'append', sourceEventSeqs: [],
      data: { turn, step: 1, message: {
        id: `a${String(turn)}`, role: 'assistant', source: { kind: 'model' },
        content: [{ type: 'text', text: assistantText }],
      } },
    },
    { type: 'step/end', seq: seq + 4, time: seq + 5, data: { turn, step: 1 } },
    { type: 'turn/end', seq: seq + 5, time: seq + 6, data: { turn, reason: { kind: 'completed' } } },
  ]
}

function generated(id, text, createdAt) {
  return {
    header: { id, parentSession: 'root', seedLength: 0, createdAt },
    events: [
      { type: 'session/end-seed', seq: 0, time: 7, data: {} },
      { type: 'turn/start', seq: 1, time: 8, data: { turn: 1 } },
      { type: 'step/start', seq: 2, time: 9, data: { turn: 1, step: 1 } },
      {
        type: 'user/message', seq: 3, time: 10, surfaceOp: 'append',
        data: { role: 'user', content: [{ type: 'text', text }] },
      },
    ],
  }
}

function sources() {
  const root = { header: { id: 'root', createdAt: 1 }, events: firstTurn() }
  const regenerate = generated('regenerate', 'Original question', 2)
  const editUser = generated('edit-user', 'Edited question', 3)
  const editAssistant = {
    header: { id: 'edit-assistant', parentSession: 'root', seedLength: 6, createdAt: 4 },
    events: [
      ...firstTurn('Corrected answer'),
      { type: 'session/end-seed', seq: 6, time: 7, data: {} },
    ],
  }
  return new Map([root, regenerate, editUser, editAssistant].map(source => [source.header.id, source]))
}

test('infers which message a durable child branch replaced', () => {
  const all = sources()
  assert.deepEqual(inferBranchDescriptor(all.get('root'), all.get('regenerate')), {
    parentId: 'root', turn: 1, role: 'assistant', action: 'regenerate',
  })
  assert.deepEqual(inferBranchDescriptor(all.get('root'), all.get('edit-user')), {
    parentId: 'root', turn: 1, role: 'user', action: 'edit-user',
  })
  assert.deepEqual(inferBranchDescriptor(all.get('root'), all.get('edit-assistant')), {
    parentId: 'root', turn: 1, role: 'assistant', action: 'edit-assistant',
  })
})

test('builds ChatGPT-style per-message counters and positions the current branch', () => {
  const all = sources()
  const root = buildBranchNavigation(all, 'root')
  assert.deepEqual({ user: root.user, assistant: root.assistant }, {
    user: { 1: { ids: ['root', 'edit-user'], index: 0 } },
    assistant: { 1: { ids: ['root', 'regenerate', 'edit-assistant'], index: 0 } },
  })
  assert.deepEqual(buildBranchNavigation(all, 'regenerate').assistant[1], {
    ids: ['root', 'regenerate', 'edit-assistant'], index: 1,
  })
})

test('places an earlier prompt edit beside the original prompt instead of below the whole source session', () => {
  const root = {
    header: { id: 'root', createdAt: 1 },
    events: [
      ...completedTurn(1, 'Original first prompt', 'Original first reply', 0),
      ...completedTurn(2, 'Second prompt', 'Second reply', 6),
    ],
  }
  const edited = {
    header: { id: 'edited', parentSession: 'root', seedLength: 0, createdAt: 2 },
    events: [
      { type: 'session/end-seed', seq: 0, time: 1, data: {} },
      ...completedTurn(1, 'Edited first prompt', 'Edited first reply', 1),
    ],
  }
  const all = new Map([['root', root], ['edited', edited]])
  const tree = buildBranchNavigation(all, 'edited').tree
  const visible = node => ({
    role: node.role,
    text: node.text,
    action: node.action ?? null,
    current: node.sessionIds.includes('edited'),
    terminals: node.terminalSessionIds,
    children: node.children.map(visible),
  })

  assert.deepEqual(tree === undefined ? undefined : {
    currentId: tree.currentId,
    sessionIds: tree.sessionIds,
    children: tree.children.map(visible),
  }, {
    currentId: 'edited',
    sessionIds: ['root', 'edited'],
    children: [
      {
        role: 'user', text: 'Original first prompt', action: null, current: false, terminals: [],
        children: [{
          role: 'assistant', text: 'Original first reply', action: null, current: false, terminals: [],
          children: [{
            role: 'user', text: 'Second prompt', action: null, current: false, terminals: [],
            children: [{
              role: 'assistant', text: 'Second reply', action: null, current: false, terminals: ['root'], children: [],
            }],
          }],
        }],
      },
      {
        role: 'user', text: 'Edited first prompt', action: 'edit-user', current: true, terminals: [],
        children: [{
          role: 'assistant', text: 'Edited first reply', action: null, current: true, terminals: ['edited'], children: [],
        }],
      },
    ],
  })
})
