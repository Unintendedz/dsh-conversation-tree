import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildCanvasLayout, conversationTreeStats, formatShortModel, resolveTurnCardTarget } from './tree.js'

const MIN_SCALE = 0.35
const MAX_SCALE = 1.6

function clamp(min, value, max) {
	return Math.min(max, Math.max(min, value))
}

function CanvasIcon({ kind }) {
	const paths = kind === 'fit'
		? <path d="M3 7V3h4M15 7V3h-4M3 11v4h4M15 11v4h-4" />
		: kind === 'locate'
			? <><circle cx="9" cy="9" r="3.5" /><path d="M9 2v2.5M9 13.5V16M2 9h2.5M13.5 9H16" /></>
			: kind === 'collapse'
				? <><rect x="3" y="3.5" width="12" height="4" rx="1" /><path d="M5 10.5h8M6.5 13.5h5" /></>
				: kind === 'more'
					? <><circle cx="4.5" cy="9" r="1" fill="currentColor" stroke="none" /><circle cx="9" cy="9" r="1" fill="currentColor" stroke="none" /><circle cx="13.5" cy="9" r="1" fill="currentColor" stroke="none" /></>
					: kind === 'close'
						? <path d="m4.5 4.5 9 9M13.5 4.5l-9 9" />
						: kind === 'plus'
							? <path d="M9 4v10M4 9h10" />
							: <path d="M4 9h10" />
	return (
		<svg className="ct-icon" viewBox="0 0 18 18" aria-hidden="true">
			{paths}
		</svg>
	)
}

function StackCard({ item, onExpand, t }) {
	return (
		<button
			type="button"
			className="ct-stackCard"
			data-current-path={item.currentPath ? 'true' : 'false'}
			data-archived={item.allArchived ? 'true' : 'false'}
			style={{
				insetInlineStart: `${String(item.x)}px`,
				insetBlockStart: `${String(item.y)}px`,
				inlineSize: `${String(item.width)}px`,
				blockSize: `${String(item.height)}px`,
			}}
			onClick={onExpand}
			aria-label={t('canvas.expandTurns', { start: String(item.startTurn), end: String(item.endTurn) })}
		>
			<span className="ct-stackHeader">
				<span className="ct-turnRange">
					{t('canvas.turnRange', { start: String(item.startTurn), end: String(item.endTurn) })}
				</span>
				<span className="ct-stackCount">
					{t('canvas.collapsedCount', { count: String(item.count) })}
				</span>
			</span>
			{item.firstPrompt !== '' && (
				<span className="ct-stackPreview">{item.firstPrompt}</span>
			)}
		</button>
	)
}

