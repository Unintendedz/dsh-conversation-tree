import assert from 'node:assert/strict'
import test from 'node:test'

import {
	assistantMessageTurn,
	buildCanvasLayout,
	conversationTreeStats,
	familyHintIds,
	findUserActionSeat,
	interruptedTurnActionsDefinition,
	projectSidebarFamilies,
	resolveTurnCardTarget,
	turnAssistantText,
	turnUserNodeKey,
	turnUserText,
} from '../src/tree.js'

test('projectSidebarFamilies keeps canonical root visible, respects detached branches, and leaves native forks standalone', () => {
	const list = {
		ids: ['other', 'root', 'older-edit', 'current-edit', 'promoted-branch', 'native-fork', 'subagent'],
		current: 'current-edit',
		byId: {
			other: { id: 'other', updatedAt: 50, retainedBy: {} },
			root: { id: 'root', updatedAt: 10, running: false, retainedBy: { mainView: 0 } },
			'older-edit': {
				id: 'older-edit', parentId: 'root', updatedAt: 20, running: true,
				projectionValues: { 'dsh-conversation-tree': 'older-edit' },
				retainedBy: { mainView: 0 },
			},
			'current-edit': {
				id: 'current-edit', parentId: 'root', updatedAt: 65, running: false,
				projectionValues: { 'dsh-conversation-tree': 'current-edit' },
				retainedBy: { mainView: 1 },
			},
			'promoted-branch': {
				id: 'promoted-branch', parentId: 'root', updatedAt: 70, running: false,
				projectionValues: { 'dsh-conversation-tree': 'promoted-branch' },
				retainedBy: { mainView: 0 },
			},
			'native-fork': {
				id: 'native-fork', parentId: 'current-edit', updatedAt: 35,
				projectionValues: { 'dsh-conversation-tree': 'current-edit' },
				retainedBy: { mainView: 0 },
			},
			subagent: { id: 'subagent', parentId: 'root', origin: 'subagent', updatedAt: 40 },
		},
	}

	const projected = projectSidebarFamilies(
		list,
		[],
		new Map(),
		{ 'promoted-branch': true },
		new Map(),
		{ 'promoted-branch': 'SQLite 定稿' },
	)

	// `older-edit` and `current-edit` fold into `root`; `promoted-branch` and `native-fork` stand alone!
	assert.deepEqual(projected.list.ids, ['other', 'root', 'promoted-branch', 'native-fork', 'subagent'])
	assert.equal(projected.list.byId['promoted-branch'].title, 'SQLite 定稿', 'promoted branch surfaces its custom label as sidebar title')
	assert.equal(projected.list.byId.root.updatedAt, 65, 'root aggregates latest updatedAt in family')
	assert.equal(projected.list.byId.root.running, true, 'root aggregates running state across branches')
	assert.equal(projected.list.byId.root.retainedBy.mainView, 1, 'root stays highlighted when child branch is open')
	assert.equal(projected.openTargetByRep.get('root'), 'current-edit')
})

test('familyHintIds discovers complete parent/child trees including projectless sessions and anchor-linked unparented forks', () => {
	const list = {
		ids: ['p-root', 'p-child-1', 'p-grandchild', 'native-fork-unparented', 'unrelated'],
		byId: {
			'p-root': { id: 'p-root', projectionValues: { 'dsh-conversation-tree-anchor': 'u:first-msg' } },
			'p-child-1': { id: 'p-child-1', parentId: 'p-root', projectionValues: { 'dsh-conversation-tree-anchor': 'u:edited-first-msg' } },
			'p-grandchild': { id: 'p-grandchild', parentId: 'p-child-1', projectionValues: { 'dsh-conversation-tree-anchor': 'u:edited-first-msg' } },
			'native-fork-unparented': { id: 'native-fork-unparented', projectionValues: { 'dsh-conversation-tree-anchor': 'u:edited-first-msg' } },
			unrelated: { id: 'unrelated', projectionValues: { 'dsh-conversation-tree-anchor': 'u:other' } },
		},
	}
	assert.deepEqual(familyHintIds(list, 'p-grandchild'), {
		rootId: 'p-root',
		ids: ['p-root', 'p-child-1', 'p-grandchild', 'native-fork-unparented'],
	})
	assert.deepEqual(familyHintIds(list, 'native-fork-unparented'), {
		rootId: 'p-root',
		ids: ['p-root', 'p-child-1', 'p-grandchild', 'native-fork-unparented'],
	})
})

