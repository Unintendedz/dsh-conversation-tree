import { randomUUID } from 'node:crypto'

const branchType = 'dsh-conversation-tree/branch'
const markerKeys = ['type', 'seq', 'time', 'data', 'ignorable']

function isAuditedMarker(row) {
  return row !== null && typeof row === 'object' && !Array.isArray(row)
    && row.type === branchType && row.ignorable === true
    && Object.keys(row).length === markerKeys.length
    && Object.keys(row).every(key => markerKeys.includes(key))
    && Number.isSafeInteger(row.seq) && row.seq >= 0
    && Number.isSafeInteger(row.time) && row.time >= 0
    && row.data !== null && typeof row.data === 'object' && !Array.isArray(row.data)
    && Object.keys(row.data).length === 2
    && row.data.version === 1
    && typeof row.data.sessionId === 'string' && row.data.sessionId.trim() !== ''
}

/**
 * Preserve this plugin's coordinate-free historical marker while the native
 * catalog remaps every core event and seed boundary. A private in-memory title
 * stand-in crosses the catalog; it is restored to the marker and revalidated
 * before any artifact can be returned or published. No stand-in reaches disk.
 */
function branchRestore(format, original, header) {
  const restore = original.call(format, header)
  if (![0, 1, 2].includes(header?.version)) return restore
  const markers = new Map()
  const sourceTitles = new Set()
  return {
    get header() { return restore.header },
    decodeRow(row) {
      if (row?.type === 'session/title' && typeof row.data?.title === 'string') {
        if (markers.has(row.data.title)) throw new Error('legacy branch migration title collision')
        sourceTitles.add(row.data.title)
      }
      if (!isAuditedMarker(row)) return restore.decodeRow(row)
      let title
      do { title = `dsh-conversation-tree:migration:${randomUUID()}` } while (sourceTitles.has(title) || markers.has(title))
      markers.set(title, structuredClone(row))
      restore.decodeRow({
        type: 'session/title', seq: row.seq, time: row.time, ignorable: true,
        data: { title, messageSeqs: [], source: { kind: 'user' } },
      })
    },
    finish() {
      const artifact = restore.finish()
      if (markers.size === 0) return artifact
      const remaining = new Set(markers.keys())
      const events = artifact.events.map(event => {
        const title = event.type === 'session/title' ? event.data?.title : undefined
        const marker = markers.get(title)
        if (marker === undefined) return event
        if (!remaining.delete(title)) throw new Error('legacy branch migration duplicated a marker')
        return { ...marker, seq: event.seq }
      })
      if (remaining.size !== 0) throw new Error('legacy branch migration did not retain every marker')
      const checked = original.call(format, format.encodeHeader(artifact.header, artifact.inheritedEventCount))
      for (const event of events) checked.decodeRow(format.encodeEvent(event))
      return checked.finish()
    },
  }
}

/** Install only on the DSH 0.1.5 JSONL generation hook; restore it on unload. */
export function installLegacyBranchMigration(ctx) {
  const format = ctx.sessionPersistence?.generationFormat
  if (format === undefined) return
  if (format.currentVersion !== 3 || typeof format.createRestore !== 'function'
    || typeof format.encodeHeader !== 'function' || typeof format.encodeEvent !== 'function') {
    throw new Error('dsh-conversation-tree historical migration requires the DSH 0.1.5 V3 generation API')
  }
  ctx.effect(() => {
    const original = format.createRestore
    const wrapped = header => branchRestore(format, original, header)
    format.createRestore = wrapped
    return () => { if (format.createRestore === wrapped) format.createRestore = original }
  }, 'dsh-conversation-tree: historical branch migration')
}
