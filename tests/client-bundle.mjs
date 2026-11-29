import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

async function loadBundle(reactOverride, globals = {}) {
	const code = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
	let handoff
	const react = reactOverride ?? new Proxy({}, {
		get: (_target, key) => {
			if (key === 'createElement') return (...args) => ({ args })
			return () => undefined
		},
	})
	const context = {
		window: {
			__ModuleLoader__: {
				load(record) {
					handoff = record
				},
			},
		},
		console,
		AbortController,
		setTimeout,
		clearTimeout,
		setInterval,
		clearInterval,
		...globals,
	}
	vm.runInNewContext(code, context, { filename: 'dsh-conversation-tree/client.js' })
	assert.ok(handoff)
	const exports = handoff.factory(id => {
		if (id === 'react') return react
		if (id === 'react-dom') return { createPortal: (portal, target) => ({ portal, target }) }
		if (id === 'react/jsx-runtime') {
			const make = (type, props) => (typeof type === 'function'
				? { args: [type, props], rendered: type(props ?? {}) }
				: { args: [type, props] })
			return { jsx: make, jsxs: make, Fragment: Symbol('Fragment') }
		}
		throw new Error(`unexpected browser external: ${id}`)
	})
	return { handoff, exports }
}

function jsxNodes(value, found = []) {
	if (Array.isArray(value)) {
		for (const item of value) jsxNodes(item, found)
		return found
	}
	if (value === null || typeof value !== 'object') return found
	if ('portal' in value) {
		found.push(value)
		jsxNodes(value.portal, found)
		return found
	}
	if (Array.isArray(value.args)) {
		const [type, props] = value.args
		found.push({ type, props })
		if ('rendered' in value) jsxNodes(value.rendered, found)
		else jsxNodes(props?.children, found)
	}
	return found
}

function createHookHarness() {
	const slots = []
	let cursor = 0
	let pending = []
	const sameDeps = (left, right) => left?.length === right?.length
		&& left.every((value, index) => Object.is(value, right[index]))
	const react = new Proxy({
		useState(initial) {
			const index = cursor++
			if (slots[index]?.kind !== 'state') {
				slots[index] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
			}
			return [slots[index].value, next => {
				slots[index].value = typeof next === 'function' ? next(slots[index].value) : next
			}]
		},
		useEffect(effect, deps) {
			const index = cursor++
			const previous = slots[index]
			if (previous?.kind === 'effect' && sameDeps(previous.deps, deps)) return
			pending.push(() => {
				previous?.cleanup?.()
				slots[index] = { kind: 'effect', deps, cleanup: effect() }
			})
		},
		useMemo(factory) {
			cursor++
			return factory()
		},
		useCallback(fn) {
			cursor++
			return fn
		},
		useRef(initial) {
			const index = cursor++
			if (slots[index]?.kind !== 'ref') slots[index] = { kind: 'ref', current: initial }
			return slots[index]
		},
		useSyncExternalStore(_subscribe, getSnapshot) {
			cursor++
			return getSnapshot()
		},
	}, { get: (target, key) => target[key] ?? (() => undefined) })
	return {
		react,
		render(Component, props) {
			cursor = 0
			pending = []
			const result = Component(props)
			const effects = pending
			pending = []
			for (const effect of effects) effect()
			return result
		},
	}
}

test('browser artifact exports v1.0 client plugin without dropped pending-input baggage', async () => {
	const { handoff, exports } = await loadBundle()
	assert.equal(handoff.id, 'dsh-conversation-tree')
	assert.equal(typeof exports.apply, 'function')
	assert.deepEqual(Array.from(exports.inject), [
		'slots', 'sessions', 'workspaces', 'uiWorkspace', 'locale', 'connection', 'uiConversation', 'modelDirectories',
	])
	assert.equal(exports.PendingInputControls, undefined, 'waiting-message editor was deliberately dropped')
	assert.equal(typeof exports.conversationTreeStats, 'function')
	assert.equal(typeof exports.buildCanvasLayout, 'function')
	assert.equal(typeof exports.projectSidebarFamilies, 'function')
	assert.equal(typeof exports.selectTurnActions, 'function')
	assert.equal(typeof exports.interruptedTurnActionsDefinition, 'object')
})

