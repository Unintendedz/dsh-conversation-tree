import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { PendingInputControls, pendingEn, pendingZh, pendingStyles } from './pending-input.jsx'
export { PendingInputControls, findPendingInputSeats } from './pending-input.jsx'
import {
  assistantMessageNodeKey,
  assistantMessageTurn,
  conversationTreeStats,
  findMessageEditSeat,
  findUserActionSeat,
  interruptedTurnActionsDefinition,
  logicalConversationArchiveIds,
  turnAssistantText,
  turnUserNodeKey,
  turnUserText,
} from './tree.js'

export {
  conversationTreeStats,
  interruptedTurnActionsDefinition,
  logicalConversationArchiveIds,
} from './tree.js'

const NS = 'dsh-conversation-tree'

const zh = {
  ...pendingZh,
  'view.tree': '树',
  'tree.title': '对话分支树',
  'tree.description': '共享历史只显示一次；编辑或重新生成会在对应的提问或回答处分叉。',
  'tree.emptyTitle': '暂无可显示的消息树',
  'tree.emptyBody': '这条会话还没有普通对话消息，或属于子代理会话。',
  'tree.loading': '正在读取对话树…',
  'tree.error': '无法读取对话树：{message}',
  'tree.sessions': '{count} 个会话版本',
  'tree.messages': '{count} 条消息',
  'tree.forks': '{count} 个分叉点',
  'tree.open': '打开{role}所在的会话：{text}',
  'tree.turn': '第 {count} 轮',
  'tree.versions': '{count} 个后续版本',
  'message.user': '提问',
  'message.assistant': '回答',
  'message.nonText': '非文本消息',
  'status.current': '当前路径',
  'status.currentBranch': '当前会话',
  'action.regenerate': '重新生成',
  'action.editUser': '编辑提问',
  'action.editAssistant': '编辑回答',
  'action.working': '正在创建分支…',
  'branch.label': '切换此消息的分支',
  'branch.previous': '上一个分支',
  'branch.next': '下一个分支',
  'branch.error': '无法切换分支：{message}',
  'editor.help': '原分支保持不变；保存后会打开新的子分支。',
  'editor.model': '模型',
  'editor.modelLoading': '正在读取可用模型…',
  'editor.modelUnavailable': '没有可用模型',
  'editor.modelError': '无法读取模型：{message}',
  'editor.cancel': '取消',
  'editor.save': '保存为新分支',
  'error.blank': '内容不能为空。',
  'error.branch': '无法创建分支：{message}',
}

const en = {
  ...pendingEn,
  'view.tree': 'Tree',
  'tree.title': 'Conversation branches',
  'tree.description': 'Shared history appears once; edits and regenerations fork at the exact prompt or reply they replace.',
  'tree.emptyTitle': 'No message tree to display',
  'tree.emptyBody': 'This session has no ordinary conversation messages yet, or it belongs to a subagent.',
  'tree.loading': 'Loading conversation tree…',
  'tree.error': 'Could not load the conversation tree: {message}',
  'tree.sessions': '{count} conversation versions',
  'tree.messages': '{count} messages',
  'tree.forks': '{count} fork points',
  'tree.open': 'Open the session containing this {role}: {text}',
  'tree.turn': 'Turn {count}',
  'tree.versions': '{count} next versions',
  'message.user': 'Prompt',
  'message.assistant': 'Reply',
  'message.nonText': 'Non-text message',
  'status.current': 'Current path',
  'status.currentBranch': 'Current conversation',
  'action.regenerate': 'Regenerate',
  'action.editUser': 'Edit prompt',
  'action.editAssistant': 'Edit reply',
  'action.working': 'Creating branch…',
  'branch.label': 'Switch branches for this message',
  'branch.previous': 'Previous branch',
  'branch.next': 'Next branch',
  'branch.error': 'Could not switch branch: {message}',
  'editor.help': 'The original branch stays unchanged; saving opens a new child branch.',
  'editor.model': 'Model',
  'editor.modelLoading': 'Loading available models…',
  'editor.modelUnavailable': 'No models available',
  'editor.modelError': 'Could not load models: {message}',
  'editor.cancel': 'Cancel',
  'editor.save': 'Save as branch',
  'error.blank': 'Content cannot be blank.',
  'error.branch': 'Could not create branch: {message}',
}

