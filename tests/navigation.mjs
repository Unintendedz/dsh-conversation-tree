import assert from 'node:assert/strict'
import test from 'node:test'

import { buildBranchNavigation, buildSessionPreview, inferBranchDescriptor } from '../lib/navigation.js'

function completedTurn(turn, userText, assistantText, seq, model = 'deepseek-chat') {
	return [
		{ type: 'turn/start', seq, time: seq + 1, data: { turn } },
		{ type: 'step/start', seq: seq + 1, time: seq + 2, data: { turn, step: 1 } },
		{
			type: 'user/message', seq: seq + 2, time: seq + 3, surfaceOp: 'append',
			data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: userText }] },
		},
		{
			type: 'assistant/message', seq: seq + 3, time: seq + 4, surfaceOp: 'append',
			data: {
				turn, step: 1,
				message: {
					id: `a${String(turn)}`, role: 'assistant',
					source: { kind: 'model', provider: 'deepseek', model },
					content: [{ type: 'text', text: assistantText }],
				},
			},
		},
		{ type: 'step/end', seq: seq + 4, time: seq + 5, data: { turn, step: 1 } },
		{ type: 'turn/end', seq: seq + 5, time: seq + 6, data: { turn, reason: { kind: 'completed' } } },
	]
}

function v2Branch(id, parentId, seedEvents, inheritedEventCount, tailEvents, marker, createdAt) {
	const events = [
		...seedEvents,
		{ type: 'session/end-seed', seq: inheritedEventCount, time: createdAt, data: { inherited: true } },
	]
	let seq = inheritedEventCount + 1
	for (const ev of tailEvents) events.push({ ...ev, seq: seq++ })
	events.push({
		type: 'dsh-conversation-tree/branch',
		seq: seq++,
		time: createdAt,
		ignorable: true,
		data: { version: 2, sessionId: id, parentId, ...marker },
	})
	return {
		header: { id, parentSession: parentId, isSeeded: true, createdAt },
		inheritedEventCount,
		events,
	}
}

test('infers both v2 explicit markers and historical v1 / unmarked branch descriptors', () => {
	const rootEvents = completedTurn(1, 'Original question', 'Original answer', 0, 'deepseek-chat')
	const root = { header: { id: 'root', createdAt: 1 }, inheritedEventCount: 0, events: rootEvents }

	const regenV2 = v2Branch(
		'regen-v2', 'root', [], 0,
		completedTurn(1, 'Original question', 'Claude answer', 1, 'claude-sonnet-4-5'),
		{ turn: 1, role: 'assistant', action: 'regenerate', model: 'claude-sonnet-4-5' },
		2,
	)
	const editUserUnmarked = {
		header: { id: 'edit-user', parentSession: 'root', seedLength: 0, createdAt: 3 },
		events: [
			{ type: 'session/end-seed', seq: 0, time: 7, data: { inherited: true } },
			...completedTurn(1, 'Edited question', 'Edited answer', 1, 'deepseek-chat'),
		],
	}
	const editAssistantPostCut = {
		header: { id: 'edit-assistant-v10', parentSession: 'root', createdAt: 4 },
		inheritedEventCount: 3,
		events: [
			...rootEvents.slice(0, 3),
			{ type: 'session/end-seed', seq: 3, time: 8, data: { inherited: true } },
			{
				type: 'assistant/message', seq: 4, time: 8, surfaceOp: 'append',
				data: {
					turn: 1, step: 1,
					message: {
						id: 'a1-edited', role: 'assistant',
						source: { kind: 'model', provider: 'deepseek', model: 'deepseek-chat' },
						content: [{ type: 'text', text: 'Corrected answer' }],
					},
				},
			},
			{ type: 'step/end', seq: 5, time: 8, data: { turn: 1, step: 1 } },
			{ type: 'turn/end', seq: 6, time: 8, data: { turn: 1, reason: { kind: 'completed' } } },
		],
	}

	assert.deepEqual(inferBranchDescriptor(root, regenV2), {
		parentId: 'root', turn: 1, role: 'assistant', action: 'regenerate', model: 'claude-sonnet-4-5',
	})
	assert.deepEqual(inferBranchDescriptor(root, editUserUnmarked), {
		parentId: 'root', turn: 1, role: 'user', action: 'edit-user', model: 'deepseek-chat',
	})
	assert.deepEqual(inferBranchDescriptor(root, editAssistantPostCut), {
		parentId: 'root', turn: 1, role: 'assistant', action: 'edit-assistant', model: 'deepseek-chat',
	})
})

