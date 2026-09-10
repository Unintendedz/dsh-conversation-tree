import assert from 'node:assert/strict'
import test from 'node:test'

import { BranchInputError, planBranch } from '../lib/branch-core.js'

const user = (id, content) => ({
  id,
  role: 'user',
  content,
  source: { kind: 'user' },
})

const assistant = (id, text, model = 'deepseek-v4-flash') => ({
  id,
  role: 'assistant',
  content: [{ type: 'text', text }],
  source: {
    kind: 'model',
    provider: 'deepseek-official',
    model,
    replayState: { opaque: true },
  },
})

function event(type, seq, data, extra = {}) {
  return { type, seq, time: 1_780_000_000_000 + seq, data, ...extra }
}

function conversation() {
  return [
    event('turn/start', 0, { turn: 1 }),
    event('step/start', 1, { turn: 1, step: 1 }),
    event('user/message', 2, user('u1', [{ type: 'text', text: 'First question' }]), { surfaceOp: 'append' }),
    event('request/header', 3, {
      header: {
        config: {
          provider: 'deepseek-official',
          model: 'deepseek-v4-flash',
          reasoningEffort: 'high',
          temperature: 0.2,
        },
      },
    }),
    event('assistant/message', 4, {
      turn: 1,
      step: 1,
      message: assistant('a1', 'First answer'),
    }, { surfaceOp: 'append', sourceEventSeqs: [] }),
    event('step/end', 5, { turn: 1, step: 1 }),
    event('turn/end', 6, { turn: 1, reason: { kind: 'completed' } }),
    event('session/title', 7, { title: 'A useful chat' }),
    event('turn/start', 8, { turn: 2 }),
    event('step/start', 9, { turn: 2, step: 1 }),
    event('user/message', 10, user('u2', [
      { type: 'text', text: 'Second question' },
      { type: 'image', attachment: { id: 'image-1' } },
      { type: 'text', text: 'with context' },
    ]), { surfaceOp: 'append' }),
    event('request/header', 11, {
      header: {
        config: {
          provider: 'deepseek-official',
          model: 'deepseek-v4',
          reasoningEffort: 'medium',
          temperature: 0.4,
        },
      },
    }),
    event('assistant/message', 12, {
      turn: 2,
      step: 1,
      message: assistant('a2', 'Second answer', 'deepseek-v4'),
      usage: { inputTokens: 10, outputTokens: 5 },
    }, { surfaceOp: 'append', sourceEventSeqs: [11] }),
    event('step/end', 13, { turn: 2, step: 1 }),
    event('turn/end', 14, { turn: 2, reason: { kind: 'completed' } }),
  ]
}

test('editing a V3 reply clears the embedded model stream from the child', () => {
  const events = conversation()
  const stream = [{ type: 'chunk', time: 10, chunk: { type: 'text-delta', text: 'Second answer' } }]
  events[12].data.stream = stream
  const plan = planBranch(events, { action: 'edit-assistant', turn: 2, text: 'Edited answer' })
  assert.deepEqual(plan.seed[12].data.stream, [])
  assert.deepEqual(events[12].data.stream, stream)
})

test('regenerate forks before the selected turn and replays the exact user content', () => {
  const events = conversation()
  const plan = planBranch(events, { action: 'regenerate', turn: 2 })

  assert.equal(plan.mode, 'generate')
  assert.deepEqual(plan.seed, events.slice(0, 8))
  assert.notStrictEqual(plan.seed, events)
  assert.deepEqual(plan.prompt.content, events[10].data.content)
  assert.notStrictEqual(plan.prompt.content, events[10].data.content)
  assert.deepEqual(plan.config, events[11].data.header.config)
})

test('editing a user message preserves non-text attachments and generates from the edit', () => {
  const events = conversation()
  const plan = planBranch(events, {
    action: 'edit-user',
    turn: 2,
    text: 'Edited second question',
  })

  assert.equal(plan.mode, 'generate')
  assert.deepEqual(plan.seed, events.slice(0, 8))
  assert.deepEqual(plan.prompt.content, [
    { type: 'text', text: 'Edited second question' },
    { type: 'image', attachment: { id: 'image-1' } },
  ])
  assert.equal(events[10].data.content[0].text, 'Second question')
})