const css = `
.ct-page{box-sizing:border-box;min-height:100%;padding:24px clamp(16px,4vw,44px) 48px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-family:var(--dsw-font-family,ui-sans-serif,system-ui,sans-serif)}
.ct-page *{box-sizing:border-box}.ct-hero{max-width:920px;margin:0 auto 22px;padding-bottom:18px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.ct-eyebrow{display:flex;align-items:center;gap:8px;margin:0 0 7px;color:var(--dsw-alias-state-business-primary);font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.ct-title{margin:0;color:var(--dsw-alias-label-primary);font-size:24px;line-height:32px;font-weight:650}.ct-description{max-width:680px;margin:7px 0 0;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}
.ct-stats{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 0;padding:0;list-style:none}.ct-stat{padding:4px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}
.ct-treeWrap{max-width:920px;min-width:0;margin:0 auto;overflow:hidden}.ct-messageTree,.ct-messageChildren{min-width:0;margin:0;padding:0;list-style:none}.ct-messageTree[data-fork=true]{position:relative;padding-left:24px}.ct-messageTree[data-fork=true]:before{position:absolute;top:28px;bottom:28px;left:7px;width:1px;background:var(--dsw-alias-border-l2);content:""}.ct-messageTree[data-fork=true]>.ct-messageItem:before{position:absolute;top:28px;left:-16px;width:16px;height:1px;background:var(--dsw-alias-border-l2);content:""}
.ct-messageItem{position:relative;min-width:0;margin:0 0 8px}.ct-messageChildren{margin-top:8px}.ct-messageChildren[data-fork=false]>.ct-messageItem:before{position:absolute;top:-8px;left:20px;width:1px;height:8px;background:var(--dsw-alias-border-l2);content:""}.ct-messageChildren[data-fork=true]{position:relative;margin-left:18px;padding-left:24px}.ct-messageChildren[data-fork=true]:before{position:absolute;top:-8px;bottom:28px;left:7px;width:1px;background:var(--dsw-alias-border-l2);content:""}.ct-messageChildren[data-fork=true]>.ct-messageItem:before{position:absolute;top:28px;left:-16px;width:16px;height:1px;background:var(--dsw-alias-border-l2);content:""}
.ct-message{display:grid;width:100%;min-width:0;min-height:56px;grid-template-columns:minmax(0,1fr);gap:6px;padding:11px 13px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;color:inherit;background:transparent;text-align:left;cursor:pointer;content-visibility:auto;contain-intrinsic-size:auto 72px;transition:border-color .16s ease,background .16s ease,box-shadow .16s ease}.ct-message:hover{border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-interactive-bg-hover)}.ct-message:focus-visible,.ct-inlineButton:focus-visible,.ct-branchButton:focus-visible,.ct-editorButton:focus-visible,.ct-editorText:focus-visible,.ct-editorSelect:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}.ct-message[data-current-path=true]{background:var(--dsw-alias-bg-module-platform);box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary)}.ct-message[data-current-terminal=true]{border-color:var(--dsw-alias-state-business-primary)}
.ct-messageHeader{display:flex;min-width:0;flex-wrap:wrap;align-items:center;gap:5px 8px}.ct-messageRole{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;font-weight:650}.ct-messageRole[data-role=user]{color:var(--dsw-alias-state-business-primary)}.ct-turn{color:var(--dsw-alias-label-caption);font-size:11px;line-height:18px;font-variant-numeric:tabular-nums}.ct-pill{display:inline-flex;align-items:center;min-height:20px;padding:1px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap}.ct-pill[data-current=true]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}.ct-messageText{display:-webkit-box;min-width:0;overflow:hidden;color:var(--dsw-alias-label-primary);font-size:14px;line-height:21px;overflow-wrap:anywhere;white-space:pre-wrap;-webkit-box-orient:vertical;-webkit-line-clamp:3}.ct-message[data-current-path=false] .ct-messageText{color:var(--dsw-alias-label-secondary)}
.ct-empty{max-width:680px;margin:48px auto;padding:22px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;text-align:center}.ct-empty h2{margin:0 0 6px;font-size:16px}.ct-empty p{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px}
.ct-actions{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:3px 0 5px}.ct-action{display:inline-flex;min-height:30px;align-items:center;gap:5px;padding:4px 8px;border:0;border-radius:6px;color:var(--dsw-alias-label-tertiary);background:transparent;font:inherit;font-size:12px;line-height:18px;cursor:pointer;transition:color .15s ease,background .15s ease}.ct-action:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.ct-action:disabled{opacity:.48;cursor:not-allowed}.ct-icon{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.ct-working{margin-left:4px;color:var(--dsw-alias-label-tertiary);font-size:11px}.ct-error{flex-basis:100%;margin:2px 0 0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.ct-inlineButton,.ct-branchButton{display:inline-flex;width:28px;height:28px;flex:none;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;color:var(--dsw-alias-label-tertiary);background:transparent;font:inherit;cursor:pointer;transition:color .15s ease,background .15s ease}.ct-inlineButton:hover:not(:disabled),.ct-branchButton:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.ct-inlineButton:disabled,.ct-branchButton:disabled{opacity:.38;cursor:not-allowed}.ct-branchNav{order:1;display:inline-flex;height:28px;align-items:center;gap:1px;margin-inline:2px;color:var(--dsw-alias-label-tertiary)}.ct-branchCounter{min-width:34px;text-align:center;font-size:11px;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap}.ct-branchButton{width:24px}.ct-chevron{width:13px;height:13px}.ct-inlineStatus{margin-inline:3px;color:var(--dsw-alias-label-tertiary);font-size:11px;white-space:nowrap}.ct-inlineError{max-width:240px;overflow:hidden;margin-inline:3px;color:var(--dsw-alias-state-error-primary);font-size:11px;text-overflow:ellipsis;white-space:nowrap}
[data-ct-editing=true]>:not(.ct-inlineEditor){display:none!important}.ct-inlineEditor{box-sizing:border-box;width:100%;min-width:0;padding:12px;border:1px solid var(--dsw-alias-border-l2-darkmode-thin,var(--dsw-alias-border-l2));border-radius:14px;color:var(--dsw-alias-label-primary);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base));box-shadow:var(--dsw-shadow-lv1)}.ct-inlineEditor[data-role=user]{width:min(640px,90%);margin-left:auto;border-radius:22px;background:var(--dsw-specific-bubble)}.ct-editorHeader{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 12px;margin-bottom:8px}.ct-editorTitle{color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:650;line-height:18px}.ct-editorHelp{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px}.ct-editorText{display:block;width:100%;min-height:120px;max-height:min(50vh,420px);resize:vertical;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font:inherit;font-size:15px;line-height:23px}.ct-editorFooter{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;margin-top:10px}.ct-editorModel{display:grid;min-width:min(260px,100%);gap:4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}.ct-editorSelect{width:100%;min-height:36px;padding:6px 30px 6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font:inherit;font-size:13px}.ct-editorActions{display:flex;gap:8px;margin-left:auto}.ct-editorButton{min-height:36px;padding:7px 13px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;color:var(--dsw-alias-label-primary);background:transparent;font:inherit;font-size:13px;cursor:pointer}.ct-editorButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.ct-editorButton[data-primary=true]{border-color:var(--dsw-alias-state-business-primary);color:#fff;background:var(--dsw-alias-state-business-primary)}.ct-editorButton[data-primary=true]:hover:not(:disabled){filter:brightness(1.08)}.ct-editorButton:disabled,.ct-editorSelect:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:600px){.ct-page{padding:18px 12px 36px}.ct-title{font-size:20px;line-height:28px}.ct-messageTree[data-fork=true],.ct-messageChildren[data-fork=true]{padding-left:16px}.ct-messageChildren[data-fork=true]{margin-left:8px}.ct-messageTree[data-fork=true]>.ct-messageItem:before,.ct-messageChildren[data-fork=true]>.ct-messageItem:before{left:-8px;width:8px}.ct-message{padding:10px}.ct-inlineButton,.ct-branchButton{width:40px;height:40px}.ct-branchNav{height:40px}.ct-inlineEditor[data-role=user]{width:100%}.ct-editorText{min-height:144px}.ct-editorModel{width:100%}.ct-editorActions{width:100%}.ct-editorButton{min-height:44px;flex:1}}
@media(prefers-reduced-motion:reduce){.ct-message,.ct-inlineButton,.ct-branchButton{transition:none}}
${pendingStyles}
`

