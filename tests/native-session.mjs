import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBranch, branchNavigation } from '../lib/index.js'

const native = { skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for native DSH integration' }

async function harness() {
  const root = process.env.DSH_NATIVE_ROOT
  const { Context } = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/cordis/lib/index.js`))
  const { SessionStore } = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/dsh-session/lib/index.js`))
  const { default: Persistence } = await import(pathToFileURL(`${root}/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js`))
  const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-tree-native-'))
  const owner = new Context()
  new SessionStore(owner)
  new Persistence(owner, { root: storageRoot, compression: 'none' })
  const source = owner.sessions.create('source')
  source.append('turn/start', { turn: 1 })
  source.append('step/start', { turn: 1, step: 1 })
  source.append('user/message', { id: 'question', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Synthetic question' }] }, { surfaceOp: 'append' })
  source.append('request/header', { reason: 'initial', header: { config: { provider: 'synthetic', model: 'old' } } })
  source.append('assistant/message', { turn: 1, step: 1, stream: [], message: {
    id: 'answer', role: 'assistant', source: { kind: 'model', provider: 'synthetic', model: 'old' },
    content: [{ type: 'text', text: 'Synthetic original answer' }],
  } }, { surfaceOp: 'append' })
  source.append('step/end', { turn: 1, step: 1 })
  source.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const sourceHandle = await owner.sessionPersistence.create(source.header)
  await sourceHandle.append(source.snapshotEvents()); await sourceHandle.close()
  const sessions = new Map([[source.id, source]])
  const defaults = []
  const selected = []
  const deliveries = []
  const defaultModel = { async saveSelection(value) { defaults.push(value) } }
  const ctx = {
    sessions: owner.sessions,
    agents: {
      get: () => undefined,
      async resume(options) {
        const stored = await owner.sessionPersistence.open(options.resumeSessionId, 'read')
        let session
        try { session = owner.sessions.create(options.resumeSessionId, { seed: (await stored.read()).events, meta: stored.header, inheritedEventCount: stored.inheritedEventCount, eventState: 'detached' }) } finally { await stored.close() }
        sessions.set(session.id, session)
        await options.setup({})
        return { agent: { session, followup(message) { deliveries.push(message) } } }
      },
      async create(options) {
        const session = owner.sessions.create(options.sessionId, options)
        sessions.set(session.id, session)
        await options.setup({})
        return { agent: { session, followup(message) { deliveries.push(message) } } }
      },
    },
    sessionPersistence: owner.sessionPersistence,
    sessionController: {
      async selectModel(request) {
        const { sessionId, ...selection } = request
        sessions.get(sessionId).append('model/selection', selection)
        selected.push(request)
        await defaultModel.saveSelection(selection)
        return { selected: selection }
      },
    },
    workspaceRegistry: { list: () => [{ id: 'synthetic-workspace', sessionIds: [...sessions.keys()], async attachSession() {} }] },
    get: key => key === 'agentDefaultModel' ? defaultModel : undefined,
  }
  return { owner, ctx, source, sessions, defaults, selected, deliveries, storageRoot }
}

test('reply edits keep native fork lineage and remain navigable after a cold read', native, async () => {
  const { owner, ctx, source, sessions, defaults, selected, deliveries, storageRoot } = await harness()
  try {
    const before = source.snapshotEvents()
    const result = await createBranch(ctx, {
      sessionId: 'source', action: 'edit-assistant', turn: 1, text: 'Synthetic edited answer',
      modelSelection: { provider: 'synthetic', model: 'next', reasoningEffort: 'low' },
    }, { randomUUID: () => 'edited' })
    const child = sessions.get(result.sessionId)
    assert.equal(child.header.isSeeded, true)
    assert.equal(child.inheritedEventCount, 7)
    assert.equal(child.header.parentSession, 'source')
    assert.deepEqual(source.snapshotEvents(), before)
    assert.equal(child.snapshotEvents().find(event => event.type === 'assistant/message').data.message.content[0].text, 'Synthetic edited answer')
    assert.deepEqual(selected, [{ sessionId: 'session-edited', provider: 'synthetic', model: 'next', reasoningEffort: 'low' }])
    assert.deepEqual(defaults, [])
    assert.deepEqual(deliveries, [])
    const live = await branchNavigation(ctx, { sessionId: child.id })
    assert.deepEqual(live.assistant[1], { ids: ['source', 'session-edited'], index: 1 })
    ctx.sessions = { get: () => undefined }
    const cold = await branchNavigation(ctx, { sessionId: child.id })
    assert.deepEqual(cold.assistant[1], { ids: ['source', 'session-edited'], index: 1 })
  } finally { await owner.fiber.dispose(); await rm(storageRoot, { recursive: true, force: true }) }
})

test('regenerating the first turn records an empty inherited prefix before plugin setup events', native, async () => {
  const { owner, ctx, source, sessions, defaults, deliveries, storageRoot } = await harness()
  try {
    const before = source.snapshotEvents()
    const result = await createBranch(ctx, {
      sessionId: 'source', action: 'regenerate', turn: 1,
      modelSelection: { provider: 'synthetic', model: 'next' },
    }, { randomUUID: () => 'regenerated' })
    const child = sessions.get(result.sessionId)
    assert.equal(child.header.isSeeded, true)
    assert.equal(child.inheritedEventCount, 0)
    assert.equal(child.header.parentSession, 'source')
    assert.deepEqual(source.snapshotEvents(), before)
    assert.equal(deliveries.length, 1)
    assert.equal(deliveries[0].content[0].text, 'Synthetic question')
    assert.deepEqual(defaults, [])
  } finally { await owner.fiber.dispose(); await rm(storageRoot, { recursive: true, force: true }) }
})
