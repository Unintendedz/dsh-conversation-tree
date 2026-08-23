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
  assert.deepEqual(buildBranchNavigation(all, 'root'), {
    user: { 1: { ids: ['root', 'edit-user'], index: 0 } },
    assistant: { 1: { ids: ['root', 'regenerate', 'edit-assistant'], index: 0 } },
  })
  assert.deepEqual(buildBranchNavigation(all, 'regenerate').assistant[1], {
    ids: ['root', 'regenerate', 'edit-assistant'], index: 1,
  })
})