function installStyles() {
  if (typeof document === 'undefined') return
  const id = 'dsh-conversation-tree/client.css'
  if (document.querySelector(`style[data-plugin-css="${id}"]`) !== null) return
  const tag = document.createElement('style')
  tag.setAttribute('data-plugin-css', id)
  tag.dataset.plugin = NS
  tag.textContent = css
  document.head.appendChild(tag)
}

installStyles()

function Icon({ kind }) {
  const paths = kind === 'regenerate'
    ? <><path d="M3 7a6 6 0 1 1 1.5 6"/><path d="M3 3v4h4"/></>
    : kind === 'previous'
      ? <path d="m11 4-4 5 4 5"/>
      : kind === 'next'
        ? <path d="m7 4 4 5-4 5"/>
    : kind === 'tree'
      ? <><path d="M8 3v4M4 13v-2a4 4 0 0 1 4-4 4 4 0 0 1 4 4v2"/><rect x="2" y="13" width="4" height="3" rx="1"/><rect x="10" y="13" width="4" height="3" rx="1"/></>
      : <><path d="M3 13.5V16h2.5L14 7.5 11.5 5 3 13.5Z"/><path d="m10.5 6 2.5 2.5"/></>
  return <svg className={kind === 'previous' || kind === 'next' ? 'ct-icon ct-chevron' : 'ct-icon'} viewBox="0 0 18 18" aria-hidden="true">{paths}</svg>
}