test('client apply decorates sidebar.workspaces non-invasively without mutating workspaces.list.archivedSessionIds', async () => {
	const hooks = createHookHarness()
	const { exports } = await loadBundle(hooks.react)
	const registrations = []
	const hostWorkspacesSnapshot = {
		items: [
			{ workspaceId: 'ws-1', sessionIds: ['root', 'child', 'native-fork'] },
			{ workspaceId: '::dsh-no-workspace', sessionIds: ['proj-root', 'proj-child'] },
		],
		archivedSessionIds: ['host-archived'],
	}
	let capturedBrowserProps = null
	const NativeWorkspaceBrowser = props => {
		capturedBrowserProps = props
		return null
	}
	const sidebarEntry = {
		options: { registrant: '@deepseek-ai/dsh-client-ui-workspace' },
		component: NativeWorkspaceBrowser,
	}
	const sessionStore = {}

	const rawSessions = {
		ids: ['root', 'child', 'native-fork', 'proj-root', 'proj-child'],
		current: 'child',
		byId: {
			root: { id: 'root', updatedAt: 10, retainedBy: { mainView: 0 } },
			child: {
				id: 'child', parentId: 'root', updatedAt: 30,
				projectionValues: { 'dsh-conversation-tree': 'child' },
				retainedBy: { mainView: 1 },
			},
			'native-fork': {
				id: 'native-fork', parentId: 'child', updatedAt: 40,
				projectionValues: { 'dsh-conversation-tree': 'child' },
				retainedBy: { mainView: 0 },
			},
			'proj-root': { id: 'proj-root', updatedAt: 15, retainedBy: { mainView: 0 } },
			'proj-child': {
				id: 'proj-child', parentId: 'proj-root', updatedAt: 50,
				projectionValues: { 'dsh-conversation-tree': 'proj-child' },
				retainedBy: { mainView: 0 },
			},
		},
	}

	const disposers = []
	const ctx = {
		effect(start) { const d = start(); disposers.push(d); return d },
		locale: { register: () => () => {}, bind: () => key => key },
		uiConversation: { events: { register: () => () => {} } },
		modelDirectories: { directoryFor() { throw new Error('not used') } },
		workspaces: {
			list: {
				getSnapshot: () => hostWorkspacesSnapshot,
				subscribe: () => () => {},
			},
		},
		slots: {
			inject(_name, mount) { return mount() },
			entries(name) {
				if (name === 'conversation.session') return [{ store: sessionStore }]
				if (name === 'sidebar.workspaces') return [sidebarEntry]
				return []
			},
			register(options, component) {
				registrations.push({ options, component })
				return () => {}
			},
		},
		sessions: {
			list: { getSnapshot: () => rawSessions, subscribe: () => () => {} },
			async refresh() {},
		},
		uiWorkspace: {
			openSession() {},
		},
		connection: { rpc: { async call() { return { ok: true, value: {} } } } },
	}

	exports.apply(ctx)

	assert.notEqual(sidebarEntry.component, NativeWorkspaceBrowser, 'sidebar.workspaces is decorated in place')
	assert.deepEqual(ctx.workspaces.list.getSnapshot().archivedSessionIds, ['host-archived'], 'host archivedSessionIds stays untouched')

	const rawStatuses = new Map([
		['child', { running: false, completionUnread: true }],
	])
	let openedId = null
	hooks.render(sidebarEntry.component, {
		useSessions: sel => sel(rawSessions),
		useWorkspaces: sel => sel(hostWorkspacesSnapshot),
		useSessionStatus: sel => sel(rawStatuses),
		open: id => { openedId = id },
	})

	assert.ok(capturedBrowserProps)
	const projectedList = capturedBrowserProps.useSessions(s => s)
	assert.deepEqual(projectedList.ids, ['root', 'native-fork', 'proj-root'])
	assert.equal(projectedList.byId.root.retainedBy.mainView, 1)

	const projectedWs = capturedBrowserProps.useWorkspaces(s => s)
	assert.deepEqual(projectedWs.items[0].sessionIds, ['root', 'native-fork'])
	assert.deepEqual(projectedWs.items[1].sessionIds, ['proj-root'], 'virtual projectless workspace also deduplicates branches')
	assert.deepEqual(projectedWs.archivedSessionIds, ['host-archived'])

	const projectedStatuses = capturedBrowserProps.useSessionStatus(s => s)
	assert.equal(projectedStatuses.get('root').completionUnread, true)

	capturedBrowserProps.open('root')
	assert.equal(openedId, 'child', 'clicking merged root opens the unread/active branch')

	for (const d of disposers.reverse()) d?.()
	assert.equal(sidebarEntry.component, NativeWorkspaceBrowser, 'unload cleanly restores original sidebar component')
})