test('buildCanvasLayout collapses >= 3 unbranched intermediate turns and expands on demand', () => {
	const makeTurn = (turn, id, children = [], extra = {}) => ({
		id,
		turn,
		ownerSessionId: 'root',
		action: null,
		role: null,
		samePromptAsParent: false,
		userText: `Prompt ${String(turn)}`,
		userNonText: false,
		assistantText: `Reply ${String(turn)}`,
		assistantNonText: false,
		completed: true,
		pending: false,
		model: 'deepseek-chat',
		label: null,
		detached: false,
		canDetach: false,
		sessionIds: ['root', 'b2'],
		terminalSessionIds: [],
		children,
		...extra,
	})

	const forkA = makeTurn(5, 't5-a', [], { sessionIds: ['root'], terminalSessionIds: ['root'] })
	const forkB = makeTurn(5, 't5-b', [], {
		ownerSessionId: 'b2',
		action: 'regenerate',
		samePromptAsParent: true,
		sessionIds: ['b2'],
		terminalSessionIds: ['b2'],
	})
	const tree = {
		rootSessionId: 'root',
		currentId: 'b2',
		sessionIds: ['root', 'b2'],
		children: [
			makeTurn(1, 't1', [
				makeTurn(2, 't2', [
					makeTurn(3, 't3', [
						makeTurn(4, 't4', [forkA, forkB]),
					]),
				]),
			]),
		],
	}

	assert.deepEqual(conversationTreeStats(tree), { sessions: 2, turns: 6, forks: 1 })

	const collapsed = buildCanvasLayout(tree, { currentId: 'b2', collapseLongRuns: true })
	// Turns 1..3 collapse into one stack card; Turn 4 is the fork parent (children.length === 2), followed by t5-a and t5-b!
	assert.equal(collapsed.collapsibleCount, 1)
	const stack = collapsed.items.find(item => item.kind === 'stack')
	assert.ok(stack)
	assert.equal(stack.startTurn, 1)
	assert.equal(stack.endTurn, 3)
	assert.equal(stack.count, 3)
	assert.equal(collapsed.items.length, 4) // stack(1..3), t4, t5-a, t5-b
	assert.equal(collapsed.edges.length, 3)

	const expanded = buildCanvasLayout(tree, {
		currentId: 'b2',
		collapseLongRuns: true,
		expandedStackIds: new Set([stack.id]),
	})
	assert.equal(expanded.items.some(item => item.kind === 'stack'), false)
	assert.equal(expanded.items.length, 6)
})