test('builds per-session SWR counters with model/label/action metadata and a turn-level tree', () => {
	const rootEvents = [
		...completedTurn(1, 'Shared Q1', 'Shared A1', 0, 'deepseek-chat'),
		...completedTurn(2, 'Design DB', 'Use Postgres', 6, 'deepseek-chat'),
	]
	const root = { header: { id: 'root', createdAt: 1 }, inheritedEventCount: 0, events: rootEvents }

	const s2 = v2Branch(
		's2-claude', 'root', rootEvents.slice(0, 6), 6,
		[
			...completedTurn(2, 'Design DB', 'Use SQLite', 7, 'claude-sonnet-4-5'),
			...completedTurn(3, 'Next step?', 'Add WAL mode', 13, 'claude-sonnet-4-5'),
		],
		{ turn: 2, role: 'assistant', action: 'regenerate', model: 'claude-sonnet-4-5' },
		2,
	)

	// s3 edits the assistant reply of s2 at Turn 2
	const s2Events = s2.events
	const s2Turn2AssistantIdx = s2Events.findIndex(e => e.type === 'assistant/message' && e.data?.turn === 2)
	const s3 = v2Branch(
		's3-edited', 's2-claude', s2Events.slice(0, s2Turn2AssistantIdx), s2Turn2AssistantIdx,
		[
			{
				type: 'assistant/message', seq: 0, time: 20, surfaceOp: 'append',
				data: {
					turn: 2, step: 1,
					message: {
						id: 'a2-edit', role: 'assistant',
						source: { kind: 'model', provider: 'anthropic', model: 'claude-sonnet-4-5' },
						content: [{ type: 'text', text: 'Use SQLite + strict foreign keys' }],
					},
				},
			},
			{ type: 'step/end', seq: 0, time: 20, data: { turn: 2, step: 1 } },
			{ type: 'turn/end', seq: 0, time: 20, data: { turn: 2, reason: { kind: 'completed' } } },
		],
		{ turn: 2, role: 'assistant', action: 'edit-assistant', model: 'claude-sonnet-4-5' },
		3,
	)

	const map = new Map([
		['root', root],
		['s2-claude', s2],
		['s3-edited', s3],
	])
	const nav = buildBranchNavigation(map, 's2-claude', {
		labels: { 's2-claude': 'SQLite 路线' },
		detached: { 's3-edited': true },
	})

	assert.deepEqual(nav.assistant[2].ids, ['root', 's2-claude', 's3-edited'])
	assert.equal(nav.assistant[2].index, 1)
	assert.equal(nav.assistant[2].versions[0].model, 'deepseek-chat')
	assert.equal(nav.assistant[2].versions[1].label, 'SQLite 路线')
	assert.equal(nav.assistant[2].versions[2].action, 'edit-assistant')
	assert.equal(nav.assistant[2].versions[2].detached, true)

	// Instant SWR lookup for sibling sessions from the same response
	assert.equal(nav.bySession.root.assistant[2].index, 0)
	assert.equal(nav.bySession['s3-edited'].assistant[2].index, 2)

	// Turn tree: Turn 1 is shared trunk, Turn 2 branches into 3 sibling Turn-2 cards!
	assert.equal(nav.tree.children.length, 1)
	const turn1 = nav.tree.children[0]
	assert.equal(turn1.turn, 1)
	assert.deepEqual(turn1.sessionIds, ['root', 's2-claude', 's3-edited'])
	assert.equal(turn1.children.length, 3)
	assert.deepEqual(turn1.children.map(c => ({
		owner: c.ownerSessionId,
		action: c.action,
		samePrompt: c.samePromptAsParent,
		reply: c.assistantText,
		label: c.label,
		detached: c.detached,
		nextTurns: c.children.length,
	})), [
		{ owner: 'root', action: null, samePrompt: false, reply: 'Use Postgres', label: null, detached: false, nextTurns: 0 },
		{ owner: 's2-claude', action: 'regenerate', samePrompt: true, reply: 'Use SQLite', label: 'SQLite 路线', detached: false, nextTurns: 1 },
		{ owner: 's3-edited', action: 'edit-assistant', samePrompt: true, reply: 'Use SQLite + strict foreign keys', label: null, detached: true, nextTurns: 0 },
	])
})

