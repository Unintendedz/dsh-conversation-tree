/** Atomic persistent store for mutable branch labels and standalone promotion flags. */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

const MAX_LABEL_LENGTH = 80

export function resolveMetadataFilePath(ctx, explicitPath) {
	if (explicitPath === null) return null
	if (typeof explicitPath === 'string' && explicitPath.trim() !== '') return explicitPath
	const persistenceRoot = ctx?.sessionPersistence?.root
	if (typeof persistenceRoot === 'string' && persistenceRoot !== '') {
		return join(dirname(persistenceRoot), 'storages', 'dsh-conversation-tree', 'metadata.json')
	}
	const envHome = process.env.DSH_HOME
	const home = typeof envHome === 'string' && envHome.trim() !== ''
		? envHome.trim()
		: join(homedir(), '.dsh')
	return join(home, 'storages', 'dsh-conversation-tree', 'metadata.json')
}

function sanitizeRecord(raw) {
	const labels = {}
	const detached = {}
	if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
		if (typeof raw.labels === 'object' && raw.labels !== null && !Array.isArray(raw.labels)) {
			for (const [id, value] of Object.entries(raw.labels)) {
				if (typeof id !== 'string' || id === '' || typeof value !== 'string') continue
				const trimmed = value.trim().slice(0, MAX_LABEL_LENGTH)
				if (trimmed !== '') labels[id] = trimmed
			}
		}
		if (typeof raw.detached === 'object' && raw.detached !== null && !Array.isArray(raw.detached)) {
			for (const [id, value] of Object.entries(raw.detached)) {
				if (typeof id === 'string' && id !== '' && value === true) detached[id] = true
			}
		}
	}
	return { labels, detached }
}

export function createMetadataStore(filePath) {
	let state = null
	let loading = null
	let writeChain = Promise.resolve()
	let writeCounter = 0

	async function ensureLoaded() {
		if (state !== null) return state
		if (filePath === null) {
			state = { labels: {}, detached: {} }
			return state
		}
		if (loading === null) {
			loading = (async () => {
				try {
					const raw = JSON.parse(await readFile(filePath, 'utf8'))
					state = sanitizeRecord(raw)
				} catch (error) {
					if (error?.code !== 'ENOENT') {
						state = { labels: {}, detached: {} }
					} else {
						state = { labels: {}, detached: {} }
					}
				}
				return state
			})()
		}
		return loading
	}

	async function flushSnapshot(snapshot) {
		if (filePath === null) return
		const payload = JSON.stringify({ version: 1, ...snapshot }, null, 2) + '\n'
		const dir = dirname(filePath)
		await mkdir(dir, { recursive: true })
		const tempPath = `${filePath}.${process.pid}.${++writeCounter}.tmp`
		try {
			await writeFile(tempPath, payload, 'utf8')
			await rename(tempPath, filePath)
		} catch (error) {
			await rm(tempPath, { force: true }).catch(() => {})
			throw error
		}
	}

	function scheduleSave() {
		const snapshot = {
			labels: { ...state.labels },
			detached: { ...state.detached },
		}
		const next = writeChain.then(() => flushSnapshot(snapshot))
		writeChain = next.catch(() => {})
		return next
	}

	return {
		async snapshot() {
			const loaded = await ensureLoaded()
			return {
				labels: { ...loaded.labels },
				detached: { ...loaded.detached },
			}
		},
		async getForSessions(sessionIds) {
			const loaded = await ensureLoaded()
			const labels = {}
			const detached = {}
			for (const id of sessionIds) {
				if (typeof id !== 'string' || id === '') continue
				if (loaded.labels[id] !== undefined) labels[id] = loaded.labels[id]
				if (loaded.detached[id] === true) detached[id] = true
			}
			return { labels, detached }
		},
		async setLabel(sessionId, rawLabel) {
			const loaded = await ensureLoaded()
			const trimmed = typeof rawLabel === 'string' ? rawLabel.trim() : ''
			if (trimmed.length > MAX_LABEL_LENGTH) {
				throw new RangeError(`branch label must be at most ${String(MAX_LABEL_LENGTH)} characters`)
			}
			if (trimmed === '') delete loaded.labels[sessionId]
			else loaded.labels[sessionId] = trimmed
			await scheduleSave()
			return { sessionId, label: loaded.labels[sessionId] ?? null }
		},
		async setDetached(sessionId, flag) {
			const loaded = await ensureLoaded()
			if (flag) loaded.detached[sessionId] = true
			else delete loaded.detached[sessionId]
			await scheduleSave()
			return { sessionId, detached: loaded.detached[sessionId] === true }
		},
	}
}