test('prompt editing and assistant split-regenerate + reply editing mount cleanly in place', async () => {
	const hooks = createHookHarness()
	const actionSeat = { kind: 'native-actions' }
	const userRow = {
		getAttribute: name => (name === 'data-chat-anchor-key' ? 'u1' : undefined),
		setAttribute() {},
		removeAttribute() {},
		querySelector: () => ({ firstElementChild: { lastElementChild: actionSeat } }),
	}
	const assistantRow = {
		getAttribute: name => (name === 'data-chat-anchor-key' ? 'a1' : undefined),
		setAttribute() {},
		removeAttribute() {},
	}
	const document = {
		body: {},
		addEventListener() {},
		removeEventListener() {},
		querySelector: () => null,
		querySelectorAll: () => [userRow, assistantRow],
	}
	const { exports } = await loadBundle(hooks.react, { document })
	const turn = { turn: 3, status: 'closed' }
	const nodes = new Map([
		['u1', { key: 'u1', kind: 'user', location: { kind: 'turn', turn }, data: { content: [{ type: 'text', text: 'Original prompt' }] } }],
		['a1', {
			key: 'a1', kind: 'assistant-step', location: { kind: 'turn', turn },
			data: { status: 'settled', blocks: [{ kind: 'text', text: 'Original reply' }], finalNode: { seq: 12, messageId: 'reply-final' } },
		}],
	])
	const chat = {
		locations: { getTurn: v => (v === 3 ? ['u1', 'a1'] : []) },
		nodes: { get: k => nodes.get(k), values: () => nodes.values() },
	}
	const branchPayloads = []
	const modelDir = {
		store: {
			getSnapshot: () => ({
				status: 'ready',
				error: null,
				current: { provider: 'deepseek', model: 'deepseek-chat' },
				groups: [{
					id: 'anthropic',
					name: 'Anthropic',
					models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', reasoning: { defaultEffort: 'medium', efforts: [] } }],
				}],
			}),
			subscribe: () => () => {},
		},
		load: async () => {},
	}

	const commonProps = {
		sessionId: 'source',
		useSession: sel => sel({ running: false }),
		useChat: sel => sel(chat),
		createBranch: async payload => { branchPayloads.push(payload); return { ok: true, value: { sessionId: 'child' } } },
		loadNavigation: async () => ({ ok: true, value: { user: {}, assistant: {}, tree: null } }),
		openBranch: async () => {},
		getModelDirectory: () => modelDir,
		t: key => key,
	}

	// 1. User prompt inline edit (DSH 0.2.2+ turnTail list-slot passes turn object directly)
	assert.equal(hooks.render(exports.UserBranchActions, { ...commonProps, turn: { turn: 3, status: 'open' } }), null)
	hooks.render(exports.UserBranchActions, { ...commonProps, turn })
	let renderedUser = hooks.render(exports.UserBranchActions, { ...commonProps, turn })
	const editPromptBtn = jsxNodes(renderedUser).find(n => n.type === 'button' && n.props?.['aria-label'] === 'action.editUser')
	assert.ok(editPromptBtn)
	editPromptBtn.props.onClick()
	hooks.render(exports.UserBranchActions, { ...commonProps, turn })
	renderedUser = hooks.render(exports.UserBranchActions, { ...commonProps, turn })
	const userEditorPortal = jsxNodes(renderedUser).find(n => 'portal' in n && n.target === userRow)
	assert.ok(userEditorPortal, 'user inline editor mounts over user bubble row')

	// 2. Assistant split regenerate (both 1-click and model-picker chevron) + reply inline edit
	const assistantHarness = createHookHarness()
	const { exports: exports2 } = await loadBundle(assistantHarness.react, { document })
	let renderedAsst = assistantHarness.render(exports2.AssistantBranchActions, { ...commonProps, messageId: 'reply-final' })
	const regenCaret = jsxNodes(renderedAsst).find(n => n.type === 'button' && n.props?.['aria-label'] === 'action.regenerateWithModel')
	assert.ok(regenCaret, 'split regenerate chevron renders beside Regenerate')
	regenCaret.props.onClick()
	renderedAsst = assistantHarness.render(exports2.AssistantBranchActions, { ...commonProps, messageId: 'reply-final' })
	const modelMenuItem = jsxNodes(renderedAsst).find(n => n.type === 'button' && n.props?.role === 'menuitem')
	assert.ok(modelMenuItem, 'model picker popover lists alternative models')
	modelMenuItem.props.onClick()
	await new Promise(resolve => setImmediate(resolve))
	assert.deepEqual(JSON.parse(JSON.stringify(branchPayloads[0])), {
		sessionId: 'source',
		action: 'regenerate',
		turn: 3,
		modelSelection: { provider: 'anthropic', model: 'claude-sonnet-4-5', reasoningEffort: 'medium' },
	})

	const editReplyBtn = jsxNodes(renderedAsst).find(n => n.type === 'button' && n.props?.['aria-label'] === 'action.editAssistant')
	assert.ok(editReplyBtn)
	editReplyBtn.props.onClick()
	assistantHarness.render(exports2.AssistantBranchActions, { ...commonProps, messageId: 'reply-final' })
	renderedAsst = assistantHarness.render(exports2.AssistantBranchActions, { ...commonProps, messageId: 'reply-final' })
	const replyEditorPortal = jsxNodes(renderedAsst).find(n => 'portal' in n && n.target === assistantRow)
	assert.ok(replyEditorPortal, 'assistant inline editor mounts over assistant row')
})