test('preserves parent terminal turns out of collapsed stacks, counts native fork points, and targets parent session on click', () => {
	const makeTurn = (turn, id, children = [], extra = {}) => ({
		id,
		turn,
		ownerSessionId: 'root',
		action: null,
		role: null,
		samePromptAsParent: false,
		userText: `Prompt ${String(turn)}`,
		userNonText: false,
		assistantText: `Reply ${String(turn)}`,
		assistantNonText: false,
		completed: true,
		pending: false,
		waiting: false,
		model: 'deepseek-chat',
		sessionTitle: null,
		label: null,
		detached: false,
		canDetach: false,
		sessionIds: ['root', 'fork1'],
		terminalSessionIds: [],
		children,
		...extra,
	})

	const waitingFork = makeTurn(5, 't5-fork', [], {
		ownerSessionId: 'fork1',
		action: 'fork',
		waiting: true,
		completed: false,
		userText: '',
		assistantText: '',
		sessionTitle: 'Root (2)',
		sessionIds: ['fork1'],
		terminalSessionIds: ['fork1'],
	})
	const parentEnd = makeTurn(4, 't4', [waitingFork], {
		terminalSessionIds: ['root'],
	})
	const tree = {
		rootSessionId: 'root',
		currentId: 'fork1',
		sessionIds: ['root', 'fork1'],
		children: [
			makeTurn(1, 't1', [
				makeTurn(2, 't2', [
					makeTurn(3, 't3', [parentEnd]),
				]),
			]),
		],
	}

	assert.deepEqual(conversationTreeStats(tree), { sessions: 2, turns: 5, forks: 1 })

	const layout = buildCanvasLayout(tree, { currentId: 'fork1', collapseLongRuns: true })
	// Turns 1..3 collapse; Turn 4 must stay visible because `root` terminates there!
	const stack = layout.items.find(item => item.kind === 'stack')
	assert.ok(stack)
	assert.equal(stack.startTurn, 1)
	assert.equal(stack.endTurn, 3)
	const turn4 = layout.items.find(item => item.id === 't4')
	const forkItem = layout.items.find(item => item.id === 't5-fork')
	assert.ok(turn4)
	assert.ok(forkItem)

	const forkEdge = layout.edges.find(edge => edge.id === 't4->t5-fork')
	assert.equal(forkEdge?.waiting, true)

	// Clicking Turn 4 while inside fork1 switches back to `root`; clicking Turn 5 stays on `fork1`
	assert.equal(resolveTurnCardTarget(turn4, 'fork1'), 'root')
	assert.equal(resolveTurnCardTarget(forkItem, 'fork1'), 'fork1')
	assert.equal(resolveTurnCardTarget({ ...turn4, currentTerminal: true }, 'root'), 'root')
})

test('resolveTurnCardTarget and buildCanvasLayout respect archived sessions without abandoning active paths', () => {
	const makeTurn = (turn, id, children = [], extra = {}) => ({
		id,
		turn,
		ownerSessionId: 'root',
		action: null,
		role: null,
		samePromptAsParent: false,
		userText: `Prompt ${String(turn)}`,
		userNonText: false,
		assistantText: `Reply ${String(turn)}`,
		assistantNonText: false,
		completed: true,
		pending: false,
		waiting: false,
		model: 'deepseek-chat',
		sessionTitle: null,
		label: null,
		detached: false,
		canDetach: false,
		sessionIds: ['root', 'active-fork', 'archived-fork'],
		terminalSessionIds: [],
		children,
		...extra,
	})

	const archivedBranchLeaf = makeTurn(3, 't3-arch', [], {
		ownerSessionId: 'archived-fork',
		action: 'fork',
		sessionIds: ['archived-fork'],
		terminalSessionIds: ['archived-fork'],
	})
	const activeBranchLeaf = makeTurn(3, 't3-active', [], {
		ownerSessionId: 'active-fork',
		action: 'fork',
		sessionIds: ['active-fork'],
		terminalSessionIds: ['active-fork'],
	})
	const sharedTurn2 = makeTurn(2, 't2', [activeBranchLeaf, archivedBranchLeaf], {
		terminalSessionIds: ['root'],
	})
	const tree = {
		rootSessionId: 'root',
		currentId: 'active-fork',
		sessionIds: ['root', 'active-fork', 'archived-fork'],
		children: [makeTurn(1, 't1', [sharedTurn2])],
	}

	const archived = new Set(['root', 'archived-fork'])
	const layout = buildCanvasLayout(tree, { currentId: 'active-fork', archivedSessionIds: archived })
	const turn2 = layout.items.find(item => item.id === 't2')
	const activeItem = layout.items.find(item => item.id === 't3-active')
	const archivedItem = layout.items.find(item => item.id === 't3-arch')

	assert.equal(turn2.allArchived, false)
	assert.deepEqual(turn2.archivedTerminalIds, ['root'])
	assert.equal(activeItem.allArchived, false)
	assert.equal(archivedItem.allArchived, true)
	assert.equal(layout.edges.find(e => e.id === 't2->t3-arch')?.archived, true)
	assert.equal(layout.edges.find(e => e.id === 't2->t3-active')?.archived, false)

	// On Turn 2 (on current active path, with archived `root` ending here), click stays on `active-fork`
	assert.equal(resolveTurnCardTarget(turn2, 'active-fork', archived), 'active-fork')
	// Even when viewing from another branch (currentPath = false), Turn 2 prefers unarchived `active-fork` over archived `root`
	assert.equal(resolveTurnCardTarget({ ...turn2, currentPath: false }, 'other-active', archived), 'active-fork')
	// Clicking purely archived leaf resolves to `archived-fork` so canvas opens read-only preview
	assert.equal(resolveTurnCardTarget(archivedItem, 'active-fork', archived), 'archived-fork')
})

