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
	menuOpen,
	onToggleMenu,
	onCloseMenu,
	onOpenTurn,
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

	const targetSession = resolveTurnCardTarget(item, currentId)
	const hasOtherSessionEnd = !item.currentTerminal
		&& item.children.length > 0
		&& item.terminalSessionIds.some(id => id !== currentId)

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
	const openLabel = item.waiting
		? t('canvas.openFork', { text: promptSummary })
		: t('canvas.openTurn', { turn: String(item.turn), text: item.userText || replySummary })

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

	return (
		<article
			className="ct-turnCard"
			data-current-path={item.currentPath ? 'true' : 'false'}
			data-current-terminal={item.currentTerminal ? 'true' : 'false'}
			data-waiting={item.waiting ? 'true' : 'false'}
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
					if (targetSession !== undefined) onOpenTurn(targetSession, item.waiting ? null : item.turn)
				}}
			>
				<span className="ct-cardHeader">
					<span className="ct-turnBadge">{turnLabel}</span>
					{!item.waiting && actionBadge !== null && (
						<span className="ct-chip" data-kind={item.action}>{actionBadge}</span>
					)}
					{shortModel !== null && (
						<span className="ct-chip" data-kind="model" title={item.model}>{shortModel}</span>
					)}
					{hasOtherSessionEnd && (
						<span className="ct-chip" data-kind="session-end">{t('badge.sessionEnd')}</span>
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

export function ConversationTreeCanvas({
	sessionId,
	tree,
	status,
	error,
	onOpenTurn,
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
	const [transform, setTransform] = useState({ x: 24, y: 56, scale: 1 })
	const [dragging, setDragging] = useState(false)

	const layout = useMemo(
		() => buildCanvasLayout(tree, { currentId: sessionId, collapseLongRuns, expandedStackIds }),
		[tree, sessionId, collapseLongRuns, expandedStackIds],
	)
	const stats = useMemo(() => conversationTreeStats(tree), [tree])

	const TOP_RESERVE = 56
	const BOTTOM_RESERVE = 132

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
		if (openMenuCardId === null) return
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
		if (event.target.closest('button, input, form, .ct-cardPopover, .ct-canvasToolbar')) return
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
							menuOpen={openMenuCardId === item.id}
							onToggleMenu={() => setOpenMenuCardId(prev => (prev === item.id ? null : item.id))}
							onCloseMenu={() => setOpenMenuCardId(null)}
							onOpenTurn={onOpenTurn}
							onRenameBranch={onRenameBranch}
							onToggleDetach={onToggleDetach}
							t={t}
						/>
					)
				))}
			</div>
		</div>
	)
}
