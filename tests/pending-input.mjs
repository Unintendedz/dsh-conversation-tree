import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../lib/index.js'

function harness({ cold = false, subagent = false } = {}) {
  const message = (id, text, source = { kind: 'user', rpcId: `rpc-${id}` }) => ({
    id, role: 'user', source, content: [{ type: 'text', text }],
  })
  const inbox = {
    nextStep: [message('first', 'Keep first'), message('edit', 'Original'), message('context', 'Hidden', { kind: 'runtime' })],
    nextTurn: [message('queued', 'Next turn')],
    replace(id, replacement) {
      for (const list of [this.nextStep, this.nextTurn]) {
        const index = list.findIndex(item => item.id === id)
        if (index !== -1) { list.splice(index, 1, replacement); return true }
      }
      return false
    },
  }
  const removals = []
  const agent = { inbox, session: { snapshotEvents: () => subagent ? [{ type: 'subagent/descriptor' }] : [] } }
  let handler
  apply({
    effect: start => start(),
    inject: (_services, start) => start({ sessionProjections: { register() {} } }),
    connection: { register(_ctx, _channel, callback) { handler = callback; return () => {} } },
    agents: { get: id => !cold && id === 'source' ? agent : undefined },
    sessionController: { updateQueue(request) { removals.push(request); return { accepted: true } } },
  })
  return { inbox, removals, call: payload => handler('pending-input', { sessionId: 'source', itemId: 'edit', ...payload }) }
}

test('editing pending input preserves its identity, position, source, attachments, and other messages', async () => {
  const { inbox, call } = harness()
  const attachment = { type: 'image', attachment: { attachmentId: 'synthetic-image', mimeType: 'image/png', bytes: 9 } }
  inbox.nextStep[1].content.push(attachment, { type: 'text', text: 'More text' })
  const before = structuredClone(inbox.nextStep)
  assert.deepEqual(await call({ action: 'edit', text: 'Edited\n中文', expectedText: 'Original\nMore text' }), {
    ok: true, value: { accepted: true },
  })
  assert.deepEqual(inbox.nextStep.map(item => item.id), ['first', 'edit', 'context'])
  assert.deepEqual(inbox.nextStep[1], {
    ...before[1], content: [{ type: 'text', text: 'Edited\n中文' }, attachment],
  })
  assert.deepEqual(inbox.nextStep[0], before[0])
  assert.deepEqual(inbox.nextStep[2], before[2])
  assert.equal(inbox.nextTurn[0].content[0].text, 'Next turn')
})

test('withdrawal uses the native single-item removal so attachment cleanup stays with the host', async () => {
  const { call, removals } = harness()
  assert.deepEqual(await call({ action: 'remove' }), { ok: true, value: { accepted: true } })
  assert.deepEqual(removals, [{ sessionId: 'source', itemId: 'edit', action: { kind: 'remove' } }])
})

test('pending edits reject stale text and never overwrite another client edit', async () => {
  const { call, inbox } = harness()
  const before = structuredClone(inbox.nextStep)
  const result = await call({ action: 'edit', text: 'Overwrite', expectedText: 'Outdated' })
  assert.equal(result.error.code, 'queue-conflict')
  assert.deepEqual(inbox.nextStep, before)
})

test('already claimed, cold, context, and subagent inputs cannot be edited or withdrawn', async () => {
  for (const options of [{}, { cold: true }, { subagent: true }]) {
    const { call, inbox, removals } = harness(options)
    for (const itemId of ['missing', 'context', ...(options.cold || options.subagent ? ['edit'] : [])]) {
      for (const action of ['edit', 'remove']) {
        const before = structuredClone(inbox.nextStep)
        const result = await call({ itemId, action, text: 'Changed', expectedText: 'Original' })
        assert.equal(result.ok, false)
        assert.ok(['queue-item-not-found', 'queue-not-editable'].includes(result.error.code))
        assert.deepEqual(inbox.nextStep, before)
        assert.deepEqual(removals, [])
      }
    }
  }
})

test('blank or malformed pending edits fail before touching the queue', async () => {
  const { call, inbox } = harness()
  for (const payload of [
    { action: 'edit', text: '  ', expectedText: 'Original' },
    { action: 'edit', text: 'Changed' },
    { action: 'stop' }, { sessionId: '' }, { itemId: '' },
  ]) {
    const result = await call(payload)
    assert.equal(result.error.code, 'bad-request')
    assert.equal(inbox.nextStep[1].content[0].text, 'Original')
  }
})