test('keeps interrupted prompt actions stable through the eventual turn end', () => {
	const turnStart = { type: 'turn/start', seq: 1, time: 1, data: { turn: 3 } }
	const stepStart = { type: 'step/start', seq: 2, time: 2, data: { turn: 3, step: 1 } }
	const stepEnd = { type: 'step/end', seq: 7, time: 7, data: { turn: 3, step: 1 } }
	const turnEnd = { type: 'turn/end', seq: 8, time: 8, data: { turn: 3, reason: { kind: 'aborted' } } }
	let state = interruptedTurnActionsDefinition.start({}, { event: turnStart })
	state = interruptedTurnActionsDefinition.update({ state }, { event: stepStart })
	state = interruptedTurnActionsDefinition.update({ state }, { event: stepEnd })

	const context = {
		key: 'interrupt:3', id: '3', state,
		start: { location: { kind: 'turn', turn: { turn: 3 } } },
		matches: [],
	}
	assert.equal(interruptedTurnActionsDefinition.buildViewNode(context).visibility, 'visible')
	state = interruptedTurnActionsDefinition.update({ state }, { event: turnEnd })
	assert.equal(interruptedTurnActionsDefinition.buildViewNode({ ...context, state }).visibility, 'hidden')
})

test('extracts editable visible text and locates native user action seats', () => {
	const nodes = new Map([
		['u1', {
			kind: 'user',
			location: { kind: 'turn', turn: { turn: 7 } },
			data: { content: [
				{ type: 'text', text: 'First line' },
				{ type: 'image', attachment: { id: 'image' } },
				{ type: 'text', text: 'Second line' },
			] },
		}],
		['a2', {
			kind: 'assistant-step',
			location: { kind: 'step', turn: { turn: 7 } },
			data: {
				status: 'settled',
				blocks: [{ kind: 'reasoning', text: 'hidden' }, { kind: 'text', text: 'Final answer' }],
				finalNode: { seq: 12, messageId: 'answer-final' },
			},
		}],
	])
	const snapshot = {
		chat: {
			locations: { getTurn: turn => (turn === 7 ? ['u1', 'a2'] : []) },
			nodes: { get: key => nodes.get(key), values: () => nodes.values() },
		},
	}
	assert.equal(turnUserText(snapshot, 7), 'First line\n\nSecond line')
	assert.equal(turnAssistantText(snapshot, 7), 'Final answer')
	assert.equal(turnUserNodeKey(snapshot, 7), 'u1')
	assert.equal(assistantMessageTurn(snapshot, 'answer-final'), 7)

	const expected = { kind: 'native-actions' }
	const root = {
		querySelectorAll: () => [{
			getAttribute: () => 'u1',
			querySelector: () => ({ firstElementChild: { lastElementChild: expected } }),
		}],
	}
	assert.equal(findUserActionSeat(root, 'u1'), expected)
})