function useConversationTree(loadNavigation, sessionId, running) {
  const [state, setState] = useState({ status: 'loading', tree: null, error: null })
  useEffect(() => {
    let current = true
    setState({ status: 'loading', tree: null, error: null })
    void loadNavigation(sessionId).then(result => {
      if (!current) return
      if (!result?.ok) {
        setState({ status: 'error', tree: null, error: resultError(result) })
        return
      }
      setState({ status: 'ready', tree: result.value?.tree ?? null, error: null })
    }).catch(cause => {
      if (current) setState({ status: 'error', tree: null, error: cause instanceof Error ? cause.message : String(cause) })
    })
    return () => { current = false }
  }, [loadNavigation, running, sessionId])
  return state
}

function MessageNode({ node, currentId, openSession, t }) {
  const currentPath = node.sessionIds.includes(currentId)
  const currentTerminal = node.terminalSessionIds.includes(currentId)
  const targetSession = currentPath
    ? currentId
    : node.terminalSessionIds.at(-1) ?? node.sessionIds.at(-1)
  const role = t(node.role === 'user' ? 'message.user' : 'message.assistant')
  const text = node.text === '' ? t('message.nonText') : node.text
  const actionKey = node.action === 'edit-user'
    ? 'action.editUser'
    : node.action === 'edit-assistant'
      ? 'action.editAssistant'
      : node.action === 'regenerate'
        ? 'action.regenerate'
        : null
  return (
    <li className="ct-messageItem">
      <button
        type="button"
        className="ct-message"
        data-current-path={currentPath ? 'true' : 'false'}
        data-current-terminal={currentTerminal ? 'true' : 'false'}
        aria-current={currentTerminal ? 'page' : undefined}
        aria-label={t('tree.open', { role, text })}
        onClick={() => { if (targetSession !== undefined) openSession(targetSession) }}
      >
        <span className="ct-messageHeader">
          <span className="ct-messageRole" data-role={node.role}>{role}</span>
          <span className="ct-turn">{t('tree.turn', { count: String(node.turn) })}</span>
          {actionKey !== null && <span className="ct-pill">{t(actionKey)}</span>}
          {currentTerminal && <span className="ct-pill" data-current="true">{t('status.currentBranch')}</span>}
          {node.children.length > 1 && <span className="ct-pill">{t('tree.versions', { count: String(node.children.length) })}</span>}
        </span>
        <span className="ct-messageText" title={text}>{text}</span>
      </button>
      {node.children.length > 0 && (
        <ol className="ct-messageChildren" data-fork={node.children.length > 1 ? 'true' : 'false'}>
          {node.children.map(child => (
            <MessageNode key={child.id} node={child} currentId={currentId} openSession={openSession} t={t} />
          ))}
        </ol>
      )}
    </li>
  )
}

export function ConversationTreeView({ sessionId, useSession, loadNavigation, openSession, t }) {
  const running = useSession(snapshot => snapshot.running)
  const { status, tree, error } = useConversationTree(loadNavigation, sessionId, running)
  const stats = useMemo(() => conversationTreeStats(tree), [tree])
  if (status !== 'ready' || tree === null || tree.children.length === 0) {
    const failed = status === 'error'
    return (
      <section className="ct-page">
        <div className="ct-empty" role={failed ? 'alert' : 'status'}>
          <h2>{failed ? t('tree.error', { message: error ?? 'unknown error' }) : status === 'loading' ? t('tree.loading') : t('tree.emptyTitle')}</h2>
          {!failed && status === 'ready' && <p>{t('tree.emptyBody')}</p>}
        </div>
      </section>
    )
  }
  return (
    <section className="ct-page" aria-labelledby="ct-tree-title">
      <header className="ct-hero">
        <p className="ct-eyebrow"><Icon kind="tree" />{t('view.tree')}</p>
        <h1 className="ct-title" id="ct-tree-title">{t('tree.title')}</h1>
        <p className="ct-description">{t('tree.description')}</p>
        <ul className="ct-stats" aria-label={t('tree.title')}>
          <li className="ct-stat">{t('tree.sessions', { count: String(stats.sessions) })}</li>
          <li className="ct-stat">{t('tree.messages', { count: String(stats.messages) })}</li>
          <li className="ct-stat">{t('tree.forks', { count: String(stats.forks) })}</li>
        </ul>
      </header>
      <nav className="ct-treeWrap" aria-label={t('tree.title')}>
        <ol className="ct-messageTree" data-fork={tree.children.length > 1 ? 'true' : 'false'}>
          {tree.children.map(child => (
            <MessageNode key={child.id} node={child} currentId={tree.currentId} openSession={openSession} t={t} />
          ))}
        </ol>
      </nav>
    </section>
  )
}