function TurnCard({
	item,
	currentId,
	archivedSet,
	previewSessionId,
	menuOpen,
	onToggleMenu,
	onCloseMenu,
	onOpenTurn,
	onPreviewArchived,
	onUnarchiveBranch,
	onRenameBranch,
	onToggleDetach,
	t,
}) {
	const [renaming, setRenaming] = useState(false)
	const [draftLabel, setDraftLabel] = useState(item.label ?? '')
	const [busy, setBusy] = useState(false)
	const [menuError, setMenuError] = useState(null)

	useEffect(() => {
		if (!menuOpen) {
			setRenaming(false)
			setDraftLabel(item.label ?? '')
			setMenuError(null)
		}
	}, [menuOpen, item.label])

	const targetSession = resolveTurnCardTarget(item, currentId, archivedSet)
	const isTargetArchived = targetSession !== undefined && archivedSet.has(targetSession)
	const archivedTerminalId = !isTargetArchived
		? (item.archivedTerminalIds ?? []).findLast(id => id !== currentId && archivedSet.has(id))
		: undefined
	const archivedActionSessionId = isTargetArchived ? targetSession : archivedTerminalId
	const hasOtherSessionEnd = !item.currentTerminal
		&& item.children.length > 0
		&& item.terminalSessionIds.some(id => id !== currentId && !archivedSet.has(id))
	const hasArchivedOnlySessionEnd = !item.currentTerminal
		&& item.children.length > 0
		&& !hasOtherSessionEnd
		&& archivedTerminalId !== undefined
	const previewSelected = previewSessionId !== null
		&& isTargetArchived
		&& item.sessionIds.includes(previewSessionId)

	const actionBadge = item.action === 'edit-user'
		? t('badge.editUser')
		: item.action === 'edit-assistant'
			? t('badge.editAssistant')
			: item.action === 'regenerate'
				? t('badge.regenerate')
				: item.action === 'fork'
					? t('badge.fork')
					: null
	const shortModel = formatShortModel(item.model)
	const turnLabel = item.waiting
		? t('canvas.forkPendingTurn')
		: t('tree.turn', { count: String(item.turn) })
	const promptSummary = item.waiting
		? (item.sessionTitle || t('canvas.forkWaitingPrompt'))
		: item.samePromptAsParent
			? t('canvas.samePrompt')
			: (item.userText !== '' ? item.userText : (item.userNonText ? t('message.nonText') : '—'))
	const replySummary = item.waiting
		? t('canvas.forkWaitingBody')
		: item.pending
			? t('canvas.generating')
			: (item.assistantText !== ''
				? item.assistantText
				: (item.assistantNonText ? t('message.nonText') : (item.completed ? '—' : t('canvas.generating'))))
	const openLabel = isTargetArchived
		? (item.waiting
			? t('canvas.openArchivedFork', { text: promptSummary })
			: t('canvas.openArchivedTurn', { turn: String(item.turn), text: item.userText || replySummary }))
		: (item.waiting
			? t('canvas.openFork', { text: promptSummary })
			: t('canvas.openTurn', { turn: String(item.turn), text: item.userText || replySummary }))

	const saveLabel = async nextLabel => {
		setBusy(true)
		setMenuError(null)
		try {
			await onRenameBranch(item.ownerSessionId, nextLabel)
			setRenaming(false)
			onCloseMenu()
		} catch (error) {
			setMenuError(error instanceof Error ? error.message : String(error))
		} finally {
			setBusy(false)
		}
	}

	const toggleDetach = async () => {
		setBusy(true)
		setMenuError(null)
		try {
			await onToggleDetach(item.ownerSessionId, !item.detached)
			onCloseMenu()
		} catch (error) {
			setMenuError(error instanceof Error ? error.message : String(error))
		} finally {
			setBusy(false)
		}
	}

	const unarchiveFromMenu = async () => {
		if (archivedActionSessionId === undefined) return
		setBusy(true)
		setMenuError(null)
		try {
			await onUnarchiveBranch(archivedActionSessionId)
			onCloseMenu()
		} catch (error) {
			setMenuError(error instanceof Error ? error.message : String(error))
		} finally {
			setBusy(false)
		}
	}

	return (
		<article
			className="ct-turnCard"
			data-current-path={item.currentPath ? 'true' : 'false'}
			data-current-terminal={item.currentTerminal ? 'true' : 'false'}
			data-waiting={item.waiting ? 'true' : 'false'}
			data-archived={isTargetArchived ? 'true' : 'false'}
			data-preview-selected={previewSelected ? 'true' : 'false'}
			data-action={item.action ?? undefined}
			data-menu-open={menuOpen ? 'true' : 'false'}
			style={{
				insetInlineStart: `${String(item.x)}px`,
				insetBlockStart: `${String(item.y)}px`,
				inlineSize: `${String(item.width)}px`,
				blockSize: `${String(item.height)}px`,
			}}
		>
			<button
				type="button"
				className="ct-turnCardMain"
				aria-current={item.currentTerminal ? 'page' : undefined}
				aria-label={openLabel}
				onClick={() => {
					if (targetSession === undefined) return
					const targetTurn = item.waiting ? null : item.turn
					if (isTargetArchived) onPreviewArchived(targetSession, targetTurn)
					else onOpenTurn(targetSession, targetTurn)
				}}
			>
				<span className="ct-cardHeader">
					<span className="ct-turnBadge">{turnLabel}</span>
					{isTargetArchived && (
						<span className="ct-chip" data-kind="archived">{t('badge.archived')}</span>
					)}
					{!item.waiting && actionBadge !== null && (
						<span className="ct-chip" data-kind={item.action}>{actionBadge}</span>
					)}
					{shortModel !== null && (
						<span className="ct-chip" data-kind="model" title={item.model}>{shortModel}</span>
					)}
					{hasOtherSessionEnd && (
						<span className="ct-chip" data-kind="session-end">{t('badge.sessionEnd')}</span>
					)}
					{hasArchivedOnlySessionEnd && (
						<span className="ct-chip" data-kind="archived-end">{t('badge.archivedEnd')}</span>
					)}
					{item.currentTerminal && (
						<span className="ct-chip" data-kind="current">{t('badge.current')}</span>
					)}
				</span>

				{(item.label !== null || item.detached) && (
					<span className="ct-cardMetaRow">
						{item.label !== null && (
							<span className="ct-branchLabelPill" title={item.label}>{item.label}</span>
						)}
						{item.detached && (
							<span className="ct-chip" data-kind="detached">{t('badge.detached')}</span>
						)}
					</span>
				)}

				<span className="ct-cardPrompt" data-same={item.samePromptAsParent ? 'true' : 'false'}>
					{promptSummary}
				</span>
				<span className="ct-cardReply" data-pending={item.pending || item.waiting ? 'true' : 'false'}>
					{replySummary}
				</span>
			</button>

			<button
				type="button"
				className="ct-cardMenuBtn"
				aria-label={t('canvas.branchMenu')}
				aria-expanded={menuOpen}
				onClick={event => {
					event.stopPropagation()
					onToggleMenu()
				}}
			>
				<CanvasIcon kind="more" />
			</button>

			{menuOpen && (
				<div
					className="ct-cardPopover"
					role="dialog"
					aria-label={t('canvas.branchMenu')}
					onClick={event => event.stopPropagation()}
					onKeyDown={event => {
						if (event.key === 'Escape') {
							event.stopPropagation()
							onCloseMenu()
						}
					}}
				>
					{renaming ? (
						<form
							className="ct-renameForm"
							onSubmit={event => {
								event.preventDefault()
								void saveLabel(draftLabel)
							}}
						>
							<label className="ct-renameLabel" htmlFor={`ct-rename-${item.id}`}>
								{t('canvas.branchNameLabel')}
							</label>
							<input
								id={`ct-rename-${item.id}`}
								className="ct-renameInput"
								type="text"
								maxLength={80}
								value={draftLabel}
								autoFocus
								disabled={busy}
								onChange={event => setDraftLabel(event.target.value)}
							/>
							<div className="ct-renameActions">
								<button
									type="button"
									className="ct-popoverSecondaryBtn"
									disabled={busy}
									onClick={() => setRenaming(false)}
								>
									{t('editor.cancel')}
								</button>
								{item.label !== null && (
									<button
										type="button"
										className="ct-popoverSecondaryBtn"
										disabled={busy}
										onClick={() => { void saveLabel('') }}
									>
										{t('canvas.clearName')}
									</button>
								)}
								<button
									type="submit"
									className="ct-popoverPrimaryBtn"
									disabled={busy}
								>
									{t('canvas.saveName')}
								</button>
							</div>
						</form>
					) : (
						<div className="ct-popoverMenu">
							{archivedActionSessionId !== undefined && (
								<>
									<button
										type="button"
										className="ct-popoverItem"
										disabled={busy}
										onClick={() => {
											onCloseMenu()
											onPreviewArchived(archivedActionSessionId, item.waiting ? null : item.turn)
										}}
									>
										{t('canvas.viewArchived')}
									</button>
									<button
										type="button"
										className="ct-popoverItem"
										disabled={busy}
										onClick={() => { void unarchiveFromMenu() }}
									>
										{busy ? t('canvas.unarchiving') : t('canvas.unarchiveBranch')}
									</button>
								</>
							)}
							<button
								type="button"
								className="ct-popoverItem"
								disabled={busy}
								onClick={() => {
									setDraftLabel(item.label ?? '')
									setRenaming(true)
								}}
							>
								{item.label !== null ? t('canvas.editBranchName') : t('canvas.nameBranch')}
							</button>
							{item.canDetach && (
								<button
									type="button"
									className="ct-popoverItem"
									disabled={busy}
									onClick={() => { void toggleDetach() }}
								>
									{item.detached ? t('canvas.reattachBranch') : t('canvas.promoteBranch')}
								</button>
							)}
						</div>
					)}
					{menuError !== null && <p className="ct-popoverError" role="alert">{menuError}</p>}
				</div>
			)}
		</article>
	)
}

