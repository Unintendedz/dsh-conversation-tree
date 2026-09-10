import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { constants, zstdCompressSync } from 'node:zlib'
import { apply } from '../lib/index.js'
import { installLegacyBranchMigration } from '../lib/legacy-format.js'

const native = { skip: !process.env.DSH_NATIVE_ROOT && 'set DSH_NATIVE_ROOT for native migration tests' }
const markerType = 'dsh-conversation-tree/branch'
const event = (type, seq, data, extra = {}) => ({ type, seq, time: seq + 1, data, ...extra })

export function legacyBranchFixture(marker = { version: 1, sessionId: 'synthetic-child' }) {
  return {
    header: { type: 'session', id: 'synthetic-child', version: 0, createdAt: 1, delegationDepth: 0, cwd: '/synthetic/workspace', parentSession: 'synthetic-parent', seedLength: 7 },
    rows: [
      event('turn/start', 0, { turn: 1 }),
      event('step/start', 1, { turn: 1, step: 1 }),
      event('user/message', 2, { id: 'question', role: 'user', content: [{ type: 'text', text: 'Synthetic question' }], source: { kind: 'user' } }, { surfaceOp: 'append' }),
      event('request/header', 3, { reason: 'initial', header: { system: 'Synthetic system', config: { provider: 'synthetic', model: 'test' } } }),
      event('assistant/message', 4, { turn: 1, step: 1, message: { id: 'answer', role: 'assistant', content: [{ type: 'text', text: 'Synthetic edited answer' }], source: { kind: 'model', provider: 'synthetic', model: 'test' } } }, { surfaceOp: 'append', sourceEventSeqs: [] }),
      event('step/end', 5, { turn: 1, step: 1 }),
      event('turn/end', 6, { turn: 1, reason: { kind: 'completed' } }),
      event(markerType, 7, marker, { ignorable: true }),
      event('session/end-seed', 8, {}),
    ],
  }
}

