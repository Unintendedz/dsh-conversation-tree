import assert from 'node:assert/strict'
import test from 'node:test'

import { buildBranchNavigation, inferBranchDescriptor } from '../lib/navigation.js'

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
