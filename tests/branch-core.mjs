import assert from 'node:assert/strict'
import test from 'node:test'

import { BRANCH_EVENT_TYPE, BranchInputError, buildChildSeed, planBranch } from '../lib/branch-core.js'

const user = (id, content) => ({
	id,
	role: 'user',
	content,
	source: { kind: 'user' },
})

const assistant = (id, text, model = 'deepseek-v4-flash', withReasoning = false) => ({
	id,
	role: 'assistant',
	content: [
		...(withReasoning ? [{ type: 'reasoning', text: 'Old internal chain of thought' }] : []),
		{ type: 'text', text },
	],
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
			reason: 'initial',
			header: {
				config: {
					provider: 'deepseek-official',
					model: 'deepseek-v4-flash',
					reasoningEffort: 'high',
				},
			},
		}),
		event('assistant/message', 4, {
			turn: 1,
			step: 1,
			message: assistant('a1', 'First answer'),
		}, { surfaceOp: 'append' }),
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
			reason: 'initial',
			header: {
				config: {
					provider: 'deepseek-official',
					model: 'deepseek-v4',
					reasoningEffort: 'medium',
				},
			},
		}),
		event('assistant/message', 12, {
			turn: 2,
			step: 1,
			message: assistant('a2', 'Second answer', 'deepseek-v4', true),
			usage: { inputTokens: 10, outputTokens: 5 },
		}, { surfaceOp: 'append' }),
		event('step/end', 13, { turn: 2, step: 1 }),
		event('turn/end', 14, { turn: 2, reason: { kind: 'completed' } }),
	]
}

test('edit-assistant keeps inherited prefix byte-identical and places edited reply + turn closers after end-seed', () => {
	const events = conversation()
	const stream = [{ type: 'chunk', time: 10, chunk: { type: 'text-delta', text: 'Second answer' } }]
	events[12].data.stream = stream
	const snapshotBefore = structuredClone(events)

	const plan = planBranch(events, {
		action: 'edit-assistant',
		turn: 2,
		text: 'Human-corrected answer',
		newMessageId: () => 'edited-a2',
	})

	assert.equal(plan.mode, 'seed-only')
	assert.equal(plan.inheritedEventCount, 12)
	assert.deepEqual(plan.seed, events.slice(0, 12))
	assert.equal(plan.tailEvents.length, 3)

	const edited = plan.tailEvents[0]
	assert.equal(edited.type, 'assistant/message')
	assert.equal(edited.surfaceOp, 'append')
	assert.deepEqual(edited.data.stream, [])
	assert.equal(edited.data.message.id, 'edited-a2')
	assert.deepEqual(edited.data.message.content, [{ type: 'text', text: 'Human-corrected answer' }])
	assert.deepEqual(edited.data.message.source, {
		kind: 'model',
		provider: 'deepseek-official',
		model: 'deepseek-v4',
	})
	assert.equal('usage' in edited.data, false)
	assert.equal('interrupted' in edited.data, false)
	assert.equal(plan.tailEvents[1].type, 'step/end')
	assert.equal(plan.tailEvents[2].type, 'turn/end')

	const assembled = buildChildSeed(plan, {
		version: 2,
		sessionId: 'session-child',
		parentId: 'session-parent',
		turn: 2,
		role: 'assistant',
		action: 'edit-assistant',
		model: 'deepseek-v4',
	}, 1_790_000_000_000)

	assert.deepEqual(assembled.map(item => item.seq), Array.from({ length: assembled.length }, (_, idx) => idx))
	assert.equal(assembled[12].type, 'session/end-seed')
	assert.deepEqual(assembled[12].data, { inherited: true })
	assert.equal(assembled[13].type, 'assistant/message')
	assert.equal(assembled.at(-1).type, BRANCH_EVENT_TYPE)
	assert.deepEqual(events, snapshotBefore, 'source events must never be mutated')
})

test('regenerate forks before the selected turn and replays the exact user content', () => {
	const events = conversation()
	const plan = planBranch(events, { action: 'regenerate', turn: 2 })

	assert.equal(plan.mode, 'generate')
	assert.equal(plan.inheritedEventCount, 8)
	assert.deepEqual(plan.seed, events.slice(0, 8))
	assert.deepEqual(plan.tailEvents, [])
	assert.deepEqual(plan.prompt.content, events[10].data.content)
	assert.notStrictEqual(plan.prompt.content, events[10].data.content)
	assert.deepEqual(plan.config, events[11].data.header.config)
})

test('requestConfig strips adapterDefaults-derived maxTokens and reasoningEffort', () => {
	const events = conversation()
	events[11].data.header = {
		config: {
			provider: 'openrouter',
			model: 'minimax/minimax-m4',
			reasoningEffort: 'xhigh',
			maxTokens: 524288,
		},
		adapterDefaults: {
			maxTokens: true,
			reasoningEffort: true,
		},
	}

	const plan = planBranch(events, { action: 'regenerate', turn: 2 })
	assert.deepEqual(plan.config, {
		provider: 'openrouter',
		model: 'minimax/minimax-m4',
	})
})

test('editing a user message preserves non-text attachments and generates from the edit', () => {
	const events = conversation()
	const plan = planBranch(events, {
		action: 'edit-user',
		turn: 2,
		text: 'Edited second question',
	})

	assert.equal(plan.mode, 'generate')
	assert.equal(plan.inheritedEventCount, 8)
	assert.deepEqual(plan.seed, events.slice(0, 8))
	assert.deepEqual(plan.prompt.content, [
		{ type: 'text', text: 'Edited second question' },
		{ type: 'image', attachment: { id: 'image-1' } },
	])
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
})

test('regenerating the first turn creates a valid empty inherited prefix with end-seed at seq 0', () => {
	const plan = planBranch(conversation(), { action: 'regenerate', turn: 1 })
	assert.deepEqual(plan.seed, [])
	assert.equal(plan.inheritedEventCount, 0)
	const assembled = buildChildSeed(plan, {
		version: 2, sessionId: 'c1', parentId: 'p1', turn: 1, role: 'assistant', action: 'regenerate',
	}, 100)
	assert.equal(assembled[0].type, 'session/end-seed')
	assert.equal(assembled[0].seq, 0)
	assert.equal(assembled[1].type, BRANCH_EVENT_TYPE)
	assert.equal(assembled[1].seq, 1)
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