function nativeFork(id, parentId, inheritedEvents, ownEvents = [], { createdAt = 10, title } = {}) {
	const inheritedEventCount = inheritedEvents.length
	const events = [
		...inheritedEvents,
		{ type: 'session/end-seed', seq: inheritedEventCount, time: createdAt, data: { inherited: true } },
	]
	let seq = inheritedEventCount + 1
	if (typeof title === 'string') {
		events.push({ type: 'session/title', seq: seq++, time: createdAt, data: { title } })
	}
	for (const ev of ownEvents) events.push({ ...ev, seq: seq++ })
	return {
		header: { id, parentSession: parentId, isSeeded: true, createdAt },
		inheritedEventCount,
		events,
	}
}

test('includes native DSH forks (waiting, end-continued, and mid-turn) in tree without polluting inline switchers', () => {
	const rootEvents = [
		...completedTurn(1, 'Design DB', 'Overview', 0, 'deepseek-chat'),
		...completedTurn(2, 'Use Postgres', 'Postgres schema', 6, 'deepseek-chat'),
	]
	const root = { header: { id: 'root', createdAt: 1 }, inheritedEventCount: 0, events: rootEvents }

	// 1. Native fork at the bottom of Turn 2 before any new message is sent
	const emptyFork = nativeFork('fork-empty', 'root', rootEvents, [], {
		createdAt: 2,
		title: 'Design DB (2)',
	})
	// 2. Native fork at the bottom of Turn 2 that continued to Turn 3 & 4 while parent stopped at Turn 2
	const continuedFork = nativeFork('fork-continued', 'root', rootEvents, [
		...completedTurn(3, 'Try Redis cache', 'Redis design', 0, 'claude-sonnet-4-5'),
		...completedTurn(4, 'Add eviction policy', 'Use allkeys-lru', 0, 'claude-sonnet-4-5'),
	], { createdAt: 3, title: 'Design DB (3)' })
	// 3. Native fork at Turn 1 that also has Turn 2 (competing with parent's Turn 2)
	const midFork = nativeFork('fork-mid', 'root', rootEvents.slice(0, 6), [
		...completedTurn(2, 'Use SQLite instead', 'SQLite schema', 0, 'deepseek-chat'),
	], { createdAt: 4, title: 'SQLite branch' })

	assert.deepEqual(inferBranchDescriptor(root, emptyFork), {
		parentId: 'root', turn: 3, role: null, action: 'fork', model: null,
	})
	assert.deepEqual(inferBranchDescriptor(root, continuedFork), {
		parentId: 'root', turn: 3, role: null, action: 'fork', model: 'claude-sonnet-4-5',
	})
	assert.deepEqual(inferBranchDescriptor(root, midFork), {
		parentId: 'root', turn: 2, role: null, action: 'fork', model: 'deepseek-chat',
	})

	const sources = new Map([
		['root', root],
		['fork-empty', emptyFork],
		['fork-continued', continuedFork],
		['fork-mid', midFork],
	])
	const nav = buildBranchNavigation(sources, 'fork-empty')

	// Option A: native forks must NEVER appear in inline chat version counters
	for (const id of sources.keys()) {
		assert.deepEqual(nav.bySession[id].user, {}, `${id} has no inline user counters from native forks`)
		assert.deepEqual(nav.bySession[id].assistant, {}, `${id} has no inline assistant counters from native forks`)
	}

	assert.deepEqual(nav.tree.sessionIds, ['root', 'fork-empty', 'fork-continued', 'fork-mid'])
	const turn1 = nav.tree.children[0]
	assert.equal(turn1.turn, 1)
	assert.equal(turn1.children.length, 2, 'Turn 1 splits into root Turn 2 and mid-fork Turn 2')

	const [rootTurn2, midTurn2] = turn1.children
	assert.equal(rootTurn2.ownerSessionId, 'root')
	assert.deepEqual(rootTurn2.terminalSessionIds, ['root'])
	assert.equal(midTurn2.ownerSessionId, 'fork-mid')
	assert.equal(midTurn2.action, 'fork')
	assert.equal(midTurn2.waiting, false)
	assert.equal(midTurn2.canDetach, false)
	assert.equal(midTurn2.detached, false)
	assert.equal(midTurn2.userText, 'Use SQLite instead')

	assert.equal(rootTurn2.children.length, 2, 'Turn 2 splits into waiting fork and continued fork')
	const [waitingNode, continuedNode] = rootTurn2.children
	assert.equal(waitingNode.ownerSessionId, 'fork-empty')
	assert.equal(waitingNode.action, 'fork')
	assert.equal(waitingNode.waiting, true)
	assert.equal(waitingNode.pending, false)
	assert.equal(waitingNode.sessionTitle, 'Design DB (2)')
	assert.equal(waitingNode.canDetach, false)
	assert.deepEqual(waitingNode.terminalSessionIds, ['fork-empty'])

	assert.equal(continuedNode.ownerSessionId, 'fork-continued')
	assert.equal(continuedNode.action, 'fork')
	assert.equal(continuedNode.waiting, false)
	assert.equal(continuedNode.userText, 'Try Redis cache')
	assert.equal(continuedNode.children.length, 1)
	assert.equal(continuedNode.children[0].turn, 4)
	assert.equal(continuedNode.children[0].action, null)
	assert.deepEqual(continuedNode.children[0].terminalSessionIds, ['fork-continued'])
})