function ArchivedSessionPreviewDrawer({
	target,
	isArchived,
	escapeDisabled,
	loadSessionPreview,
	onUnarchiveBranch,
	onOpenSession,
	onClose,
	t,
}) {
	const bodyRef = useRef(null)
	const [state, setState] = useState({ sessionId: target.sessionId, status: 'loading', data: null, error: null })
	const [unarchiving, setUnarchiving] = useState(false)
	const [actionError, setActionError] = useState(null)

	useEffect(() => {
		let alive = true
		setActionError(null)
		setState({ sessionId: target.sessionId, status: 'loading', data: null, error: null })
		if (typeof loadSessionPreview !== 'function') {
			setState({ sessionId: target.sessionId, status: 'error', data: null, error: 'preview loader unavailable' })
			return () => { alive = false }
		}
		void loadSessionPreview(target.sessionId).then(result => {
			if (!alive) return
			if (!result?.ok || !result.value) {
				setState({
					sessionId: target.sessionId,
					status: 'error',
					data: null,
					error: result?.error?.message ?? 'unknown error',
				})
				return
			}
			setState({ sessionId: target.sessionId, status: 'ready', data: result.value, error: null })
		}).catch(cause => {
			if (!alive) return
			setState({
				sessionId: target.sessionId,
				status: 'error',
				data: null,
				error: cause instanceof Error ? cause.message : String(cause),
			})
		})
		return () => { alive = false }
	}, [target.sessionId, loadSessionPreview])

	useEffect(() => {
		if (state.status !== 'ready' || state.sessionId !== target.sessionId || !Number.isSafeInteger(target.turn)) return
		const row = bodyRef.current?.querySelector?.(`[data-preview-turn="${String(target.turn)}"]`)
		row?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
	}, [state.status, state.sessionId, target.sessionId, target.turn, target.nonce])

	useEffect(() => {
		if (escapeDisabled || typeof document === 'undefined') return undefined
		const onKeyDown = event => {
			if (event.key === 'Escape') onClose()
		}
		document.addEventListener('keydown', onKeyDown)
		return () => document.removeEventListener('keydown', onKeyDown)
	}, [escapeDisabled, onClose])

	const handleUnarchive = async () => {
		setUnarchiving(true)
		setActionError(null)
		try {
			await onUnarchiveBranch(target.sessionId)
		} catch (cause) {
			setActionError(t('preview.unarchiveError', {
				message: cause instanceof Error ? cause.message : String(cause),
			}))
		} finally {
			setUnarchiving(false)
		}
	}

	const preview = state.sessionId === target.sessionId ? state.data : null
	const heading = preview?.label || preview?.title || t('preview.titleFallback')
	const turns = preview?.turns ?? []

	return (
		<aside
			className="ct-previewDrawer"
			role="region"
			aria-label={heading}
			data-archived={isArchived ? 'true' : 'false'}
			onClick={event => event.stopPropagation()}
		>
			<header className="ct-previewHeader">
				<div className="ct-previewHeadingWrap">
					<h3 className="ct-previewTitle" title={heading}>{heading}</h3>
					<div className="ct-previewMeta">
						<span className="ct-chip" data-kind={isArchived ? 'archived' : 'restored'}>
							{isArchived ? t('preview.readOnlyBadge') : t('preview.restoredBadge')}
						</span>
						{state.status === 'ready' && (
							<span className="ct-previewCount">
								{t('preview.turnCount', { count: String(turns.length) })}
							</span>
						)}
					</div>
				</div>
				<div className="ct-previewHeaderActions">
					{isArchived ? (
						<button
							type="button"
							className="ct-previewActionBtn"
							data-primary="true"
							disabled={unarchiving}
							onClick={() => { void handleUnarchive() }}
						>
							{unarchiving ? t('preview.unarchiving') : t('preview.unarchive')}
						</button>
					) : (
						<button
							type="button"
							className="ct-previewActionBtn"
							data-primary="true"
							onClick={() => {
								onClose()
								onOpenSession(target.sessionId, target.turn)
							}}
						>
							{t('preview.openSession')}
						</button>
					)}
					<button
						type="button"
						className="ct-previewCloseBtn"
						aria-label={t('preview.close')}
						title={t('preview.close')}
						onClick={onClose}
					>
						<CanvasIcon kind="close" />
					</button>
				</div>
			</header>

			{actionError !== null && (
				<p className="ct-previewBannerError" role="alert">{actionError}</p>
			)}

			<div ref={bodyRef} className="ct-previewBody">
				{state.status === 'loading' && (
					<p className="ct-previewState">{t('preview.loading')}</p>
				)}
				{state.status === 'error' && (
					<p className="ct-previewState" data-error="true" role="alert">
						{t('preview.error', { message: state.error })}
					</p>
				)}
				{state.status === 'ready' && turns.length === 0 && (
					<p className="ct-previewState">{t('preview.empty')}</p>
				)}
				{state.status === 'ready' && turns.map(turn => {
					const shortModel = formatShortModel(turn.model)
					return (
						<section
							key={turn.turn}
							className="ct-previewTurn"
							data-preview-turn={String(turn.turn)}
							data-focused={target.turn === turn.turn ? 'true' : 'false'}
						>
							<div className="ct-previewTurnHeader">
								<span className="ct-turnBadge">{t('tree.turn', { count: String(turn.turn) })}</span>
								{shortModel !== null && (
									<span className="ct-chip" data-kind="model" title={turn.model}>{shortModel}</span>
								)}
								{!turn.completed && (
									<span className="ct-chip" data-kind="incomplete">{t('preview.incomplete')}</span>
								)}
							</div>
							<div className="ct-previewMessages">
								{turn.messages.map((message, index) => (
									<div
										key={`${String(turn.turn)}-${message.role}-${String(index)}`}
										className="ct-previewMessage"
										data-role={message.role}
									>
										<div className="ct-previewRole">
											<span>{message.role === 'user' ? t('preview.roleUser') : t('preview.roleAssistant')}</span>
											{message.attachments > 0 && (
												<span className="ct-chip">
													{t('preview.attachments', { count: String(message.attachments) })}
												</span>
											)}
										</div>
										{message.toolCalls.length > 0 && (
											<div className="ct-previewTools">
												{t('preview.toolCalls', { names: message.toolCalls.join(', ') })}
											</div>
										)}
										{message.text !== '' && (
											<div className="ct-previewText">{message.text}</div>
										)}
									</div>
								))}
							</div>
						</section>
					)
				})}
			</div>
		</aside>
	)
}

