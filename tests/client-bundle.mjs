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

test('ConversationTreeView renders waiting and continued native forks, switches back to parent terminal, and revalidates on family changes', async () => {
	const hooks = createHookHarness()
	const { exports } = await loadBundle(hooks.react)
	const opened = []
	const tree = {
		rootSessionId: 'root',
		currentId: 'fork-waiting',
		sessionIds: ['root', 'fork-waiting', 'fork-continued'],
		terminalSessionIds: [],
		labels: {},
		detached: {},
		children: [{
			id: 'turn-0',
			turn: 1,
			ownerSessionId: 'root',
			action: null,
			role: null,
			samePromptAsParent: false,
			userText: 'Design DB',
			userNonText: false,
			assistantText: 'Use Postgres',
			assistantNonText: false,
			completed: true,
			pending: false,
			waiting: false,
			model: 'deepseek-chat',
			sessionTitle: 'Design DB',
			label: null,
			detached: false,
			canDetach: false,
			sessionIds: ['root', 'fork-waiting', 'fork-continued'],
			terminalSessionIds: ['root'],
			children: [
				{
					id: 'turn-0-0',
					turn: 2,
					ownerSessionId: 'fork-waiting',
					action: 'fork',
					role: null,
					samePromptAsParent: false,
					userText: '',
					userNonText: false,
					assistantText: '',
					assistantNonText: false,
					completed: false,
					pending: false,
					waiting: true,
					model: null,
					sessionTitle: 'Design DB (2)',
					label: null,
					detached: false,
					canDetach: false,
					sessionIds: ['fork-waiting'],
					terminalSessionIds: ['fork-waiting'],
					children: [],
				},
				{
					id: 'turn-0-1',
					turn: 2,
					ownerSessionId: 'fork-continued',
					action: 'fork',
					role: null,
					samePromptAsParent: false,
					userText: 'Try SQLite',
					userNonText: false,
					assistantText: 'Use WAL mode',
					assistantNonText: false,
					completed: true,
					pending: false,
					waiting: false,
					model: 'claude-sonnet-4-5',
					sessionTitle: 'Design DB (3)',
					label: null,
					detached: false,
					canDetach: false,
					sessionIds: ['fork-continued'],
					terminalSessionIds: ['fork-continued'],
					children: [],
				},
			],
		}],
	}

	const navStore = {
		subscribe: () => () => {},
		getVersion: () => 1,
		getSessionSnapshot: () => ({ user: {}, assistant: {}, tree, metadata: { labels: {}, detached: {} }, version: 1 }),
		revalidate: async () => ({ ok: true, value: { user: {}, assistant: {}, tree } }),
	}

	const rendered = hooks.render(exports.ConversationTreeView, {
		sessionId: 'fork-waiting',
		useSession: sel => sel({ running: false }),
		navStore,
		openTurnFromCanvas: (id, turn) => { opened.push([id, turn]) },
		t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
	})

	const nodes = jsxNodes(rendered)
	const cards = nodes.filter(n => n.type === 'article' && n.props?.className === 'ct-turnCard')
	assert.equal(cards.length, 3, 'root turn + waiting fork + continued fork all render')

	const waitingCard = cards.find(n => n.props?.['data-waiting'] === 'true')
	assert.ok(waitingCard, 'waiting native fork card renders with data-waiting=true')
	const forkChip = nodes.find(n => n.type === 'span' && n.props?.['data-kind'] === 'fork')
	assert.ok(forkChip, 'continued native fork card renders fork badge')
	const sessionEndChip = nodes.find(n => n.type === 'span' && n.props?.['data-kind'] === 'session-end')
	assert.ok(sessionEndChip, 'parent terminal turn renders session-end badge when viewing descendant fork')

	const cardButtons = nodes.filter(n => n.type === 'button' && n.props?.className === 'ct-turnCardMain')
	assert.equal(cardButtons.length, 3)
	// Clicking root's terminal turn while in fork-waiting switches to root at turn 1
	cardButtons[0].props.onClick()
	// Clicking the waiting fork opens fork-waiting with turn=null (no fake scroll)
	cardButtons[1].props.onClick()
	// Clicking the continued fork opens fork-continued at turn 2
	cardButtons[2].props.onClick()
	assert.deepEqual(opened, [
		['root', 1],
		['fork-waiting', null],
		['fork-continued', 2],
	])

	// Verify live family sync triggers revalidation when a native fork is added to sessions.list
	const syncHooks = createHookHarness()
	const { exports: syncExports } = await loadBundle(syncHooks.react)
	const listSubscribers = new Set()
	let sessionSnapshot = {
		ids: ['root'],
		current: 'root',
		byId: { root: { id: 'root', title: 'Design DB', running: false, retainedBy: { mainView: 1 } } },
	}
	const rpcCalls = []
	const disposers = []
	let registeredTreeView = null
	const syncCtx = {
		effect(start) { const d = start(); disposers.push(d); return d },
		locale: { register: () => () => {}, bind: () => key => key },
		uiConversation: { events: { register: () => () => {} } },
		modelDirectories: { directoryFor() { throw new Error('not used') } },
		workspaces: { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }), subscribe: () => () => {} } },
		slots: {
			inject(_name, mount) { return mount() },
			entries(name) { return name === 'conversation.session' ? [{ store: {} }] : [] },
			register(options, component) {
				if (options.id === 'branches') registeredTreeView = { options, component }
				return () => {}
			},
		},
		sessions: {
			list: {
				getSnapshot: () => sessionSnapshot,
				subscribe: fn => { listSubscribers.add(fn); return () => listSubscribers.delete(fn) },
			},
			async refresh() {},
		},
		uiWorkspace: { openSession() {} },
		connection: {
			rpc: {
				async call(_channel, endpoint, payload) {
					rpcCalls.push({ endpoint, payload })
					return {
						ok: true,
						value: {
							user: {},
							assistant: {},
							bySession: { root: { user: {}, assistant: {} } },
							tree: { rootSessionId: 'root', currentId: 'root', sessionIds: ['root'], children: [] },
							metadata: { labels: {}, detached: {} },
						},
					}
				},
			},
		},
	}
	syncExports.apply(syncCtx)
	assert.ok(registeredTreeView)
	const injected = registeredTreeView.options.inject()
	const unsub = injected.navStore.subscribe(() => {})
	await injected.navStore.revalidate('root', true)
	const callsBeforeFork = rpcCalls.filter(c => c.endpoint === 'navigation').length

	sessionSnapshot = {
		ids: ['root', 'native-fork-1'],
		current: 'root',
		byId: {
			root: { id: 'root', title: 'Design DB', running: false, retainedBy: { mainView: 1 } },
			'native-fork-1': { id: 'native-fork-1', parentId: 'root', title: 'Design DB (2)', running: false, retainedBy: { mainView: 0 } },
		},
	}
	for (const fn of listSubscribers) fn()
	await new Promise(resolve => setImmediate(resolve))
	const navCallsAfterFork = rpcCalls.filter(c => c.endpoint === 'navigation')
	assert.equal(navCallsAfterFork.length, callsBeforeFork + 1, 'new native fork in sessions.list triggers family revalidation')
	assert.deepEqual(Array.from(navCallsAfterFork.at(-1).payload.hintSessionIds), ['root', 'native-fork-1'])

	unsub()
	for (const d of disposers.reverse()) d?.()
})

