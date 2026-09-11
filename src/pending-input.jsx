import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export const pendingZh = {
  'pending.edit': '修改等待中的消息',
  'pending.remove': '撤销发送',
  'pending.save': '保存',
  'pending.cancel': '取消',
  'pending.busy': '正在更新消息…',
  'pending.gone': '消息已开始处理或已被撤销。草稿仍保留在这里，可复制后另发。',
  'pending.conflict': '消息已在其他页面修改。草稿已保留，请取消后重新编辑。',
  'pending.error': '操作失败：{message}',
}

export const pendingEn = {
  'pending.edit': 'Edit waiting message',
  'pending.remove': 'Withdraw message',
  'pending.save': 'Save',
  'pending.cancel': 'Cancel',
  'pending.busy': 'Updating message…',
  'pending.gone': 'This message has started processing or was withdrawn. Your draft is kept here to copy and send separately.',
  'pending.conflict': 'This message was edited in another client. Your draft is kept; cancel and reopen the editor.',
  'pending.error': 'Operation failed: {message}',
}

export const pendingStyles = `
[data-ct-pending-editing=true]>:last-child{display:none!important}[data-ct-pending-editing=true]>:first-child{box-sizing:border-box;width:min(620px,100%);max-width:100%}[data-ct-pending-editing=true]>:first-child>:not([data-message-attachments]):not(.ct-pendingEditor){display:none!important}.ct-pendingEditor{box-sizing:border-box;width:100%;max-width:100%;padding:10px 16px;border:0;border-radius:22px;background:var(--dsw-specific-bubble);color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px}.ct-pendingEditor textarea{display:block;box-sizing:border-box;width:100%;min-height:66px;max-height:280px;resize:vertical;margin:0;padding:0;border:0;outline:none;box-shadow:none;background:transparent;color:inherit;font:inherit;line-height:inherit}.ct-pendingEditor textarea:disabled{opacity:.65}.ct-pendingFormActions{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px}.ct-pendingFormButton{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:5px 14px;border:0;border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}.ct-pendingFormButton[data-primary=true]{background:var(--dsw-alias-state-business-primary);color:white}.ct-pendingFormButton:hover:not(:disabled){filter:brightness(.96)}.ct-pendingFormButton:disabled{opacity:.45;cursor:default}.ct-pendingFormButton:focus-visible,.ct-pendingAction:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}.ct-pendingIcon{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round}.ct-pendingError{margin:6px 0 0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;white-space:normal;overflow-wrap:anywhere}.ct-pendingOrphan{box-sizing:border-box;width:min(620px,100%);margin:12px 0 12px auto}.ct-pendingSrOnly{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}@media(pointer:coarse){[data-ct-pending-input]>:last-child button{min-width:44px;min-height:44px}.ct-pendingFormButton{min-height:44px}}
`

function inputText(item) {
  return item.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
}

/**
 * DSH 0.1.5 renders admitted steering bubbles in authoritative queue order.
 * Bind only that scoped, complete list; local send echoes are a different surface.
 * Keyed native rows may disappear or move, but must never change message identity.
 */
export function findPendingInputSeats(scope, pending, bindings) {
  if (!scope) return []
  const rows = [...scope.querySelectorAll('[data-pending-steering="true"]:not([data-submission-echo])')]
  if (rows.length !== pending.length) return []
  const seats = []
  for (const [index, row] of rows.entries()) {
    const id = pending[index].id
    const bound = bindings.get(row)
    if (bound !== undefined && bound !== id) return []
    const stack = row.firstElementChild
    const actions = row.lastElementChild
    const nativeButton = actions?.querySelector('button:not([data-ct-pending-action])')
    if (!stack || stack === actions || !nativeButton) return []
    seats.push({ id, row, stack, actions, actionClass: nativeButton.className })
  }
  for (const seat of seats) bindings.set(seat.row, seat.id)
  return seats
}

function PendingIcon({ kind }) {
  return <svg viewBox="0 0 16 16" className="ct-pendingIcon" aria-hidden="true">
    {kind === 'edit'
      ? <><path d="m10 2 4 4-8 8H2v-4l8-8Z" /><path d="m8.5 3.5 4 4" /></>
      : <><path d="M2 4h12M6 4V2h4v2M3.5 4l.6 9.2a1 1 0 0 0 1 .8h5.8a1 1 0 0 0 1-.8l.6-9.2M6.5 6.5v5M9.5 6.5v5" /></>}
  </svg>
}