test('preserves multi-generation lineage across native forks and plugin branches', () => {
	const rootEvents = [
		...completedTurn(1, 'Q1', 'A1', 0, 'deepseek-chat'),
		...completedTurn(2, 'Q2', 'A2', 6, 'deepseek-chat'),
	]
	const root = { header: { id: 'root', createdAt: 1 }, inheritedEventCount: 0, events: rootEvents }

	// Plugin regenerate on Turn 2, then native fork off that regenerated Turn 2
	const regen = v2Branch(
		'regen-t2', 'root', rootEvents.slice(0, 6), 6,
		completedTurn(2, 'Q2', 'A2-alt', 7, 'claude-sonnet-4-5'),
		{ turn: 2, role: 'assistant', action: 'regenerate', model: 'claude-sonnet-4-5' },
		2,
	)
	const forkOfRegen = nativeFork('fork-of-regen', 'regen-t2', regen.events, [], {
		createdAt: 3,
		title: 'Alt path (2)',
	})

	// Native fork off root Turn 2 -> Turn 3 & 4 -> plugin edit-user on Turn 4
	const forkBranch = nativeFork('native-branch', 'root', rootEvents, [
		...completedTurn(3, 'Q3', 'A3', 0, 'deepseek-chat'),
		...completedTurn(4, 'Q4', 'A4', 0, 'deepseek-chat'),
	], { createdAt: 4 })
	const turn4StartIdx = forkBranch.events.findIndex(e => e.type === 'turn/start' && e.data?.turn === 4)
	const editInsideFork = v2Branch(
		'edit-t4', 'native-branch', forkBranch.events.slice(0, turn4StartIdx), turn4StartIdx,
		completedTurn(4, 'Q4 edited', 'A4 edited', 0, 'deepseek-chat'),
		{ turn: 4, role: 'user', action: 'edit-user', model: 'deepseek-chat' },
		5,
	)

	const nav = buildBranchNavigation(new Map([
		['root', root],
		['regen-t2', regen],
		['fork-of-regen', forkOfRegen],
		['native-branch', forkBranch],
		['edit-t4', editInsideFork],
	]), 'edit-t4')

	// Inline counters: Turn 2 assistant has ONLY [root, regen-t2]; Turn 4 user has ONLY [native-branch, edit-t4]
	assert.deepEqual(nav.bySession.root.assistant[2].ids, ['root', 'regen-t2'])
	assert.deepEqual(nav.bySession['fork-of-regen'].assistant, {})
	assert.deepEqual(nav.bySession['native-branch'].user[4].ids, ['native-branch', 'edit-t4'])
	assert.deepEqual(nav.bySession['edit-t4'].user[4].ids, ['native-branch', 'edit-t4'])
	assert.deepEqual(nav.bySession.root.user, {})

	// Tree: fork-of-regen hangs off regen-t2; native-branch hangs off root T2 and forks cleanly at T4
	const turn1 = nav.tree.children[0]
	const rootT2 = turn1.children.find(n => n.ownerSessionId === 'root')
	const regenT2 = turn1.children.find(n => n.ownerSessionId === 'regen-t2')
	assert.equal(regenT2.children.length, 1)
	assert.equal(regenT2.children[0].ownerSessionId, 'fork-of-regen')
	assert.equal(regenT2.children[0].waiting, true)

	const nativeT3 = rootT2.children.find(n => n.ownerSessionId === 'native-branch')
	assert.equal(nativeT3.turn, 3)
	assert.equal(nativeT3.action, 'fork')
	assert.equal(nativeT3.children.length, 2)
	assert.deepEqual(nativeT3.children.map(n => ({ owner: n.ownerSessionId, action: n.action, canDetach: n.canDetach })), [
		{ owner: 'native-branch', action: null, canDetach: false },
		{ owner: 'edit-t4', action: 'edit-user', canDetach: true },
	])
})