async function harness(install = true) {
  const { sessionFormatCatalog: catalog } = await import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/dsh-session-format-catalog/lib/index.js`))
  const format = {
    currentVersion: 3,
    createRestore: header => catalog.createRestore(header, { recovery: 'strict', validation: 'current' }),
    encodeHeader: (header, count) => catalog.encodeCurrentHeader(header, count),
    encodeEvent: event => catalog.encodeCurrentEvent(event),
  }
  const original = format.createRestore
  const disposers = []
  const ctx = {
    sessionPersistence: { generationFormat: format },
    connection: { rpc: { handle: () => () => {} } },
    inject(_keys, callback) { callback({ sessionProjections: { register() {} } }) },
    effect(callback) { const dispose = callback(); if (typeof dispose === 'function') disposers.push(dispose) },
  }
  if (install) apply(ctx)
  return {
    format, original,
    dispose() { for (const dispose of disposers.reverse()) dispose() },
    restore(fixture) {
      const restore = format.createRestore(fixture.header)
      for (const row of fixture.rows) restore.decodeRow(row)
      return restore.finish()
    },
  }
}

test('native migration control accepts the otherwise equivalent legacy history', native, async () => {
  const h = await harness(false)
  const fixture = legacyBranchFixture()
  fixture.rows[7] = event('session/title', 7, { title: 'Synthetic title', messageSeqs: [], source: { kind: 'user' } })
  const result = h.restore(fixture)
  assert.equal(result.header.version, 3)
  assert.equal(result.header.parentSession, 'synthetic-parent')
  assert.equal(result.events.find(e => e.type === 'assistant/message').data.message.content[0].text, 'Synthetic edited answer')
})

test('legacy branch migration retains ownership, reply, and the native inherited cut', native, async () => {
  const h = await harness()
  const fixture = legacyBranchFixture()
  const original = structuredClone(fixture)
  const controlFixture = structuredClone(fixture)
  controlFixture.rows[7] = event('session/title', 7, { title: 'Synthetic title', messageSeqs: [], source: { kind: 'user' } })
  const control = (await harness(false)).restore(controlFixture)
  const result = h.restore(fixture)
  const marker = result.events.find(e => e.type === markerType)
  assert.deepEqual(marker.data, fixture.rows[7].data)
  assert.equal(marker.time, fixture.rows[7].time)
  assert.equal(marker.ignorable, true)
  assert.equal(result.header.version, 3)
  assert.equal(result.header.parentSession, 'synthetic-parent')
  assert.equal(result.inheritedEventCount, control.inheritedEventCount)
  assert.equal(marker.seq, control.events.find(e => e.type === 'session/title').seq)
  assert.ok(marker.seq >= result.inheritedEventCount)
  assert.equal(result.events.find(e => e.type === 'assistant/message').data.message.content[0].text, 'Synthetic edited answer')
  assert.equal(result.events.filter(e => e.type === 'session/title').length, 0)
  assert.deepEqual(fixture, original)
  h.dispose()
  assert.equal(h.format.createRestore, h.original)
  assert.throws(() => h.restore(fixture), /unknown historical event/)
})

test('legacy migration continues to reject foreign and unaudited branch payloads', native, async () => {
  const h = await harness()
  try {
    const foreign = legacyBranchFixture()
    foreign.rows[7].type = 'another-plugin/unknown'
    assert.throws(() => h.restore(foreign), /unknown historical event/)
    for (const data of [{ version: 2, sessionId: 'synthetic-child' }, { version: 1, sessionId: '' }, { version: 1, sessionId: 'synthetic-child', eventSeq: 4 }]) {
      assert.throws(() => h.restore(legacyBranchFixture(data)), /branch|historical|migration/)
    }
  } finally { h.dispose() }
})

for (const compression of ['none', 'zstd']) test(`native ${compression} persistence publishes a V3 branch while retaining every source byte`, native, async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-branch-migration-'))
  const nativeImport = name => import(pathToFileURL(`${process.env.DSH_NATIVE_ROOT}/node_modules/@deepseek-ai/${name}/lib/index.js`))
  const { Context } = await nativeImport('cordis')
  const { default: Persistence } = await nativeImport('dsh-session-persistence-jsonl')
  const owner = new Context()
  const reader = new Context()
  try {
    new Persistence(owner, { root, compression })
    installLegacyBranchMigration(owner)
    const fixture = legacyBranchFixture()
    const location = owner.sessionPersistence.locate({ id: fixture.header.id, cwd: fixture.header.cwd })
    await mkdir(dirname(location.path), { recursive: true })
    const source = join(dirname(location.path), compression === 'zstd' ? 'session.jsonl.zstd' : 'session.jsonl')
    const text = [fixture.header, ...fixture.rows].map(row => JSON.stringify(row)).join('\n') + '\n'
    const frame = value => zstdCompressSync(value, { params: { [constants.ZSTD_c_checksumFlag]: 1 } })
    const split = text.indexOf('\n') + 1
    const bytes = compression === 'zstd'
      ? Buffer.concat([frame(text.slice(0, split)), frame(text.slice(split))])
      : Buffer.from(text)
    await writeFile(source, bytes)
    const readonly = await owner.sessionPersistence.open('synthetic-child', 'read')
    assert.equal(readonly.header.version, 3)
    assert.equal((await readonly.read()).events.find(e => e.type === markerType).data.sessionId, 'synthetic-child')
    await readonly.close()
    assert.deepEqual(await readdir(dirname(source)), [source.endsWith('.zstd') ? 'session.jsonl.zstd' : 'session.jsonl'])
    const writer = await owner.sessionPersistence.open('synthetic-child', 'write')
    await writer.close()
    assert.deepEqual(await readFile(source), bytes)
    // A native reader can open the published V3 file even without this plugin.
    new Persistence(reader, { root, compression })
    const reloaded = await reader.sessionPersistence.open('synthetic-child', 'read')
    const events = (await reloaded.read()).events
    assert.equal(reloaded.header.version, 3)
    assert.equal(events.find(e => e.type === markerType).data.sessionId, 'synthetic-child')
    assert.equal(events.find(e => e.type === 'assistant/message').data.message.content[0].text, 'Synthetic edited answer')
    await reloaded.close()
  } finally {
    await reader.fiber.dispose()
    await owner.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