/** Extend the native waiting bubble without adding a second queue or message view. */
export function PendingInputControls({ sessionId, useSession, getPendingSnapshot, updatePendingInput, t }) {
  const queue = useSession(snapshot => snapshot.queue)
  const ordinary = useSession(snapshot => snapshot.subagent === null)
  const pending = useMemo(() => queue.filter(item => item.placement === 'steering'), [queue])
  const [seats, setSeats] = useState([])
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const inFlight = useRef(false)
  const mount = useRef(null)
  const scope = useRef(null)
  const bindings = useRef(new WeakMap())
  const textarea = useRef(null)
  const activeSeat = editing === null ? undefined : seats.find(seat => seat.id === editing.item.id)
  const missing = editing !== null && !pending.some(item => item.id === editing.item.id)

  useEffect(() => {
    scope.current = mount.current?.closest('[data-slot="main.conversation"]')
    const root = scope.current
    if (!root || !ordinary || pending.length === 0) { setSeats([]); return }
    let frame
    const scan = () => {
      frame = undefined
      const latest = getPendingSnapshot()?.queue.filter(item => item.placement === 'steering') ?? []
      const settled = latest.length === pending.length && latest.every((item, index) => item.id === pending[index].id)
      const next = settled ? findPendingInputSeats(root, pending, bindings.current) : []
      setSeats(previous => previous.length === next.length && previous.every((seat, index) =>
        seat.id === next[index].id && seat.row === next[index].row && seat.actions === next[index].actions)
        ? previous : next)
    }
    scan()
    if (typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => {
      if (frame === undefined) frame = requestAnimationFrame(scan)
    })
    observer.observe(root, { childList: true, subtree: true })
    return () => { observer.disconnect(); if (frame !== undefined) cancelAnimationFrame(frame) }
  }, [queue, ordinary, getPendingSnapshot])

  useEffect(() => {
    for (const seat of seats) seat.row.setAttribute('data-ct-pending-input', seat.id)
    return () => { for (const seat of seats) seat.row.removeAttribute('data-ct-pending-input') }
  }, [seats])
  useEffect(() => {
    if (!activeSeat || missing) return
    activeSeat.row.setAttribute('data-ct-pending-editing', 'true')
    return () => {
      activeSeat.row.removeAttribute('data-ct-pending-editing')
      if (activeSeat.row.isConnected) activeSeat.actions.querySelector('[data-ct-pending-action="edit"]')?.focus()
    }
  }, [activeSeat?.row, missing])
  useEffect(() => { textarea.current?.focus() }, [editing?.item.id, activeSeat?.row, missing])
  const marker = <span ref={mount} data-ct-pending-root="true" hidden />
  if (!ordinary) return marker

  // Recheck both the current host queue and its native DOM seat at the click.
  const currentItem = seat => {
    const latest = getPendingSnapshot()
    if (latest?.subagent !== null) return undefined
    const items = latest.queue.filter(item => item.placement === 'steering')
    const currentSeats = findPendingInputSeats(scope.current, items, bindings.current)
    if (!currentSeats.some(current => current.id === seat.id && current.row === seat.row)) return undefined
    return items.find(item => item.id === seat.id)
  }
  const cancel = () => {
    if (inFlight.current) return
    setEditing(null)
    setError(null)
  }
  const mutate = async (itemId, action, draft) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await updatePendingInput({ sessionId, itemId, action,
        ...(draft === undefined ? {} : { text: draft.text, expectedText: draft.originalText }),
      })
      if (!result?.ok) {
        const code = result?.error?.code
        setError({ id: itemId, message: code === 'queue-item-not-found' ? t('pending.gone')
          : code === 'queue-conflict' ? t('pending.conflict')
            : t('pending.error', { message: result?.error?.message ?? 'Unknown error' }) })
        return
      }
      setEditing(null)
    } catch (cause) {
      setError({ id: itemId, message: t('pending.error', { message: cause instanceof Error ? cause.message : String(cause) }) })
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const editor = editing === null ? null : (
    <form className="ct-pendingEditor" aria-label={t('pending.edit')}
      onSubmit={event => {
        event.preventDefault()
        if (!missing && editing.text.trim() !== '') void mutate(editing.item.id, 'edit', editing)
      }} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); cancel() }
      }}>
      <textarea ref={textarea} aria-label={t('pending.edit')} value={editing.text} disabled={busy}
        onChange={event => { setEditing({ ...editing, text: event.target.value }) }} />
      {(missing || error?.id === editing.item.id) && <p className="ct-pendingError" role="alert">
        {missing ? t('pending.gone') : error.message}
      </p>}
      <div className="ct-pendingFormActions">
        <button type="button" className="ct-pendingFormButton" disabled={busy} onClick={cancel}>{t('pending.cancel')}</button>
        <button type="submit" className="ct-pendingFormButton" data-primary="true"
          disabled={busy || missing || editing.text.trim() === ''}>{t('pending.save')}</button>
      </div>
    </form>
  )
  const orphanTarget = editing?.parent?.isConnected ? editing.parent
    : scope.current?.querySelector?.('[data-slot="conversation.composer.dock"]')
  return <>
    {marker}
    {seats.filter(seat => pending.some(item => item.id === seat.id)).map(seat => createPortal(<>
      <button type="button" className={`${seat.actionClass} ct-pendingAction`} data-ct-pending-action="edit"
        aria-label={t('pending.edit')} title={t('pending.edit')} disabled={busy || editing !== null}
        onClick={() => {
          const item = currentItem(seat)
          if (!item) return
          setError(null)
          setEditing({ item, text: inputText(item), originalText: inputText(item), parent: seat.row.parentElement })
        }}><PendingIcon kind="edit" /></button>
      <button type="button" className={`${seat.actionClass} ct-pendingAction`} data-ct-pending-action="remove"
        aria-label={t('pending.remove')} title={t('pending.remove')} disabled={busy || editing !== null}
        onClick={() => { if (currentItem(seat)) void mutate(seat.id, 'remove') }}><PendingIcon kind="remove" /></button>
      {busy && <span className="ct-pendingSrOnly" role="status">{t('pending.busy')}</span>}
      {error?.id === seat.id && editing === null && <span className="ct-pendingError" role="alert">{error.message}</span>}
    </>, seat.actions, seat.id))}
    {editor !== null && (activeSeat && !missing ? createPortal(editor, activeSeat.stack)
      : orphanTarget ? createPortal(<div className="ct-pendingOrphan">{editor}</div>, orphanTarget) : editor)}
  </>
}