function InlineEditor({ action, initialText, busy, error, directory, onCancel, onSubmit, t }) {
  const [text, setText] = useState(initialText)
  const textarea = useRef(null)
  const userEdit = action === 'edit-user'
  const modelState = useSyncExternalStore(
    listener => directory.store.subscribe(listener),
    () => directory.store.getSnapshot(),
  )
  const [modelTouched, setModelTouched] = useState(false)
  const [selection, setSelection] = useState(() => modelState.current === null
    ? null
    : plainModelSelection(modelState.current))
  const choices = useMemo(() => modelState.groups.flatMap(group => group.models.map(model => ({
    key: JSON.stringify([group.id, model.id]),
    group: group.name,
    label: model.name,
    selection: {
      provider: group.id,
      model: model.id,
      ...(model.reasoning?.defaultEffort === undefined
        ? {}
        : { reasoningEffort: model.reasoning.defaultEffort }),
    },
  }))), [modelState.groups])
  const selectedKey = choices.find(choice => choice.selection.provider === selection?.provider
    && choice.selection.model === selection?.model)?.key ?? ''
  useEffect(() => {
    textarea.current?.focus()
    textarea.current?.setSelectionRange(initialText.length, initialText.length)
  }, [initialText])
  useEffect(() => { void directory.load().catch(() => {}) }, [directory])
  useEffect(() => {
    if (!modelTouched && modelState.current !== null) {
      setSelection(plainModelSelection(modelState.current))
    }
  }, [modelState.current, modelTouched])
  const blank = text.trim() === ''
  const modelStatus = modelState.error !== null
    ? t('editor.modelError', { message: modelState.error })
    : selection === null && modelState.status === 'loading'
      ? t('editor.modelLoading')
      : selection === null
        ? t('editor.modelUnavailable')
        : null
  return (
    <form
      className="ct-inlineEditor"
      data-role={userEdit ? 'user' : 'assistant'}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) {
          event.preventDefault()
          onCancel()
        }
      }}
      onSubmit={event => {
        event.preventDefault()
        if (!busy && !blank && selection !== null) onSubmit(text, selection)
      }}
    >
      <div className="ct-editorHeader">
        <span className="ct-editorTitle">{t(userEdit ? 'action.editUser' : 'action.editAssistant')}</span>
        <span className="ct-editorHelp">{t('editor.help')}</span>
      </div>
      <label>
        <textarea
          ref={textarea}
          className="ct-editorText"
          value={text}
          disabled={busy}
          onChange={event => { setText(event.target.value) }}
          aria-label={t(userEdit ? 'action.editUser' : 'action.editAssistant')}
        />
      </label>
      {blank && <p className="ct-error">{t('error.blank')}</p>}
      {error !== null && <p className="ct-error" role="alert">{error}</p>}
      {modelStatus !== null && <p className="ct-error" role="alert">{modelStatus}</p>}
      <div className="ct-editorFooter">
        <label className="ct-editorModel">
          <span>{t('editor.model')}</span>
          <select
            className="ct-editorSelect"
            value={selectedKey}
            disabled={busy || choices.length === 0}
            onChange={event => {
              const choice = choices.find(item => item.key === event.target.value)
              if (choice === undefined) return
              setModelTouched(true)
              setSelection(choice.selection)
            }}
          >
            {selectedKey === '' && (
              <option value="">
                {selection === null
                  ? t(modelState.status === 'loading' ? 'editor.modelLoading' : 'editor.modelUnavailable')
                  : `${selection.provider} / ${selection.model}`}
              </option>
            )}
            {modelState.groups.map(group => (
              <optgroup key={group.id} label={group.name}>
                {choices.filter(choice => choice.selection.provider === group.id).map(choice => (
                  <option key={choice.key} value={choice.key}>{choice.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="ct-editorActions">
          <button type="button" className="ct-editorButton" disabled={busy} onClick={onCancel}>
            {t('editor.cancel')}
          </button>
          <button
            type="submit"
            className="ct-editorButton"
            data-primary="true"
            disabled={busy || blank || selection === null}
          >
            {t('editor.save')}
          </button>
        </div>
      </div>
    </form>
  )
}

export function selectTurnActions(owner) {
  const turn = owner?.turn
  return turn?.status === 'closed'
    ? { turn: turn.turn }
    : null
}

function resultError(result) {
  return result?.ok === false && typeof result.error?.message === 'string'
    ? result.error.message
    : 'unknown error'
}

function useBranchNavigation(loadNavigation, sessionId, turn, role, running) {
  const [all, setAll] = useState(null)
  useEffect(() => {
    let current = true
    setAll(null)
    if (!Number.isSafeInteger(turn)) return () => { current = false }
    void loadNavigation(sessionId).then(result => {
      if (current && result?.ok) setAll(result.value)
    })
    return () => { current = false }
  }, [loadNavigation, role, running, sessionId, turn])
  return all?.[role]?.[turn] ?? null
}

function useBranchMutation({ sessionId, turn, createBranch, openBranch, t }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const abort = useRef(null)
  useEffect(() => () => { abort.current?.abort() }, [])

  const run = async (action, text, modelSelection, onCreated) => {
    setBusy(true)
    setError(null)
    const controller = new AbortController()
    abort.current = controller
    try {
      const result = await createBranch({
        sessionId,
        action,
        turn,
        ...(text === undefined ? {} : { text }),
        ...(modelSelection === undefined ? {} : { modelSelection }),
      }, controller.signal)
      if (!result?.ok) throw new Error(resultError(result))
      onCreated?.()
      await openBranch(result.value.sessionId)
    } catch (cause) {
      if (controller.signal.aborted) return
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(t('error.branch', { message }))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

function BranchNavigator({ navigation, openBranch, t }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (navigation === null || navigation.ids.length < 2) return null
  const move = async index => {
    setBusy(true)
    setError(null)
    try {
      await openBranch(navigation.ids[index])
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(t('branch.error', { message }))
      setBusy(false)
    }
  }
  return (
    <>
      <nav className="ct-branchNav" aria-label={t('branch.label')}>
        <button
          type="button"
          className="ct-branchButton"
          aria-label={t('branch.previous')}
          title={t('branch.previous')}
          disabled={busy || navigation.index === 0}
          onClick={() => { void move(navigation.index - 1) }}
        >
          <Icon kind="previous" />
        </button>
        <span className="ct-branchCounter" aria-live="polite">
          {navigation.index + 1} / {navigation.ids.length}
        </span>
        <button
          type="button"
          className="ct-branchButton"
          aria-label={t('branch.next')}
          title={t('branch.next')}
          disabled={busy || navigation.index === navigation.ids.length - 1}
          onClick={() => { void move(navigation.index + 1) }}
        >
          <Icon kind="next" />
        </button>
      </nav>
      {error !== null && <span className="ct-inlineError" role="alert" title={error}>{error}</span>}
    </>
  )
}

function EditButton({ kind = 'edit', label, disabled, onClick }) {
  return (
    <button
      type="button"
      className="ct-inlineButton"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon kind={kind} />
    </button>
  )
}

export function UserBranchActions({ matched, sessionId, useSession, useChat, createBranch, loadNavigation, openBranch, getModelDirectory, t }) {
  const turn = matched.turn
  const userText = useChat(chat => turnUserText({ chat }, turn))
  const userNodeKey = useChat(chat => turnUserNodeKey({ chat }, turn))
  const running = useSession(snapshot => snapshot.running)
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, 'user', running)
  const [seat, setSeat] = useState(null)
  const [editorSeat, setEditorSeat] = useState(null)
  const [editing, setEditing] = useState(false)
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t })
  useEffect(() => {
    if (typeof document === 'undefined') return
    setSeat(findUserActionSeat(document, userNodeKey))
    setEditorSeat(findMessageEditSeat(document, userNodeKey))
  }, [userNodeKey])
  useEffect(() => {
    if (!editing || editorSeat === null) return
    editorSeat.setAttribute('data-ct-editing', 'true')
    return () => { editorSeat.removeAttribute('data-ct-editing') }
  }, [editing, editorSeat])

  const controls = seat === null ? null : createPortal((
    <>
      <EditButton
        label={t('action.editUser')}
        disabled={mutation.busy || userText === ''}
        onClick={() => {
          mutation.setError(null)
          setEditing(true)
        }}
      />
      <BranchNavigator navigation={navigation} openBranch={openBranch} t={t} />
      {mutation.busy && <span className="ct-inlineStatus" role="status">{t('action.working')}</span>}
      {mutation.error !== null && !editing && (
        <span className="ct-inlineError" role="alert" title={mutation.error}>{mutation.error}</span>
      )}
    </>
  ), seat)

  return (
    <>
      {controls}
      {editing && editorSeat !== null && createPortal((
        <InlineEditor
          action="edit-user"
          initialText={userText}
          busy={mutation.busy}
          error={mutation.error}
          directory={getModelDirectory(sessionId)}
          onCancel={() => { setEditing(false); mutation.setError(null) }}
          onSubmit={(text, modelSelection) => {
            void mutation.run('edit-user', text, modelSelection, () => { setEditing(false) })
          }}
          t={t}
        />
      ), editorSeat)}
    </>
  )
}

export function InterruptedUserBranchActions({ node, useSession, ...props }) {
  const running = useSession(snapshot => snapshot.running)
  if (running) return null
  return <UserBranchActions matched={{ turn: node.data.turn }} useSession={useSession} {...props} />
}

export function AssistantBranchActions({ messageId, sessionId, useSession, useChat, createBranch, loadNavigation, openBranch, getModelDirectory, t }) {
  const turn = useChat(chat => assistantMessageTurn({ chat }, messageId))
  const assistantNodeKey = useChat(chat => assistantMessageNodeKey({ chat }, messageId))
  const userText = useChat(chat => turnUserText({ chat }, turn))
  const assistantText = useChat(chat => turnAssistantText({ chat }, turn))
  const running = useSession(snapshot => snapshot.running)
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, 'assistant', running)
  const [editorSeat, setEditorSeat] = useState(null)
  const [editing, setEditing] = useState(false)
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t })
  useEffect(() => {
    if (typeof document === 'undefined') return
    setEditorSeat(findMessageEditSeat(document, assistantNodeKey))
  }, [assistantNodeKey])
  useEffect(() => {
    if (!editing || editorSeat === null) return
    editorSeat.setAttribute('data-ct-editing', 'true')
    return () => { editorSeat.removeAttribute('data-ct-editing') }
  }, [editing, editorSeat])

  return (
    <>
      <EditButton
        kind="regenerate"
        label={t('action.regenerate')}
        disabled={mutation.busy || userText === '' || !Number.isSafeInteger(turn)}
        onClick={() => { void mutation.run('regenerate') }}
      />
      <EditButton
        label={t('action.editAssistant')}
        disabled={mutation.busy || assistantText === '' || !Number.isSafeInteger(turn)}
        onClick={() => {
          mutation.setError(null)
          setEditing(true)
        }}
      />
      <BranchNavigator navigation={navigation} openBranch={openBranch} t={t} />
      {mutation.busy && <span className="ct-inlineStatus" role="status">{t('action.working')}</span>}
      {mutation.error !== null && !editing && (
        <span className="ct-inlineError" role="alert" title={mutation.error}>{mutation.error}</span>
      )}
      {editing && editorSeat !== null && createPortal((
        <InlineEditor
          action="edit-assistant"
          initialText={assistantText}
          busy={mutation.busy}
          error={mutation.error}
          directory={getModelDirectory(sessionId)}
          onCancel={() => { setEditing(false); mutation.setError(null) }}
          onSubmit={(text, modelSelection) => {
            void mutation.run('edit-assistant', text, modelSelection, () => { setEditing(false) })
          }}
          t={t}
        />
      ), editorSeat)}
    </>
  )
}

function ChatNavigationGuard({ enterChat, ...props }) {
  useEffect(() => { enterChat() }, [enterChat])
  return <PendingInputControls {...props} />
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

function installLogicalConversationProjection(ctx) {
  const list = ctx.workspaces.list
  const read = list.getSnapshot
  const subscribe = list.subscribe
  const branchOwnership = new Map()
  const requested = new Set()
  const listeners = new Set()
  const controller = new AbortController()
  let ownershipVersion = 0
  let previousVersion = -1
  let previousWorkspace
  let previousSessions
  let projected
  const project = () => {
    const workspace = read.call(list)
    const sessions = ctx.sessions.list.getSnapshot()
    if (workspace === previousWorkspace && sessions === previousSessions && ownershipVersion === previousVersion) return projected
    const archivedSessionIds = logicalConversationArchiveIds(sessions, workspace.archivedSessionIds ?? [], branchOwnership)
    projected = sameIds(archivedSessionIds, workspace.archivedSessionIds ?? [])
      ? workspace : { ...workspace, archivedSessionIds }
    previousWorkspace = workspace
    previousSessions = sessions
    previousVersion = ownershipVersion
    return projected
  }
  const observe = listener => {
    const disposeWorkspaces = subscribe.call(list, listener)
    const disposeSessions = ctx.sessions.list.subscribe(listener)
    listeners.add(listener)
    return () => { disposeWorkspaces(); disposeSessions(); listeners.delete(listener) }
  }
  const resolveOwnership = () => {
    const sessions = ctx.sessions.list.getSnapshot()
    const missing = sessions.ids.filter(id => {
      const row = sessions.byId[id]
      return row?.parentId !== undefined && row.origin !== 'subagent'
        && row.projectionValues?.[NS] === undefined && !requested.has(id)
    })
    for (let offset = 0; offset < missing.length; offset += 64) {
      const sessionIds = missing.slice(offset, offset + 64)
      for (const id of sessionIds) requested.add(id)
      void ctx.connection.rpc.call('/dsh-conversation-tree', 'provenance', { sessionIds }, controller.signal)
        .then(result => {
          if (controller.signal.aborted) return
          if (!result?.ok) throw new Error(resultError(result))
          for (const id of sessionIds) {
            if (typeof result.value?.[id] === 'boolean') branchOwnership.set(id, result.value[id])
            else requested.delete(id)
          }
          ownershipVersion++
          for (const listener of listeners) listener()
        })
        .catch(error => {
          for (const id of sessionIds) requested.delete(id)
          if (!controller.signal.aborted) console.warn('dsh-conversation-tree: branch provenance unavailable', error)
        })
    }
  }
  // Project the read face; the Controller's Host-authoritative model stays intact.
  list.getSnapshot = project
  list.subscribe = observe
  const stopOwnership = ctx.sessions.list.subscribe(resolveOwnership)
  resolveOwnership()
  return () => {
    controller.abort()
    stopOwnership()
    listeners.clear()
    if (list.getSnapshot === project) list.getSnapshot = read
    if (list.subscribe === observe) list.subscribe = subscribe
  }
}

function plainModelSelection(selection) {
  if (typeof selection?.provider !== 'string' || selection.provider === ''
    || typeof selection?.model !== 'string' || selection.model === '') {
    throw new Error('the current session has no valid model selection')
  }
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
  }
}

async function currentModelSelection(ctx, sessionId) {
  const directory = ctx.modelDirectories.directoryFor(sessionId)
  const current = directory.store.getSnapshot().current
  return plainModelSelection(current ?? (await directory.load()).current)
}

export const inject = [
  'slots', 'sessions', 'workspaces', 'locale', 'connection', 'uiConversation', 'modelDirectories',
]

export function apply(ctx) {
  const t = ctx.locale.bind(NS)
  const navigationCache = new Map()
  let pendingChatSession = null
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-conversation-tree: dictionaries')
  ctx.effect(() => installLogicalConversationProjection(ctx), 'dsh-conversation-tree: logical conversations')
  ctx.uiConversation.events.register(interruptedTurnActionsDefinition)
  const openBranch = async sessionId => {
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === undefined) await ctx.sessions.refresh()
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === undefined) {
      throw new Error(`new branch "${sessionId}" is not available in the session list`)
    }
    pendingChatSession = sessionId
    ctx.sessions.open(sessionId)
  }
  const createBranch = async (payload, signal) => {
    const modelSelection = payload.modelSelection === undefined
      ? await currentModelSelection(ctx, payload.sessionId)
      : plainModelSelection(payload.modelSelection)
    const result = await ctx.connection.rpc.call(
      '/dsh-conversation-tree',
      'branch',
      { ...payload, modelSelection },
      signal,
    )
    if (result?.ok) navigationCache.clear()
    return result
  }
  const loadNavigation = sessionId => {
    const cached = navigationCache.get(sessionId)
    if (cached !== undefined) return cached
    const request = ctx.connection.rpc.call('/dsh-conversation-tree', 'navigation', { sessionId })
      .finally(() => {
        if (navigationCache.get(sessionId) === request) navigationCache.delete(sessionId)
      })
    navigationCache.set(sessionId, request)
    return request
  }
  const injectBranch = () => ({
    createBranch,
    loadNavigation,
    openBranch,
    getModelDirectory: sessionId => ctx.modelDirectories.directoryFor(sessionId),
  })
  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'branches',
    order: 20,
    locale: NS,
    label: () => t('view.tree'),
    inject: () => ({ loadNavigation, openSession: sessionId => { ctx.sessions.open(sessionId) } }),
  }, ConversationTreeView))
  ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail',
    locale: NS,
    select: selectTurnActions,
    inject: injectBranch,
  }, UserBranchActions))
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
    name: 'conversation.chat.assistant-actions',
    id: 'branch-actions',
    order: 20,
    locale: NS,
    inject: injectBranch,
  }, AssistantBranchActions))
  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: interruptedTurnActionsDefinition.kind,
    locale: NS,
    inject: injectBranch,
  }, InterruptedUserBranchActions))
  ctx.slots.inject('conversation.session.header.actions', () => {
    const store = ctx.slots.entries('conversation.session').find(entry => entry.store !== undefined)?.store
    if (store === undefined) throw new Error('dsh-conversation-tree could not find the conversation session store')
    return ctx.slots.register({
      name: 'conversation.session.header.actions',
      id: 'branch-chat-navigation',
      locale: NS,
      store,
      inject: (sessionId, actions) => ({
        getPendingSnapshot: () => {
          const scope = ctx.sessions.scope(sessionId)
          return scope === undefined ? undefined : ctx.sessions.sessionOf(scope)?.getSnapshot()
        },
        updatePendingInput: payload => ctx.connection.rpc.call('/dsh-conversation-tree', 'pending-input', payload),
        enterChat: () => {
          if (pendingChatSession !== sessionId) return
          pendingChatSession = null
          actions.setView('chat')
        },
      }),
    }, ChatNavigationGuard)
  })
}