test('reconstructs lineage for DSH 0.2.2+ unparented native forks via exact inherited prefix without matching unrelated sessions', () => {
	const rootEvents = [
		...completedTurn(1, 'Q1', 'A1', 0, 'deepseek-chat'),
		...completedTurn(2, 'Q2', 'A2', 6, 'deepseek-chat'),
	]
	rootEvents[2].data.id = 'uuid-q1'
	rootEvents[8].data.id = 'uuid-q2'
	const root = { header: { id: 'root', createdAt: 1, isSeeded: false }, inheritedEventCount: 0, events: rootEvents }

	// Unparented DSH 0.2.2+ native fork (no header.parentSession!)
	const fork1 = {
		header: { id: 'fork1', createdAt: 2, isSeeded: true },
		inheritedEventCount: rootEvents.length,
		events: [
			...rootEvents,
			{ type: 'session/end-seed', seq: rootEvents.length, time: 20, data: { inherited: true } },
			...completedTurn(3, 'Q3 in fork1', 'A3 in fork1', rootEvents.length + 1, 'claude-sonnet-4-5'),
		],
	}
	fork1.events[rootEvents.length + 3].data.id = 'uuid-q3-fork1'

	// Second-generation unparented native fork cut from fork1 after Turn 3
	const fork2 = {
		header: { id: 'fork2', createdAt: 3, isSeeded: true },
		inheritedEventCount: fork1.events.length,
		events: [
			...fork1.events,
			{ type: 'session/end-seed', seq: fork1.events.length, time: 40, data: { inherited: true } },
			{ type: 'session/title', seq: fork1.events.length + 1, time: 41, data: { title: 'Fork of fork1', messageSeqs: [], source: { kind: 'user' } } },
		],
	}

	// Unrelated session with identical prompt text but different message UUID and timestamps
	const unrelatedEvents = completedTurn(1, 'Q1', 'A1', 0, 'deepseek-chat').map(e => ({ ...e, time: e.time + 9999 }))
	unrelatedEvents[2] = { ...unrelatedEvents[2], data: { ...unrelatedEvents[2].data, id: 'uuid-unrelated' } }
	const unrelated = { header: { id: 'unrelated', createdAt: 1, isSeeded: false }, inheritedEventCount: 0, events: unrelatedEvents }

	const nav = buildBranchNavigation(new Map([
		['root', root],
		['fork1', fork1],
		['fork2', fork2],
		['unrelated', unrelated],
	]), 'fork2')

	assert.deepEqual(nav.tree.sessionIds, ['root', 'fork1', 'fork2'])
	assert.equal(nav.bySession.unrelated, undefined, 'unrelated session is excluded from bySession')
	assert.deepEqual(nav.user, {})
	assert.deepEqual(nav.assistant, {})

	const t1 = nav.tree.children[0]
	const t2 = t1.children[0]
	const t3 = t2.children[0]
	const t4 = t3.children[0]
	assert.equal(t2.ownerSessionId, 'root')
	assert.deepEqual(t2.terminalSessionIds, ['root'])
	assert.equal(t3.ownerSessionId, 'fork1')
	assert.equal(t3.action, 'fork')
	assert.deepEqual(t3.terminalSessionIds, ['fork1'])
	assert.equal(t4.ownerSessionId, 'fork2')
	assert.equal(t4.action, 'fork')
	assert.equal(t4.waiting, true)
	assert.equal(t4.sessionTitle, 'Fork of fork1')
})