test('ConversationTreeView opens read-only preview drawer for archived branches, supports unarchiving, and guards openBranch', async () => {
	const hooks = createHookHarness()
	const { exports } = await loadBundle(hooks.react)
	const opened = []
	const unarchived = []
	const previewRequested = []
	let archivedIds = ['root', 'fork-archived']

	const tree = {
		rootSessionId: 'root',
		currentId: 'fork-active',
		sessionIds: ['root', 'fork-active', 'fork-archived'],
		terminalSessionIds: [],
		labels: { 'fork-archived': '归档方案' },
		detached: {},
		children: [{
			id: 'turn-0',
			turn: 1,
			ownerSessionId: 'root',
			action: null,
			role: null,
			samePromptAsParent: false,
			userText: 'Design DB',
			userNonText: false,
			assistantText: 'Use Postgres',
			assistantNonText: false,
			completed: true,
			pending: false,
			waiting: false,
			model: 'deepseek-chat',
			sessionTitle: 'Design DB',
			label: null,
			detached: false,
			canDetach: false,
			sessionIds: ['root', 'fork-active', 'fork-archived'],
			terminalSessionIds: ['root'],
			children: [
				{
					id: 'turn-0-0',
					turn: 2,
					ownerSessionId: 'fork-active',
					action: 'fork',
					role: null,
					samePromptAsParent: false,
					userText: 'Continue active',
					userNonText: false,
					assistantText: 'Active reply',
					assistantNonText: false,
					completed: true,
					pending: false,
					waiting: false,
					model: 'deepseek-chat',
					sessionTitle: 'Active fork',
					label: null,
					detached: false,
					canDetach: false,
					sessionIds: ['fork-active'],
					terminalSessionIds: ['fork-active'],
					children: [],
				},
				{
					id: 'turn-0-1',
					turn: 2,
					ownerSessionId: 'fork-archived',
					action: 'fork',
					role: null,
					samePromptAsParent: false,
					userText: 'Old archived path',
					userNonText: false,
					assistantText: 'Archived reply',
					assistantNonText: false,
					completed: true,
					pending: false,
					waiting: false,
					model: 'claude-sonnet-4-5',
					sessionTitle: 'Archived fork',
					label: '归档方案',
					detached: false,
					canDetach: false,
					sessionIds: ['fork-archived'],
					terminalSessionIds: ['fork-archived'],
					children: [],
				},
			],
		}],
	}

	const navStore = {
		subscribe: () => () => {},
		getVersion: () => 1,
		getSessionSnapshot: () => ({ user: {}, assistant: {}, tree, metadata: { labels: tree.labels, detached: {} }, version: 1 }),
		revalidate: async () => ({ ok: true, value: { user: {}, assistant: {}, tree } }),
	}

	const workspaces = {
		list: {
			getSnapshot: () => ({ items: [], archivedSessionIds: archivedIds }),
			subscribe: () => () => {},
		},
	}

	const loadSessionPreview = async sessionId => {
		previewRequested.push(sessionId)
		return {
			ok: true,
			value: {
				sessionId,
				title: 'Archived fork',
				label: '归档方案',
				createdAt: 10,
				turns: [
					{
						turn: 1,
						completed: true,
						model: 'deepseek-chat',
						messages: [
							{ role: 'user', text: 'Design DB', attachments: 0, toolCalls: [], model: null, time: 1 },
							{ role: 'assistant', text: 'Use Postgres', attachments: 0, toolCalls: [], model: 'deepseek-chat', time: 2 },
						],
					},
					{
						turn: 2,
						completed: true,
						model: 'claude-sonnet-4-5',
						messages: [
							{ role: 'user', text: 'Old archived path', attachments: 1, toolCalls: [], model: null, time: 3 },
							{ role: 'assistant', text: 'Archived reply full text', attachments: 0, toolCalls: ['read_file'], model: 'claude-sonnet-4-5', time: 4 },
						],
					},
				],
			},
		}
	}

	const unarchiveBranch = async id => {
		unarchived.push(id)
		archivedIds = archivedIds.filter(item => item !== id)
	}

	const viewProps = () => ({
		sessionId: 'fork-active',
		useSession: sel => sel({ running: false }),
		navStore,
		workspaces,
		openTurnFromCanvas: (id, turn) => { opened.push([id, turn]) },
		loadSessionPreview,
		unarchiveBranch,
		t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
	})

	let rendered = hooks.render(exports.ConversationTreeView, viewProps())
	let nodes = jsxNodes(rendered)
	const archivedChip = nodes.find(n => n.type === 'span' && n.props?.['data-kind'] === 'archived')
	const archivedEndChip = nodes.find(n => n.type === 'span' && n.props?.['data-kind'] === 'archived-end')
	assert.ok(archivedChip, 'archived branch card displays Archived chip')
	assert.ok(archivedEndChip, 'parent turn with archived terminal session displays Archived end chip')

	const cardButtons = nodes.filter(n => n.type === 'button' && n.props?.className === 'ct-turnCardMain')
	assert.equal(cardButtons.length, 3)

	// Clicking Turn 1 stays on active fork instead of attempting to open archived root
	cardButtons[0].props.onClick()
	assert.deepEqual(opened, [['fork-active', 1]])

	// Clicking archived Turn 2 card opens read-only preview drawer instead of calling openTurnFromCanvas
	cardButtons[2].props.onClick()
	rendered = hooks.render(exports.ConversationTreeView, viewProps())
	await new Promise(resolve => setImmediate(resolve))
	rendered = hooks.render(exports.ConversationTreeView, viewProps())
	nodes = jsxNodes(rendered)

	assert.deepEqual(opened, [['fork-active', 1]], 'archived click must not navigate main view')
	assert.deepEqual(previewRequested, ['fork-archived'])
	const drawer = nodes.find(n => n.type === 'aside' && n.props?.className === 'ct-previewDrawer')
	assert.ok(drawer, 'read-only preview drawer mounts')
	assert.equal(drawer.props['data-archived'], 'true')
	const focusedTurn = nodes.find(n => n.type === 'section' && n.props?.['data-preview-turn'] === '2')
	assert.equal(focusedTurn?.props?.['data-focused'], 'true')

	// Click Unarchive inside the preview drawer -> unarchives and transitions button to Open in Chat
	const unarchiveBtn = nodes.find(n => n.type === 'button' && n.props?.className === 'ct-previewActionBtn')
	assert.equal(unarchiveBtn?.props?.children, 'preview.unarchive')
	unarchiveBtn.props.onClick()
	await new Promise(resolve => setImmediate(resolve))
	rendered = hooks.render(exports.ConversationTreeView, viewProps())
	nodes = jsxNodes(rendered)

	assert.deepEqual(unarchived, ['fork-archived'])
	const restoredDrawer = nodes.find(n => n.type === 'aside' && n.props?.className === 'ct-previewDrawer')
	assert.equal(restoredDrawer?.props?.['data-archived'], 'false')
	const openSessionBtn = nodes.find(n => n.type === 'button' && n.props?.className === 'ct-previewActionBtn')
	assert.equal(openSessionBtn?.props?.children, 'preview.openSession')

	openSessionBtn.props.onClick()
	assert.deepEqual(opened, [['fork-active', 1], ['fork-archived', 2]])

	// Verify openBranch in apply() never calls uiWorkspace.openSession for an archived session,
	// and redirects to the Tree view with a queued read-only preview request instead.
	const guardHooks = createHookHarness()
	const { exports: guardExports } = await loadBundle(guardHooks.react)
	const openedMain = []
	const viewSwitched = []
	let registeredUserActions = null
	let registeredTreeView = null
	let registeredGuard = null
	const guardDisposers = []
	const guardCtx = {
		effect(start) { const d = start(); guardDisposers.push(d); return d },
		locale: { register: () => () => {}, bind: () => key => key },
		uiConversation: { events: { register: () => () => {} } },
		modelDirectories: { directoryFor() { throw new Error('not used') } },
		workspaces: {
			list: {
				getSnapshot: () => ({ items: [], archivedSessionIds: ['archived-sibling'] }),
				subscribe: () => () => {},
			},
		},
		slots: {
			inject(_name, mount) { return mount() },
			entries(name) { return name === 'conversation.session' ? [{ store: {} }] : [] },
			register(options, component) {
				if (options.id === 'user-branch-actions') registeredUserActions = { options, component }
				if (options.id === 'branches') registeredTreeView = { options, component }
				if (options.id === 'branch-chat-navigation') registeredGuard = { options, component }
				return () => {}
			},
		},
		sessions: {
			list: {
				getSnapshot: () => ({
					ids: ['active', 'archived-sibling'],
					current: 'active',
					byId: {
						active: { id: 'active', retainedBy: { mainView: 1 } },
						'archived-sibling': { id: 'archived-sibling', retainedBy: { mainView: 0 } },
					},
				}),
				subscribe: () => () => {},
			},
			async refresh() {},
		},
		uiWorkspace: {
			openSession(id) { openedMain.push(id) },
			async unarchiveSession() {},
		},
		connection: { rpc: { async call() { return { ok: true, value: {} } } } },
	}
	guardExports.apply(guardCtx)

	// Without conversationActionsRef mounted, opening an archived branch fails safely instead of calling openSession
	const branchInjected = registeredUserActions.options.inject()
	await assert.rejects(branchInjected.openBranch('archived-sibling', { turn: 2 }), /branch\.archivedError/)
	assert.deepEqual(openedMain, [])

	// Once header actions are bound, opening an archived branch switches to Tree and queues the preview request
	registeredGuard.options.inject('active', { setView(view) { viewSwitched.push(view) } })
	await branchInjected.openBranch('archived-sibling', { turn: 2 })
	assert.deepEqual(openedMain, [], 'must never call uiWorkspace.openSession on an archived session')
	assert.deepEqual(viewSwitched, ['branches'])
	const treeInjected = registeredTreeView.options.inject()
	const queued = treeInjected.previewRequestStore.consume()
	assert.equal(queued?.sessionId, 'archived-sibling')
	assert.equal(queued?.turn, 2)

	for (const d of guardDisposers.reverse()) d?.()
})