export function ConversationTreeCanvas({
	sessionId,
	tree,
	status,
	error,
	archivedSessionIds = [],
	initialPreviewTarget = null,
	onOpenTurn,
	loadSessionPreview,
	onUnarchiveBranch,
	onRenameBranch,
	onToggleDetach,
	t,
}) {
	const viewportRef = useRef(null)
	const dragState = useRef(null)
	const initializedRootRef = useRef(null)

	const [collapseLongRuns, setCollapseLongRuns] = useState(true)
	const [expandedStackIds, setExpandedStackIds] = useState(() => new Set())
	const [openMenuCardId, setOpenMenuCardId] = useState(null)
	const [previewTarget, setPreviewTarget] = useState(() => initialPreviewTarget)
	const [transform, setTransform] = useState({ x: 24, y: 56, scale: 1 })
	const [dragging, setDragging] = useState(false)

	const archivedSet = useMemo(
		() => (archivedSessionIds instanceof Set ? archivedSessionIds : new Set(archivedSessionIds ?? [])),
		[archivedSessionIds],
	)

	useEffect(() => {
		if (initialPreviewTarget !== null) setPreviewTarget(initialPreviewTarget)
	}, [initialPreviewTarget])

	const layout = useMemo(
		() => buildCanvasLayout(tree, {
			currentId: sessionId,
			collapseLongRuns,
			expandedStackIds,
			archivedSessionIds: archivedSet,
		}),
		[tree, sessionId, collapseLongRuns, expandedStackIds, archivedSet],
	)
	const stats = useMemo(() => conversationTreeStats(tree), [tree])

	const TOP_RESERVE = 56
	const BOTTOM_RESERVE = 132

	const openArchivedPreview = useCallback((targetSessionId, turn) => {
		setOpenMenuCardId(null)
		setPreviewTarget({
			sessionId: targetSessionId,
			turn: Number.isSafeInteger(turn) ? turn : null,
			nonce: Date.now() + Math.random(),
		})
	}, [])

	const closeArchivedPreview = useCallback(() => {
		setPreviewTarget(null)
	}, [])

	const fitCanvas = useCallback(() => {
		const el = viewportRef.current
		if (!el || layout.items.length === 0) return
		const vw = el.clientWidth || 800
		const vh = el.clientHeight || 600
		const availW = Math.max(240, vw - 32)
		const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE)
		const scale = clamp(MIN_SCALE, Math.min(availW / layout.width, availH / layout.height, 1), 1)
		const x = Math.round((vw - layout.width * scale) / 2)
		const y = Math.round(TOP_RESERVE + Math.max(8, (availH - layout.height * scale) / 2))
		setTransform({ x, y, scale })
	}, [layout])

	const focusCurrent = useCallback(() => {
		const el = viewportRef.current
		if (!el || layout.items.length === 0) return
		const target = layout.items.find(item => item.id === layout.currentItemId) ?? layout.items.at(-1)
		if (!target) return
		const vw = el.clientWidth || 800
		const vh = el.clientHeight || 600
		const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE)
		const scale = clamp(0.75, transform.scale, 1.1)
		const x = Math.round(vw / 2 - (target.x + target.width / 2) * scale)
		const y = Math.round(TOP_RESERVE + availH / 2 - (target.y + target.height / 2) * scale)
		setTransform({ x, y, scale })
	}, [layout, transform.scale])

	useEffect(() => {
		if (!tree || layout.items.length === 0) return
		if (initializedRootRef.current === tree.rootSessionId) return
		initializedRootRef.current = tree.rootSessionId
		setPreviewTarget(prev => (prev !== null && tree.sessionIds.includes(prev.sessionId) ? prev : null))
		const el = viewportRef.current
		if (!el) return
		const vw = el.clientWidth || 800
		const vh = el.clientHeight || 600
		const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE)
		const fitScale = Math.min((vw - 32) / layout.width, availH / layout.height, 1)
		if (fitScale >= 0.6) {
			fitCanvas()
		} else {
			const target = layout.items.find(item => item.id === layout.currentItemId) ?? layout.items.at(-1)
			const scale = 0.88
			setTransform({
				x: Math.round(vw / 2 - (target.x + target.width / 2) * scale),
				y: Math.round(TOP_RESERVE + availH / 2 - (target.y + target.height / 2) * scale),
				scale,
			})
		}
	}, [tree, layout, fitCanvas])

	useEffect(() => {
		if (openMenuCardId === null || typeof document === 'undefined') return undefined
		const close = () => setOpenMenuCardId(null)
		document.addEventListener('click', close)
		return () => document.removeEventListener('click', close)
	}, [openMenuCardId])

	const adjustZoom = delta => {
		const el = viewportRef.current
		setTransform(prev => {
			const nextScale = clamp(MIN_SCALE, Math.round((prev.scale + delta) * 20) / 20, MAX_SCALE)
			if (nextScale === prev.scale || !el) return prev
			const cx = el.clientWidth / 2
			const cy = el.clientHeight / 2
			const ratio = nextScale / prev.scale
			return {
				scale: nextScale,
				x: Math.round(cx - (cx - prev.x) * ratio),
				y: Math.round(cy - (cy - prev.y) * ratio),
			}
		})
	}

	const onWheel = event => {
		if (event.target?.closest?.('.ct-previewDrawer')) return
		const el = viewportRef.current
		if (!el) return
		if (event.ctrlKey || event.metaKey) {
			event.preventDefault()
			const rect = el.getBoundingClientRect()
			const px = event.clientX - rect.left
			const py = event.clientY - rect.top
			const factor = event.deltaY < 0 ? 1.08 : 0.92
			setTransform(prev => {
				const nextScale = clamp(MIN_SCALE, prev.scale * factor, MAX_SCALE)
				const ratio = nextScale / prev.scale
				return {
					scale: nextScale,
					x: px - (px - prev.x) * ratio,
					y: py - (py - prev.y) * ratio,
				}
			})
			return
		}
		setTransform(prev => ({
			...prev,
			x: prev.x - event.deltaX,
			y: prev.y - event.deltaY,
		}))
	}

	const onPointerDown = event => {
		if (event.button !== 0) return
		if (event.target?.closest?.('button, input, form, .ct-cardPopover, .ct-canvasToolbar, .ct-previewDrawer')) return
		setOpenMenuCardId(null)
		dragState.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			originX: transform.x,
			originY: transform.y,
		}
		setDragging(true)
		event.currentTarget.setPointerCapture?.(event.pointerId)
	}

	const onPointerMove = event => {
		const drag = dragState.current
		if (!drag || drag.pointerId !== event.pointerId) return
		setTransform(prev => ({
			...prev,
			x: drag.originX + (event.clientX - drag.startX),
			y: drag.originY + (event.clientY - drag.startY),
		}))
	}

	const stopDrag = event => {
		if (dragState.current?.pointerId === event.pointerId) {
			dragState.current = null
			setDragging(false)
		}
	}

	if (status === 'loading' && !tree) {
		return <div className="ct-page"><div className="ct-empty"><p>{t('tree.loading')}</p></div></div>
	}
	if (status === 'error' && !tree) {
		return <div className="ct-page"><div className="ct-empty"><p>{t('tree.error', { message: error })}</p></div></div>
	}
	if (!tree || tree.children.length === 0) {
		return (
			<div className="ct-page">
				<div className="ct-empty">
					<h2>{t('tree.emptyTitle')}</h2>
					<p>{t('tree.emptyBody')}</p>
				</div>
			</div>
		)
	}

	return (
		<div
			ref={viewportRef}
			className="ct-canvasViewport"
			data-dragging={dragging ? 'true' : 'false'}
			onWheel={onWheel}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={stopDrag}
			onPointerCancel={stopDrag}
		>
			<div className="ct-canvasTopBar">
				<div className="ct-canvasSummary" aria-live="polite">
					<span>{t('tree.sessions', { count: String(stats.sessions) })}</span>
					{stats.forks > 0 && (
						<>
							<span className="ct-summaryDot" aria-hidden="true">·</span>
							<span>{t('tree.forks', { count: String(stats.forks) })}</span>
						</>
					)}
				</div>

				<div className="ct-canvasToolbar" role="toolbar" aria-label={t('canvas.toolbar')}>
					{(layout.collapsibleCount > 0 || expandedStackIds.size > 0) && (
						<button
							type="button"
							className="ct-toolBtn"
							data-active={collapseLongRuns && expandedStackIds.size === 0 ? 'true' : 'false'}
							onClick={() => {
								if (collapseLongRuns && expandedStackIds.size === 0) {
									setCollapseLongRuns(false)
								} else {
									setExpandedStackIds(new Set())
									setCollapseLongRuns(true)
								}
							}}
							title={collapseLongRuns && expandedStackIds.size === 0 ? t('canvas.expandAll') : t('canvas.collapseRuns')}
						>
							<CanvasIcon kind="collapse" />
							<span>{collapseLongRuns && expandedStackIds.size === 0 ? t('canvas.expandAll') : t('canvas.collapseRuns')}</span>
						</button>
					)}
					<button
						type="button"
						className="ct-toolBtn"
						onClick={focusCurrent}
						title={t('canvas.locateCurrent')}
						aria-label={t('canvas.locateCurrent')}
					>
						<CanvasIcon kind="locate" />
					</button>
					<button
						type="button"
						className="ct-toolBtn"
						onClick={fitCanvas}
						title={t('canvas.fitView')}
						aria-label={t('canvas.fitView')}
					>
						<CanvasIcon kind="fit" />
					</button>
					<span className="ct-toolDivider" aria-hidden="true" />
					<button
						type="button"
						className="ct-toolBtn"
						onClick={() => adjustZoom(-0.15)}
						disabled={transform.scale <= MIN_SCALE}
						aria-label={t('canvas.zoomOut')}
					>
						<CanvasIcon kind="minus" />
					</button>
					<span className="ct-zoomReadout">{`${String(Math.round(transform.scale * 100))}%`}</span>
					<button
						type="button"
						className="ct-toolBtn"
						onClick={() => adjustZoom(0.15)}
						disabled={transform.scale >= MAX_SCALE}
						aria-label={t('canvas.zoomIn')}
					>
						<CanvasIcon kind="plus" />
					</button>
				</div>
			</div>

			<div
				className="ct-canvasStage"
				style={{
					inlineSize: `${String(layout.width)}px`,
					blockSize: `${String(layout.height)}px`,
					transform: `translate3d(${String(Math.round(transform.x))}px, ${String(Math.round(transform.y))}px, 0) scale(${String(transform.scale)})`,
				}}
			>
				<svg
					className="ct-canvasEdges"
					width={layout.width}
					height={layout.height}
					viewBox={`0 0 ${String(layout.width)} ${String(layout.height)}`}
					aria-hidden="true"
				>
					{layout.edges.map(edge => (
						<path
							key={edge.id}
							d={edge.d}
							className="ct-canvasEdge"
							data-active={edge.active ? 'true' : 'false'}
							data-waiting={edge.waiting ? 'true' : 'false'}
							data-archived={edge.archived ? 'true' : 'false'}
						/>
					))}
				</svg>

				{layout.items.map(item => (
					item.kind === 'stack' ? (
						<StackCard
							key={item.id}
							item={item}
							t={t}
							onExpand={() => {
								setExpandedStackIds(prev => {
									const next = new Set(prev)
									next.add(item.id)
									return next
								})
							}}
						/>
					) : (
						<TurnCard
							key={item.id}
							item={item}
							currentId={sessionId}
							archivedSet={archivedSet}
							previewSessionId={previewTarget?.sessionId ?? null}
							menuOpen={openMenuCardId === item.id}
							onToggleMenu={() => setOpenMenuCardId(prev => (prev === item.id ? null : item.id))}
							onCloseMenu={() => setOpenMenuCardId(null)}
							onOpenTurn={onOpenTurn}
							onPreviewArchived={openArchivedPreview}
							onUnarchiveBranch={onUnarchiveBranch ?? (async () => {})}
							onRenameBranch={onRenameBranch}
							onToggleDetach={onToggleDetach}
							t={t}
						/>
					)
				))}
			</div>

			{previewTarget !== null && (
				<ArchivedSessionPreviewDrawer
					target={previewTarget}
					isArchived={archivedSet.has(previewTarget.sessionId)}
					escapeDisabled={openMenuCardId !== null}
					loadSessionPreview={loadSessionPreview}
					onUnarchiveBranch={onUnarchiveBranch ?? (async () => {})}
					onOpenSession={onOpenTurn}
					onClose={closeArchivedPreview}
					t={t}
				/>
			)}
		</div>
	)
}