test('editing a prompt accepts a manually stopped step without a turn end', () => {
  const events = conversation().slice(0, 12)
  events.push(
    event('assistant/chunk', 12, {
      turn: 2, step: 1, chunk: { type: 'reasoning-delta', text: 'partial reasoning' },
    }),
    event('step/end', 13, { turn: 2, step: 1 }),
  )

  const plan = planBranch(events, {
    action: 'edit-user',
    turn: 2,
    text: 'Edited after stop',
  })

  assert.equal(plan.mode, 'generate')
  assert.deepEqual(plan.seed, events.slice(0, 8))
  assert.deepEqual(plan.prompt.content, [
    { type: 'text', text: 'Edited after stop' },
    { type: 'image', attachment: { id: 'image-1' } },
  ])
  assert.deepEqual(plan.config, events[11].data.header.config)
})

test('regenerating the first turn creates a valid empty seed', () => {
  const plan = planBranch(conversation(), { action: 'regenerate', turn: 1 })
  assert.deepEqual(plan.seed, [])
  assert.equal(plan.prompt.content[0].text, 'First question')
})

test('editing an assistant reply changes only the child seed and strips stale replay accounting', () => {
  const events = conversation()
  const plan = planBranch(events, {
    action: 'edit-assistant',
    turn: 2,
    text: 'Human-corrected answer',
    newMessageId: () => 'edited-a2',
  })

  assert.equal(plan.mode, 'seed-only')
  assert.equal(plan.seed.length, 15)
  const edited = plan.seed[12]
  assert.equal(edited.type, 'assistant/message')
  assert.equal(edited.data.message.id, 'edited-a2')
  assert.deepEqual(edited.data.message.content, [{ type: 'text', text: 'Human-corrected answer' }])
  assert.deepEqual(edited.data.message.source, {
    kind: 'model',
    provider: 'deepseek-official',
    model: 'deepseek-v4',
  })
  assert.equal('usage' in edited.data, false)
  assert.equal('interrupted' in edited.data, false)
  assert.equal(events[12].data.message.content[0].text, 'Second answer')
  assert.equal(events[12].data.message.id, 'a2')
})

test('edit actions reject blank text and incomplete target turns', () => {
  assert.throws(
    () => planBranch(conversation(), { action: 'edit-user', turn: 2, text: '   ' }),
    error => error instanceof BranchInputError && error.code === 'invalid-text',
  )
  assert.throws(
    () => planBranch(conversation().slice(0, 13), { action: 'regenerate', turn: 2 }),
    error => error instanceof BranchInputError && error.code === 'turn-incomplete',
  )
  assert.throws(
    () => planBranch(conversation().slice(0, 14), {
      action: 'edit-assistant', turn: 2, text: 'Cannot edit an unclosed reply',
    }),
    error => error instanceof BranchInputError && error.code === 'turn-incomplete',
  )
  assert.throws(
    () => planBranch(conversation(), { action: 'edit-assistant', turn: 99, text: 'x' }),
    error => error instanceof BranchInputError && error.code === 'turn-not-found',
  )
})

for (const action of ['regenerate', 'edit-user']) {
  test(`${action} retains ordered human steers and attachments, excluding runtime context`, () => {
    const events = conversation()
    events.splice(10, 0, event('user/message', 10, {
      id: 'runtime', role: 'user', source: { kind: 'plugin', plugin: '@deepseek-ai/dsh-system-prompt' },
      content: [{ type: 'text', text: 'Hidden runtime context' }],
    }, { surfaceOp: 'append' }))
    events.splice(-1, 0,
      event('step/start', 15, { turn: 2, step: 2 }),
      event('user/message', 16, user('steer', [
        { type: 'text', text: 'Make the balloon blue; under 30 words.' },
        { type: 'image', attachment: { id: 'steer-image' } },
      ]), { surfaceOp: 'append' }),
      event('step/end', 17, { turn: 2, step: 2 }),
    )
    const before = structuredClone(events)
    const plan = planBranch(events, { action, turn: 2, text: 'Edited first instruction' })
    assert.deepEqual(plan.prompts.flatMap(prompt => prompt.content), [
      ...(action === 'regenerate' ? [
        { type: 'text', text: 'Second question' },
        { type: 'image', attachment: { id: 'image-1' } },
        { type: 'text', text: 'with context' },
      ] : [
        { type: 'text', text: 'Edited first instruction' },
        { type: 'image', attachment: { id: 'image-1' } },
      ]),
      { type: 'text', text: 'Make the balloon blue; under 30 words.' },
      { type: 'image', attachment: { id: 'steer-image' } },
    ])
    assert.deepEqual(events, before)
  })
}