test('buildSessionPreview extracts full read-only turns with steers, attachments, tool calls, and labels while excluding hidden runtime messages', () => {
	const source = {
		header: { id: 'archived-1', createdAt: 42 },
		events: [
			{ type: 'session/title', seq: 0, time: 1, data: { title: 'Initial title' } },
			{ type: 'turn/start', seq: 1, time: 2, data: { turn: 1 } },
			{
				type: 'user/message', seq: 2, time: 3, surfaceOp: 'append',
				data: {
					id: 'u1', role: 'user', source: { kind: 'user' },
					content: [{ type: 'text', text: 'Inspect config' }, { type: 'image', attachment: { id: 'img-1' } }],
				},
			},
			{
				type: 'user/message', seq: 3, time: 4,
				data: {
					id: 'rt-1', role: 'user', source: { kind: 'runtime' },
					content: [{ type: 'text', text: 'Hidden runtime context' }],
				},
			},
			{
				type: 'user/message', seq: 4, time: 5, surfaceOp: 'append',
				data: {
					id: 'u1-steer', role: 'user', source: { kind: 'user' },
					content: [{ type: 'text', text: 'Also check ports' }],
				},
			},
			{
				type: 'assistant/message', seq: 5, time: 6, surfaceOp: 'append',
				data: {
					turn: 1, step: 1,
					message: {
						id: 'a1-step1', role: 'assistant',
						source: { kind: 'model', provider: 'anthropic', model: 'claude-sonnet-4-5' },
						content: [
							{ type: 'reasoning', text: 'Internal thoughts' },
							{ type: 'tool-call', id: 'c1', name: 'read_file', arguments: '{}' },
						],
					},
				},
			},
			{
				type: 'assistant/message', seq: 6, time: 7, surfaceOp: 'append',
				data: {
					turn: 1, step: 2,
					message: {
						id: 'a1-final', role: 'assistant',
						source: { kind: 'model', provider: 'anthropic', model: 'claude-sonnet-4-5' },
						content: [{ type: 'text', text: 'Config uses port 8080.' }],
					},
				},
			},
			{ type: 'turn/end', seq: 7, time: 8, data: { turn: 1, reason: { kind: 'completed' } } },
			{ type: 'turn/start', seq: 8, time: 9, data: { turn: 2 } },
			{
				type: 'user/message', seq: 9, time: 10, surfaceOp: 'append',
				data: { id: 'u2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Stopped turn' }] },
			},
			{ type: 'session/title', seq: 10, time: 11, data: { title: 'Config audit' } },
		],
	}

	const preview = buildSessionPreview(source, { labels: { 'archived-1': '旧方案归档' } })
	assert.equal(preview.sessionId, 'archived-1')
	assert.equal(preview.title, 'Config audit')
	assert.equal(preview.label, '旧方案归档')
	assert.equal(preview.createdAt, 42)
	assert.equal(preview.turns.length, 2)

	assert.equal(preview.turns[0].turn, 1)
	assert.equal(preview.turns[0].completed, true)
	assert.equal(preview.turns[0].model, 'claude-sonnet-4-5')
	assert.deepEqual(preview.turns[0].messages, [
		{ role: 'user', text: 'Inspect config', attachments: 1, toolCalls: [], model: null, time: 3 },
		{ role: 'user', text: 'Also check ports', attachments: 0, toolCalls: [], model: null, time: 5 },
		{ role: 'assistant', text: '', attachments: 0, toolCalls: ['read_file'], model: 'claude-sonnet-4-5', time: 6 },
		{ role: 'assistant', text: 'Config uses port 8080.', attachments: 0, toolCalls: [], model: 'claude-sonnet-4-5', time: 7 },
	])

	assert.equal(preview.turns[1].turn, 2)
	assert.equal(preview.turns[1].completed, false)
	assert.deepEqual(preview.turns[1].messages, [
		{ role: 'user', text: 'Stopped turn', attachments: 0, toolCalls: [], model: null, time: 10 },
	])
})
