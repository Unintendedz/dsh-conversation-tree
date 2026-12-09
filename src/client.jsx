import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ConversationTreeCanvas } from './canvas.jsx'
import {
	activeMainSessionId,
	assistantMessageNodeKey,
	assistantMessageTurn,
	branchProjectionKey,
	buildCanvasLayout,
	conversationTreeStats,
	familyHintIds,
	findMessageEditSeat,
	findUserActionSeat,
	formatShortModel,
	interruptedTurnActionsDefinition,
	logicalConversationArchiveIds,
	projectSidebarFamilies,
	turnAssistantText,
	turnUserNodeKey,
	turnUserText,
} from './tree.js'

export {
	buildCanvasLayout,
	conversationTreeStats,
	interruptedTurnActionsDefinition,
	logicalConversationArchiveIds,
	projectSidebarFamilies,
} from './tree.js'

const NS = 'dsh-conversation-tree'

const zh = {
	'view.tree': '树',
	'tree.emptyTitle': '暂无对话轮次',
	'tree.emptyBody': '发送第一条消息后即可在此查看对话树与分支。',
	'tree.loading': '正在读取对话树…',
	'tree.error': '无法读取对话树：{message}',
	'tree.sessions': '{count} 个分支版本',
	'tree.forks': '{count} 处分叉',
	'tree.turn': '第 {count} 轮',
	'message.nonText': '附件消息',
	'action.regenerate': '重新生成',
	'action.regenerateWithModel': '换模型重新生成',
	'action.editUser': '编辑提问',
	'action.editAssistant': '编辑回答',
	'action.working': '正在创建分支…',
	'branch.label': '切换此消息的分支',
	'branch.previous': '上一个分支',
	'branch.next': '下一个分支',
	'branch.error': '无法切换分支：{message}',
	'branch.archivedError': '该分支已归档，请先取消归档后再打开。',
	'badge.editUser': '改提问',
	'badge.editAssistant': '改回复',
	'badge.regenerate': '重跑',
	'badge.fork': '独立分支',
	'badge.edited': '已编辑',
	'badge.current': '当前',
	'badge.detached': '独立侧栏',
	'badge.sessionEnd': '会话终点',
	'badge.archived': '已归档',
	'badge.archivedEnd': '已归档终点',
	'editor.help': '保存为新分支，原对话保持不变',
	'editor.model': '模型',
	'editor.effort': '推理强度',
	'editor.effortDefault': '默认',
	'editor.modelLoading': '正在读取可用模型…',
	'editor.modelUnavailable': '没有可用模型',
	'editor.modelError': '无法读取模型：{message}',
	'editor.cancel': '取消',
	'editor.save': '保存为新分支',
	'error.blank': '内容不能为空。',
	'error.branch': '无法创建分支：{message}',
	'modelMenu.title': '选择模型重跑此轮',
	'canvas.toolbar': '对话树画布工具栏',
	'canvas.turnRange': '第 {start}–{end} 轮',
	'canvas.collapsedCount': '{count} 轮未分叉 · 点击展开',
	'canvas.expandTurns': '展开第 {start} 至 {end} 轮',
	'canvas.collapseRuns': '折叠长段',
	'canvas.expandAll': '展开全部',
	'canvas.locateCurrent': '定位当前分支',
	'canvas.fitView': '适应画布',
	'canvas.zoomIn': '放大画布',
	'canvas.zoomOut': '缩小画布',
	'canvas.samePrompt': '同原提问',
	'canvas.generating': '正在生成…',
	'canvas.forkPendingTurn': '新分支',
	'canvas.forkWaitingPrompt': '新对话分支',
	'canvas.forkWaitingBody': '尚未发送新消息，点击切换继续',
	'canvas.openTurn': '打开第 {turn} 轮：{text}',
	'canvas.openFork': '打开独立分支：{text}',
	'canvas.openArchivedTurn': '只读查看已归档第 {turn} 轮：{text}',
	'canvas.openArchivedFork': '只读查看已归档分支：{text}',
	'canvas.viewArchived': '只读查看已归档对话',
	'canvas.unarchiveBranch': '取消归档',
	'canvas.unarchiving': '正在取消归档…',
	'canvas.branchMenu': '分支操作',
	'canvas.nameBranch': '命名此分支',
	'canvas.editBranchName': '修改分支名称',
	'canvas.branchNameLabel': '分支名称',
	'canvas.saveName': '保存',
	'canvas.clearName': '清除',
	'canvas.promoteBranch': '提升为独立会话（常驻侧栏）',
	'canvas.reattachBranch': '收回对话树（合并侧栏）',
	'preview.titleFallback': '已归档对话',
	'preview.readOnlyBadge': '已归档 · 只读',
	'preview.restoredBadge': '已取消归档',
	'preview.turnCount': '{count} 轮对话',
	'preview.unarchive': '取消归档',
	'preview.unarchiving': '取消归档中…',
	'preview.openSession': '打开会话',
	'preview.close': '关闭只读预览',
	'preview.loading': '正在读取已归档对话…',
	'preview.empty': '此归档会话暂无对话消息。',
	'preview.error': '无法读取已归档对话：{message}',
	'preview.unarchiveError': '取消归档失败：{message}',
	'preview.roleUser': '我',
	'preview.roleAssistant': '助手',
	'preview.attachments': '{count} 个附件',
	'preview.toolCalls': '调用工具：{names}',
	'preview.incomplete': '未完成',
}

const en = {
	'view.tree': 'Tree',
	'tree.emptyTitle': 'No turns yet',
	'tree.emptyBody': 'Send a message to view and branch the conversation tree.',
	'tree.loading': 'Loading conversation tree…',
	'tree.error': 'Could not load conversation tree: {message}',
	'tree.sessions': '{count} versions',
	'tree.forks': '{count} forks',
	'tree.turn': 'Turn {count}',
	'message.nonText': 'Attachment message',
	'action.regenerate': 'Regenerate',
	'action.regenerateWithModel': 'Regenerate with model…',
	'action.editUser': 'Edit prompt',
	'action.editAssistant': 'Edit reply',
	'action.working': 'Creating branch…',
	'branch.label': 'Switch branches for this message',
	'branch.previous': 'Previous branch',
	'branch.next': 'Next branch',
	'branch.error': 'Could not switch branch: {message}',
	'branch.archivedError': 'This branch is archived. Unarchive it before opening.',
	'badge.editUser': 'Edited prompt',
	'badge.editAssistant': 'Edited reply',
	'badge.regenerate': 'Rerun',
	'badge.fork': 'Fork',
	'badge.edited': 'Edited',
	'badge.current': 'Current',
	'badge.detached': 'Standalone',
	'badge.sessionEnd': 'Session end',
	'badge.archived': 'Archived',
	'badge.archivedEnd': 'Archived end',
	'editor.help': 'Saves as a new branch; the original stays intact',
	'editor.model': 'Model',
	'editor.effort': 'Reasoning',
	'editor.effortDefault': 'Default',
	'editor.modelLoading': 'Loading models…',
	'editor.modelUnavailable': 'No models available',
	'editor.modelError': 'Could not load models: {message}',
	'editor.cancel': 'Cancel',
	'editor.save': 'Save as branch',
	'error.blank': 'Content cannot be blank.',
	'error.branch': 'Could not create branch: {message}',
	'modelMenu.title': 'Rerun this turn with model',
	'canvas.toolbar': 'Conversation tree toolbar',
	'canvas.turnRange': 'Turns {start}–{end}',
	'canvas.collapsedCount': '{count} linear turns · Expand',
	'canvas.expandTurns': 'Expand turns {start} to {end}',
	'canvas.collapseRuns': 'Collapse runs',
	'canvas.expandAll': 'Expand all',
	'canvas.locateCurrent': 'Center on current branch',
	'canvas.fitView': 'Fit to view',
	'canvas.zoomIn': 'Zoom in',
	'canvas.zoomOut': 'Zoom out',
	'canvas.samePrompt': 'Same prompt',
	'canvas.generating': 'Generating…',
	'canvas.forkPendingTurn': 'New fork',
	'canvas.forkWaitingPrompt': 'New branched chat',
	'canvas.forkWaitingBody': 'No new messages yet · click to open',
	'canvas.openTurn': 'Open turn {turn}: {text}',
	'canvas.openFork': 'Open forked chat: {text}',
	'canvas.openArchivedTurn': 'View archived turn {turn} (read-only): {text}',
	'canvas.openArchivedFork': 'View archived branch (read-only): {text}',
	'canvas.viewArchived': 'View archived conversation (read-only)',
	'canvas.unarchiveBranch': 'Unarchive',
	'canvas.unarchiving': 'Unarchiving…',
	'canvas.branchMenu': 'Branch actions',
	'canvas.nameBranch': 'Name branch',
	'canvas.editBranchName': 'Rename branch',
	'canvas.branchNameLabel': 'Branch name',
	'canvas.saveName': 'Save',
	'canvas.clearName': 'Clear',
	'canvas.promoteBranch': 'Promote to standalone sidebar session',
	'canvas.reattachBranch': 'Fold back into conversation tree',
	'preview.titleFallback': 'Archived conversation',
	'preview.readOnlyBadge': 'Archived · Read-only',
	'preview.restoredBadge': 'Restored',
	'preview.turnCount': '{count} turns',
	'preview.unarchive': 'Unarchive',
	'preview.unarchiving': 'Unarchiving…',
	'preview.openSession': 'Open in Chat',
	'preview.close': 'Close read-only preview',
	'preview.loading': 'Loading archived conversation…',
	'preview.empty': 'This archived session has no messages.',
	'preview.error': 'Could not load archived conversation: {message}',
	'preview.unarchiveError': 'Could not unarchive session: {message}',
	'preview.roleUser': 'You',
	'preview.roleAssistant': 'Assistant',
	'preview.attachments': '{count} attachment(s)',
	'preview.toolCalls': 'Tools: {names}',
	'preview.incomplete': 'Incomplete',
}

const css = `
.ct-page {
	box-sizing: border-box;
	min-block-size: 100%;
	padding-block: 24px 48px;
	padding-inline: clamp(16px, 4vw, 44px);
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-alias-bg-base);
	font-family: var(--dsw-font-family, ui-sans-serif, system-ui, sans-serif);
}
.ct-page *, .ct-canvasViewport * { box-sizing: border-box; }
.ct-empty {
	max-inline-size: 520px;
	margin-block: 56px;
	margin-inline: auto;
	padding-block: 22px;
	padding-inline: 24px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 12px;
	text-align: center;
}
.ct-empty h2 { margin-block: 0 6px; font-size: 15px; font-weight: 600; }
.ct-empty p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }

/* Turn Canvas */
:has(.ct-canvasViewport) > [data-width-handle] { pointer-events: none; display: none; }
.ct-canvasViewport {
	position: relative;
	z-index: 1;
	inline-size: 100%;
	block-size: 100%;
	min-block-size: 460px;
	overflow: hidden;
	background: var(--dsw-alias-bg-base);
	background-image: radial-gradient(color-mix(in oklch, var(--dsw-alias-border-l2) 70%, transparent) 1px, transparent 1px);
	background-size: 20px 20px;
	cursor: grab;
	user-select: none;
	touch-action: none;
	font-family: var(--dsw-font-family, ui-sans-serif, system-ui, sans-serif);
}
.ct-canvasViewport[data-dragging="true"] { cursor: grabbing; }
.ct-canvasTopBar {
	position: absolute;
	inset-block-start: 12px;
	inset-inline: 16px;
	z-index: 4;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	pointer-events: none;
}
.ct-canvasSummary, .ct-canvasToolbar {
	pointer-events: auto;
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-block-size: 32px;
	padding-block: 3px;
	padding-inline: 10px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 10px;
	background: color-mix(in oklch, var(--dsw-alias-bg-base) 88%, transparent);
	backdrop-filter: blur(8px);
	color: var(--dsw-alias-label-secondary);
	font-size: 12px;
	line-height: 18px;
	font-variant-numeric: tabular-nums;
}
.ct-canvasToolbar { padding-inline: 4px; gap: 2px; }
.ct-summaryDot { color: var(--dsw-alias-label-tertiary); }
.ct-toolDivider {
	inline-size: 1px;
	block-size: 16px;
	margin-inline: 3px;
	background: var(--dsw-alias-border-l2);
}
.ct-zoomReadout {
	min-inline-size: 40px;
	text-align: center;
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
}
.ct-toolBtn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-inline-size: 26px;
	block-size: 26px;
	padding-inline: 6px;
	border: 0;
	border-radius: 7px;
	color: var(--dsw-alias-label-secondary);
	background: transparent;
	font: inherit;
	font-size: 12px;
	cursor: pointer;
}
.ct-toolBtn[data-active="true"] {
	color: var(--dsw-alias-state-business-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 10%, transparent);
}
.ct-toolBtn:disabled { opacity: 0.38; cursor: not-allowed; }

.ct-canvasStage {
	position: absolute;
	inset-block-start: 0;
	inset-inline-start: 0;
	transform-origin: 0 0;
	will-change: transform;
}
.ct-canvasEdges {
	position: absolute;
	inset-block-start: 0;
	inset-inline-start: 0;
	pointer-events: none;
	overflow: visible;
}
.ct-canvasEdge {
	fill: none;
	stroke: var(--dsw-alias-border-l2);
	stroke-width: 1.4;
}
.ct-canvasEdge[data-active="true"] {
	stroke: var(--dsw-alias-state-business-primary);
	stroke-width: 2;
}
.ct-canvasEdge[data-waiting="true"] {
	stroke-dasharray: 4 4;
}
.ct-canvasEdge[data-archived="true"] {
	stroke: color-mix(in oklch, var(--dsw-alias-border-l2) 72%, transparent);
	stroke-dasharray: 5 4;
}

/* Collapsed Trunk / Linear Run Card */
.ct-stackCard {
	position: absolute;
	display: flex;
	flex-direction: column;
	justify-content: center;
	gap: 4px;
	padding-block: 9px;
	padding-inline: 12px;
	border: 1px dashed var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
	border-radius: 12px;
	color: var(--dsw-alias-label-secondary);
	background: var(--dsw-alias-bg-base);
	text-align: start;
	cursor: pointer;
}
.ct-stackCard[data-archived="true"] {
	opacity: 0.78;
	background: color-mix(in oklch, var(--dsw-alias-bg-base) 92%, var(--dsw-alias-border-l2));
}
.ct-stackCard[data-current-path="true"] {
	border-style: solid;
	border-color: color-mix(in oklch, var(--dsw-alias-state-business-primary) 50%, var(--dsw-alias-border-l2));
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 5%, var(--dsw-alias-bg-base));
}
.ct-stackHeader {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}
.ct-turnRange {
	color: var(--dsw-alias-label-primary);
	font-size: 12px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}
.ct-stackCount {
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
}
.ct-stackPreview {
	overflow: clip;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--dsw-alias-label-tertiary);
	font-size: 12px;
	line-height: 16px;
}

/* Turn Card */
.ct-turnCard {
	position: absolute;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 12px;
	background: var(--dsw-alias-bg-base);
	color: var(--dsw-alias-label-primary);
}
.ct-turnCard[data-menu-open="true"] { z-index: 6; }
.ct-turnCard[data-current-path="true"] {
	border-color: color-mix(in oklch, var(--dsw-alias-state-business-primary) 45%, var(--dsw-alias-border-l2));
	background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-base));
}
.ct-turnCard[data-waiting="true"] {
	border-style: dashed;
}
.ct-turnCard[data-archived="true"] {
	border-style: dashed;
	background: color-mix(in oklch, var(--dsw-alias-bg-base) 92%, var(--dsw-alias-border-l2));
	color: var(--dsw-alias-label-secondary);
}
.ct-turnCard[data-preview-selected="true"] {
	border-style: solid;
	border-color: var(--dsw-alias-state-business-primary);
	box-shadow: 0 0 0 2px color-mix(in oklch, var(--dsw-alias-state-business-primary) 22%, transparent);
}
.ct-turnCard[data-current-terminal="true"] {
	border-style: solid;
	border-color: var(--dsw-alias-state-business-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 7%, var(--dsw-alias-bg-base));
}
.ct-turnCardMain {
	display: flex;
	flex-direction: column;
	gap: 4px;
	inline-size: 100%;
	block-size: 100%;
	padding-block: 9px;
	padding-inline: 11px 30px;
	border: 0;
	border-radius: 11px;
	color: inherit;
	background: transparent;
	font: inherit;
	text-align: start;
	cursor: pointer;
	overflow: clip;
}
.ct-cardHeader, .ct-cardMetaRow {
	display: flex;
	align-items: center;
	gap: 5px;
	min-inline-size: 0;
	overflow: clip;
}
.ct-turnBadge {
	flex: none;
	color: var(--dsw-alias-label-secondary);
	font-size: 11px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}
.ct-chip {
	display: inline-flex;
	align-items: center;
	max-inline-size: 112px;
	padding-block: 1px;
	padding-inline: 6px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 999px;
	color: var(--dsw-alias-label-tertiary);
	font-size: 10.5px;
	line-height: 15px;
	white-space: nowrap;
	overflow: clip;
	text-overflow: ellipsis;
}
.ct-chip[data-kind="current"] {
	border-color: var(--dsw-alias-state-business-primary);
	color: var(--dsw-alias-state-business-primary);
}
.ct-chip[data-kind="edit-assistant"],
.ct-chip[data-kind="session-end"] {
	color: var(--dsw-alias-label-secondary);
	background: var(--dsw-alias-interactive-bg-hover);
}
.ct-chip[data-kind="fork"] {
	border-color: color-mix(in oklch, var(--dsw-alias-state-business-primary) 40%, var(--dsw-alias-border-l2));
	color: var(--dsw-alias-state-business-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 8%, transparent);
}
.ct-chip[data-kind="archived"],
.ct-chip[data-kind="archived-end"] {
	border-style: dashed;
	color: var(--dsw-alias-label-secondary);
	background: color-mix(in oklch, var(--dsw-alias-label-tertiary) 10%, transparent);
}
.ct-chip[data-kind="restored"] {
	border-color: color-mix(in oklch, var(--dsw-alias-state-business-primary) 45%, var(--dsw-alias-border-l2));
	color: var(--dsw-alias-state-business-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 10%, transparent);
}
.ct-chip[data-kind="incomplete"] {
	color: var(--dsw-alias-label-tertiary);
	background: color-mix(in oklch, var(--dsw-alias-label-tertiary) 8%, transparent);
}
.ct-branchLabelPill {
	display: inline-flex;
	align-items: center;
	max-inline-size: 150px;
	padding-block: 1px;
	padding-inline: 6px;
	border-radius: 6px;
	color: var(--dsw-alias-state-business-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 12%, transparent);
	font-size: 11px;
	font-weight: 550;
	line-height: 16px;
	white-space: nowrap;
	overflow: clip;
	text-overflow: ellipsis;
}
.ct-cardPrompt {
	overflow: clip;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--dsw-alias-label-primary);
	font-size: 12.5px;
	font-weight: 550;
	line-height: 18px;
}
.ct-cardPrompt[data-same="true"] {
	color: var(--dsw-alias-label-tertiary);
	font-weight: 400;
	font-size: 11.5px;
}
.ct-cardReply {
	display: -webkit-box;
	overflow: clip;
	color: var(--dsw-alias-label-secondary);
	font-size: 12px;
	line-height: 17px;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	overflow-wrap: anywhere;
}
.ct-cardReply[data-pending="true"] {
	color: var(--dsw-alias-label-tertiary);
	font-style: italic;
}

.ct-cardMenuBtn {
	position: absolute;
	inset-block-start: 6px;
	inset-inline-end: 6px;
	z-index: 2;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	inline-size: 24px;
	block-size: 24px;
	padding: 0;
	border: 0;
	border-radius: 6px;
	color: var(--dsw-alias-label-tertiary);
	background: transparent;
	cursor: pointer;
}
.ct-cardPopover {
	position: absolute;
	inset-block-start: 34px;
	inset-inline-end: 6px;
	z-index: 10;
	inline-size: 224px;
	padding: 8px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 10px;
	background: var(--dsw-alias-bg-base);
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
	cursor: default;
}
.ct-popoverMenu { display: flex; flex-direction: column; gap: 2px; }
.ct-popoverItem {
	display: flex;
	align-items: center;
	inline-size: 100%;
	min-block-size: 30px;
	padding-block: 5px;
	padding-inline: 8px;
	border: 0;
	border-radius: 7px;
	color: var(--dsw-alias-label-primary);
	background: transparent;
	font: inherit;
	font-size: 12.5px;
	text-align: start;
	cursor: pointer;
}
.ct-renameForm { display: flex; flex-direction: column; gap: 6px; }
.ct-renameLabel { color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 550; }
.ct-renameInput {
	inline-size: 100%;
	min-block-size: 30px;
	padding-block: 4px;
	padding-inline: 8px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 7px;
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-alias-bg-base);
	font: inherit;
	font-size: 12.5px;
}
.ct-renameActions { display: flex; justify-content: flex-end; gap: 6px; }
.ct-popoverSecondaryBtn, .ct-popoverPrimaryBtn {
	min-block-size: 28px;
	padding-block: 3px;
	padding-inline: 9px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 7px;
	color: var(--dsw-alias-label-primary);
	background: transparent;
	font: inherit;
	font-size: 12px;
	cursor: pointer;
}
.ct-popoverPrimaryBtn {
	border-color: var(--dsw-alias-state-business-primary);
	color: #fff;
	background: var(--dsw-alias-state-business-primary);
}
.ct-popoverError {
	margin-block: 6px 0;
	color: var(--dsw-alias-state-error-primary);
	font-size: 11.5px;
	line-height: 16px;
}

/* Inline Chat Controls & Split Regenerate */
.ct-icon {
	inline-size: 15px;
	block-size: 15px;
	flex: none;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.7;
	stroke-linecap: round;
	stroke-linejoin: round;
}
.ct-chevron { inline-size: 13px; block-size: 13px; }
.ct-caret { inline-size: 11px; block-size: 11px; }

.ct-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-block: 3px 5px; }
.ct-inlineButton, .ct-branchButton {
	position: relative;
	display: inline-flex;
	inline-size: 28px;
	block-size: 28px;
	flex: none;
	align-items: center;
	justify-content: center;
	padding: 0;
	border: 0;
	border-radius: 6px;
	color: var(--dsw-alias-label-tertiary);
	background: transparent;
	font: inherit;
	cursor: pointer;
}
.ct-inlineButton:disabled, .ct-branchButton:disabled { opacity: 0.38; cursor: not-allowed; }

.ct-splitGroup {
	position: relative;
	display: inline-flex;
	align-items: center;
	border-radius: 6px;
}
.ct-splitChevron {
	inline-size: 18px;
	margin-inline-start: -2px;
}
.ct-modelPopover {
	position: absolute;
	inset-block-end: calc(100% + 6px);
	inset-inline-start: 0;
	z-index: 30;
	min-inline-size: 220px;
	max-inline-size: 280px;
	max-block-size: 260px;
	overflow-y: auto;
	padding: 6px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 10px;
	background: var(--dsw-alias-bg-base);
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
}
.ct-modelPopoverTitle {
	padding-block: 3px 5px;
	padding-inline: 8px;
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	font-weight: 550;
}
.ct-modelGroupLabel {
	padding-block: 5px 2px;
	padding-inline: 8px;
	color: var(--dsw-alias-label-tertiary);
	font-size: 10.5px;
	font-weight: 600;
}
.ct-modelOption {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	inline-size: 100%;
	min-block-size: 28px;
	padding-block: 4px;
	padding-inline: 8px;
	border: 0;
	border-radius: 6px;
	color: var(--dsw-alias-label-primary);
	background: transparent;
	font: inherit;
	font-size: 12.5px;
	text-align: start;
	cursor: pointer;
}
.ct-modelOption[data-current="true"] {
	color: var(--dsw-alias-state-business-primary);
	font-weight: 550;
}

.ct-branchNav {
	order: 1;
	display: inline-flex;
	block-size: 28px;
	align-items: center;
	gap: 1px;
	margin-inline: 2px;
	color: var(--dsw-alias-label-tertiary);
}
.ct-branchButton { inline-size: 22px; }
.ct-branchCounter {
	min-inline-size: 32px;
	text-align: center;
	font-size: 11px;
	line-height: 18px;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.ct-versionTag {
	max-inline-size: 118px;
	margin-inline-start: 3px;
	padding-block: 1px;
	padding-inline: 6px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 999px;
	color: var(--dsw-alias-label-secondary);
	font-size: 10.5px;
	line-height: 15px;
	white-space: nowrap;
	overflow: clip;
	text-overflow: ellipsis;
}
.ct-inlineStatus { margin-inline: 4px; color: var(--dsw-alias-label-tertiary); font-size: 11px; white-space: nowrap; }
.ct-inlineError {
	max-inline-size: 240px;
	overflow: clip;
	margin-inline: 4px;
	color: var(--dsw-alias-state-error-primary);
	font-size: 11px;
	text-overflow: ellipsis;
	white-space: nowrap;
}

/* Inline Editor */
[data-ct-editing="true"] > :not(.ct-inlineEditor) { display: none !important; }
.ct-inlineEditor {
	box-sizing: border-box;
	inline-size: 100%;
	min-inline-size: 0;
	padding: 12px;
	border: 1px solid var(--dsw-alias-border-l2-darkmode-thin, var(--dsw-alias-border-l2));
	border-radius: 14px;
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-specific-input-major, var(--dsw-alias-bg-base));
	box-shadow: var(--dsw-shadow-lv1);
}
.ct-inlineEditor[data-role="user"] {
	inline-size: min(640px, 92%);
	margin-inline-start: auto;
	border-radius: 20px;
	background: var(--dsw-specific-bubble, var(--dsw-alias-bg-base));
}
.ct-editorHeader {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	gap: 4px 12px;
	margin-block-end: 8px;
}
.ct-editorTitle { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; line-height: 18px; }
.ct-editorHelp { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 18px; }
.ct-editorText {
	display: block;
	inline-size: 100%;
	min-block-size: 112px;
	max-block-size: min(50vh, 420px);
	resize: vertical;
	padding-block: 10px;
	padding-inline: 12px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 10px;
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-alias-bg-base);
	font: inherit;
	font-size: 14.5px;
	line-height: 22px;
}
.ct-editorFooter {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 10px;
	margin-block-start: 10px;
}
.ct-editorSelectors {
	display: flex;
	flex-wrap: wrap;
	flex: 1 1 auto;
	gap: 8px;
	min-inline-size: 0;
}
.ct-editorModel {
	display: grid;
	flex: 1 1 156px;
	max-inline-size: 210px;
	min-inline-size: 120px;
	gap: 3px;
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	line-height: 16px;
}
.ct-editorModel[data-field="effort"] {
	flex: 0 1 124px;
	min-inline-size: 104px;
}
.ct-editorSelect {
	inline-size: 100%;
	min-block-size: 34px;
	padding-block: 5px;
	padding-inline: 9px 26px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 8px;
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-alias-bg-base);
	font: inherit;
	font-size: 12.5px;
}
.ct-editorActions { display: flex; gap: 8px; margin-inline-start: auto; }
.ct-editorButton {
	min-block-size: 34px;
	padding-block: 6px;
	padding-inline: 13px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 8px;
	color: var(--dsw-alias-label-primary);
	background: transparent;
	font: inherit;
	font-size: 12.5px;
	cursor: pointer;
}
.ct-editorButton[data-primary="true"] {
	border-color: var(--dsw-alias-state-business-primary);
	color: #fff;
	background: var(--dsw-alias-state-business-primary);
}
.ct-editorButton:disabled, .ct-editorSelect:disabled { opacity: 0.5; cursor: not-allowed; }
.ct-error { flex-basis: 100%; margin-block: 4px 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }

[data-ct-highlight="true"] {
	border-radius: 12px;
	outline: 2px solid color-mix(in oklch, var(--dsw-alias-state-business-primary) 55%, transparent);
	outline-offset: 4px;
}

/* Read-only Archived Session Preview Drawer */
.ct-previewDrawer {
	position: absolute;
	inset-block: 56px 16px;
	inset-inline-end: 16px;
	z-index: 8;
	display: flex;
	flex-direction: column;
	inline-size: min(440px, calc(100% - 32px));
	max-block-size: calc(100% - 72px);
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 14px;
	color: var(--dsw-alias-label-primary);
	background: var(--dsw-alias-bg-base);
	box-shadow: 0 12px 32px oklch(0% none 0 / 0.18);
	cursor: default;
	user-select: text;
	overflow: clip;
}
.ct-previewHeader {
	flex: none;
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 10px;
	padding-block: 12px;
	padding-inline: 14px;
	border-block-end: 1px solid var(--dsw-alias-border-l2);
	background: color-mix(in oklch, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-border-l2));
}
.ct-previewHeadingWrap {
	flex: 1 1 auto;
	min-inline-size: 0;
	display: flex;
	flex-direction: column;
	gap: 5px;
}
.ct-previewTitle {
	margin: 0;
	font-size: 13.5px;
	font-weight: 600;
	line-height: 19px;
	white-space: nowrap;
	overflow: clip;
	text-overflow: ellipsis;
}
.ct-previewMeta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.ct-previewCount {
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
}
.ct-previewHeaderActions {
	flex: none;
	display: flex;
	align-items: center;
	gap: 6px;
}
.ct-previewActionBtn {
	min-block-size: 28px;
	padding-block: 4px;
	padding-inline: 10px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 8px;
	color: var(--dsw-alias-label-primary);
	background: transparent;
	font: inherit;
	font-size: 12px;
	font-weight: 500;
	white-space: nowrap;
	cursor: pointer;
}
.ct-previewActionBtn[data-primary="true"] {
	border-color: var(--dsw-alias-state-business-primary);
	color: oklch(100% none 0);
	background: var(--dsw-alias-state-business-primary);
}
.ct-previewActionBtn:disabled { opacity: 0.55; cursor: not-allowed; }
.ct-previewCloseBtn {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	inline-size: 28px;
	block-size: 28px;
	padding: 0;
	border: 0;
	border-radius: 7px;
	color: var(--dsw-alias-label-tertiary);
	background: transparent;
	cursor: pointer;
}
.ct-previewBannerError {
	flex: none;
	margin: 0;
	padding-block: 8px;
	padding-inline: 14px;
	border-block-end: 1px solid var(--dsw-alias-border-l2);
	color: var(--dsw-alias-state-error-primary);
	background: color-mix(in oklch, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-base));
	font-size: 12px;
	line-height: 17px;
}
.ct-previewBody {
	flex: 1 1 auto;
	min-block-size: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
	scrollbar-gutter: stable;
	padding-block: 12px 24px;
	padding-inline: 14px;
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.ct-previewState {
	margin-block: 28px;
	margin-inline: auto;
	color: var(--dsw-alias-label-secondary);
	font-size: 12.5px;
	line-height: 19px;
	text-align: center;
}
.ct-previewState[data-error="true"] {
	color: var(--dsw-alias-state-error-primary);
}
.ct-previewTurn {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-block: 10px;
	padding-inline: 11px;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 11px;
	background: var(--dsw-alias-bg-base);
}
.ct-previewTurn[data-focused="true"] {
	border-color: color-mix(in oklch, var(--dsw-alias-state-business-primary) 55%, var(--dsw-alias-border-l2));
	background: color-mix(in oklch, var(--dsw-alias-state-business-primary) 4%, var(--dsw-alias-bg-base));
}
.ct-previewTurnHeader {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.ct-previewMessages {
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.ct-previewMessage {
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding-block: 8px;
	padding-inline: 10px;
	border-radius: 9px;
}
.ct-previewMessage[data-role="user"] {
	background: var(--dsw-specific-bubble, color-mix(in oklch, var(--dsw-alias-state-business-primary) 7%, var(--dsw-alias-bg-base)));
}
.ct-previewMessage[data-role="assistant"] {
	background: color-mix(in oklch, var(--dsw-alias-border-l2) 28%, var(--dsw-alias-bg-base));
}
.ct-previewRole {
	display: flex;
	align-items: center;
	gap: 6px;
	color: var(--dsw-alias-label-tertiary);
	font-size: 11px;
	font-weight: 600;
}
.ct-previewTools {
	color: var(--dsw-alias-label-tertiary);
	font-size: 11.5px;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.ct-previewText {
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

/* Focus, Hover & Motion (Good CSS) */
:is(.ct-toolBtn, .ct-stackCard, .ct-turnCardMain, .ct-cardMenuBtn, .ct-popoverItem, .ct-popoverSecondaryBtn, .ct-popoverPrimaryBtn, .ct-previewActionBtn, .ct-previewCloseBtn, .ct-inlineButton, .ct-branchButton, .ct-modelOption, .ct-editorButton, .ct-editorText, .ct-editorSelect, .ct-renameInput):focus-visible {
	outline: 2px solid var(--dsw-alias-state-business-primary);
	outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
	.ct-toolBtn:hover:not(:disabled),
	.ct-cardMenuBtn:hover:not(:disabled),
	.ct-popoverItem:hover:not(:disabled),
	.ct-popoverSecondaryBtn:hover:not(:disabled),
	.ct-previewCloseBtn:hover:not(:disabled),
	.ct-previewActionBtn:not([data-primary="true"]):hover:not(:disabled),
	.ct-inlineButton:hover:not(:disabled),
	.ct-branchButton:hover:not(:disabled),
	.ct-modelOption:hover:not(:disabled),
	.ct-editorButton:not([data-primary="true"]):hover:not(:disabled) {
		color: var(--dsw-alias-label-primary);
		background: var(--dsw-alias-interactive-bg-hover);
	}
	.ct-turnCard:hover { border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
	.ct-stackCard:hover { border-color: var(--dsw-alias-state-business-primary); }
	.ct-editorButton[data-primary="true"]:hover:not(:disabled),
	.ct-popoverPrimaryBtn:hover:not(:disabled),
	.ct-previewActionBtn[data-primary="true"]:hover:not(:disabled) {
		filter: brightness(1.06);
	}
}

:is(.ct-toolBtn, .ct-inlineButton, .ct-branchButton, .ct-editorButton, .ct-popoverPrimaryBtn, .ct-popoverSecondaryBtn, .ct-previewActionBtn, .ct-previewCloseBtn):active:not(:disabled) {
	transform: scale(0.97);
}

@media (prefers-reduced-motion: no-preference) {
	:is(.ct-toolBtn, .ct-inlineButton, .ct-branchButton, .ct-editorButton, .ct-previewActionBtn, .ct-previewCloseBtn, .ct-turnCard, .ct-stackCard) {
		transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out, transform 140ms ease-out;
	}
}

@media (hover: none) and (pointer: coarse) {
	.ct-inlineButton, .ct-branchButton { inline-size: 40px; block-size: 40px; }
	.ct-branchNav { block-size: 40px; }
	.ct-cardMenuBtn { inline-size: 36px; block-size: 36px; }
	.ct-previewCloseBtn { inline-size: 36px; block-size: 36px; }
}
`

function installStyles() {
	if (typeof document === 'undefined') return () => {}
	const id = 'dsh-conversation-tree/client.css'
	const existing = document.querySelector(`style[data-plugin-css="${id}"]`)
	if (existing !== null) {
		existing.textContent = css
		return () => {}
	}
	const tag = document.createElement('style')
	tag.setAttribute('data-plugin-css', id)
	tag.dataset.plugin = NS
	tag.textContent = css
	document.head.appendChild(tag)
	return () => { tag.remove() }
}

function Icon({ kind }) {
	const paths = kind === 'regenerate'
		? <><path d="M3 7a6 6 0 1 1 1.5 6" /><path d="M3 3v4h4" /></>
		: kind === 'previous'
			? <path d="m11 4-4 5 4 5" />
			: kind === 'next'
				? <path d="m7 4 4 5-4 5" />
				: kind === 'caret'
					? <path d="m5 7 4 4 4-4" />
					: <><path d="M3 13.5V16h2.5L14 7.5 11.5 5 3 13.5Z" /><path d="m10.5 6 2.5 2.5" /></>
	const cls = kind === 'previous' || kind === 'next'
		? 'ct-icon ct-chevron'
		: kind === 'caret'
			? 'ct-icon ct-caret'
			: 'ct-icon'
	return <svg className={cls} viewBox="0 0 18 18" aria-hidden="true">{paths}</svg>
}

function resultError(result) {
	return result?.error?.message ?? 'unknown error'
}

function modelKey(provider, model) {
	return JSON.stringify([provider, model])
}

function parseModelKey(value) {
	try {
		const parsed = JSON.parse(value)
		return Array.isArray(parsed) && typeof parsed[0] === 'string' && typeof parsed[1] === 'string'
			? { provider: parsed[0], model: parsed[1] }
			: null
	} catch {
		return null
	}
}

function useModelDirectory(getModelDirectory, sessionId, enabled) {
	const directory = useMemo(
		() => (enabled ? getModelDirectory(sessionId) : null),
		[enabled, getModelDirectory, sessionId],
	)
	const subscribe = useCallback(
		listener => (directory === null ? () => {} : directory.store.subscribe(listener)),
		[directory],
	)
	const getSnapshot = useCallback(
		() => (directory === null ? null : directory.store.getSnapshot()),
		[directory],
	)
	const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
	useEffect(() => {
		if (directory !== null && snapshot?.status === 'idle') void directory.load()
	}, [directory, snapshot?.status])
	return snapshot
}

function flattenCatalogGroups(snapshot) {
	const rawGroups = snapshot?.groups ?? snapshot?.catalog ?? []
	const groups = []
	for (const item of rawGroups) {
		const group = item?.kind === 'group' ? item.group : item
		if (!group || !Array.isArray(group.models) || group.models.length === 0) continue
		groups.push({
			providerId: group.id,
			providerName: group.name,
			models: group.models.map(model => ({
				provider: group.id,
				model: model.id,
				label: model.name,
				defaultEffort: model.reasoning?.defaultEffort,
				efforts: model.reasoning?.efforts ?? [],
			})),
		})
	}
	return groups
}

function familySignature(list, sessionId) {
	if (!list?.byId || typeof sessionId !== 'string' || sessionId === '') return ''
	const { ids } = familyHintIds(list, sessionId)
	return ids
		.map(id => {
			const row = list.byId[id]
			return `${id}:${row?.parentId ?? ''}:${row?.running ? '1' : '0'}:${row?.title ?? ''}`
		})
		.join('|')
}

/**
 * Family-scoped SWR store: one RPC populates counters for EVERY session in the
 * conversation family plus the Turn Canvas tree, enabling 0ms switching.
 */
function createFamilyStore(ctx, onMetadataSync) {
	const familyByRoot = new Map()
	const rootBySession = new Map()
	const inflightByRoot = new Map()
	const lastSignatureByRoot = new Map()
	const listeners = new Set()
	let version = 0

	const notify = () => {
		version++
		for (const listener of listeners) listener()
	}

	const rootForSession = sessionId => {
		const known = rootBySession.get(sessionId)
		if (typeof known === 'string' && known !== '') return known
		const list = ctx.sessions?.list?.getSnapshot?.()
		return familyHintIds(list, sessionId).rootId
	}

	const getSessionSnapshot = sessionId => {
		const rootId = rootForSession(sessionId)
		const entry = familyByRoot.get(rootId)
		if (entry === undefined) return null
		const counters = entry.bySession?.[sessionId]
		if (counters === undefined) return null
		return {
			user: counters.user ?? {},
			assistant: counters.assistant ?? {},
			tree: entry.tree ? { ...entry.tree, currentId: sessionId } : null,
			metadata: entry.metadata,
			version,
		}
	}

	const revalidate = async (sessionId, force = false) => {
		if (typeof sessionId !== 'string' || sessionId === '') return null
		const list = ctx.sessions?.list?.getSnapshot?.()
		const hinted = familyHintIds(list, sessionId)
		const lookupRoot = rootBySession.get(sessionId) ?? hinted.rootId
		if (!force && inflightByRoot.has(lookupRoot)) return inflightByRoot.get(lookupRoot)

		const task = ctx.connection.rpc.call('/dsh-conversation-tree', 'navigation', {
			sessionId,
			hintSessionIds: hinted.ids,
		}).then(result => {
			if (result?.ok && result.value) {
				const canonicalRoot = result.value.tree?.rootSessionId ?? lookupRoot
				const prev = familyByRoot.get(canonicalRoot) ?? familyByRoot.get(lookupRoot)
				const bySession = {
					...(prev?.bySession ?? {}),
					...(result.value.bySession ?? {
						[sessionId]: {
							user: result.value.user ?? {},
							assistant: result.value.assistant ?? {},
						},
					}),
				}
				if (canonicalRoot !== lookupRoot) {
					familyByRoot.delete(lookupRoot)
					lastSignatureByRoot.delete(lookupRoot)
				}
				for (const memberId of Object.keys(bySession)) {
					rootBySession.set(memberId, canonicalRoot)
				}
				rootBySession.set(sessionId, canonicalRoot)
				familyByRoot.set(canonicalRoot, {
					bySession,
					tree: result.value.tree ?? null,
					metadata: result.value.metadata ?? { labels: {}, detached: {} },
				})
				const latestList = ctx.sessions?.list?.getSnapshot?.()
				lastSignatureByRoot.set(canonicalRoot, familySignature(latestList, canonicalRoot))
				onMetadataSync?.(result.value.metadata)
				notify()
			}
			return result
		}).finally(() => {
			if (inflightByRoot.get(lookupRoot) === task) inflightByRoot.delete(lookupRoot)
		})

		inflightByRoot.set(lookupRoot, task)
		return task
	}

	const watchSessions = () => ctx.sessions?.list?.subscribe?.(() => {
		if (listeners.size === 0) return
		const list = ctx.sessions?.list?.getSnapshot?.()
		const activeId = activeMainSessionId(list)
		if (activeId === undefined) return
		const knownRoot = rootBySession.get(activeId) ?? familyHintIds(list, activeId).rootId
		if (!familyByRoot.has(knownRoot)) return
		const sig = familySignature(list, activeId)
		if (sig === '' || lastSignatureByRoot.get(knownRoot) === sig) return
		lastSignatureByRoot.set(knownRoot, sig)
		void revalidate(activeId, false)
	}) ?? (() => {})

	return {
		subscribe(listener) {
			listeners.add(listener)
			return () => { listeners.delete(listener) }
		},
		getVersion: () => version,
		getSessionSnapshot,
		revalidate,
		watchSessions,
		clear() {
			familyByRoot.clear()
			rootBySession.clear()
			lastSignatureByRoot.clear()
			notify()
		},
	}
}

function useSwrNavigation(navStore, sessionId, running) {
	const subscribe = useCallback(listener => navStore.subscribe(listener), [navStore])
	const version = useSyncExternalStore(subscribe, navStore.getVersion, navStore.getVersion)
	const cached = useMemo(() => {
		void version
		return navStore.getSessionSnapshot(sessionId)
	}, [navStore, sessionId, version])

	const [fetchState, setFetchState] = useState({ status: 'idle', error: null })

	useEffect(() => {
		let alive = true
		if (cached === null) setFetchState({ status: 'loading', error: null })
		void navStore.revalidate(sessionId, true).then(result => {
			if (!alive) return
			if (!result?.ok) {
				setFetchState({ status: 'error', error: resultError(result) })
				return
			}
			setFetchState({ status: 'ready', error: null })
		}).catch(cause => {
			if (alive) {
				setFetchState({
					status: 'error',
					error: cause instanceof Error ? cause.message : String(cause),
				})
			}
		})
		return () => { alive = false }
	}, [navStore, sessionId, running])

	return {
		user: cached?.user ?? {},
		assistant: cached?.assistant ?? {},
		tree: cached?.tree ?? null,
		status: cached !== null ? 'ready' : fetchState.status,
		error: cached !== null ? null : fetchState.error,
	}
}

function versionBadgeInfo(versions, index, t) {
	if (!Array.isArray(versions) || versions.length < 2) return null
	const current = versions[index]
	if (!current) return null
	if (typeof current.label === 'string' && current.label !== '') {
		return { text: current.label, title: current.label }
	}
	if (current.action === 'edit-assistant') {
		return { text: t('badge.edited'), title: t('badge.editAssistant') }
	}
	const models = new Set(versions.map(v => v.model).filter(Boolean))
	if (models.size > 1 && current.model) {
		return { text: formatShortModel(current.model), title: current.model }
	}
	return null
}

const EMPTY_ARCHIVED_IDS = Object.freeze([])

function useArchivedSessionIds(workspaces, override) {
	const subscribe = useCallback(
		listener => (typeof workspaces?.list?.subscribe === 'function' ? workspaces.list.subscribe(listener) : () => {}),
		[workspaces],
	)
	const getSnapshot = useCallback(
		() => workspaces?.list?.getSnapshot?.()?.archivedSessionIds ?? EMPTY_ARCHIVED_IDS,
		[workspaces],
	)
	const fromStore = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
	return override ?? fromStore
}

function versionTooltip(versions, targetIndex, fallbackLabel, archivedSet, t) {
	const item = versions?.[targetIndex]
	if (!item) return fallbackLabel
	const parts = [fallbackLabel]
	if (item.label) parts.push(item.label)
	else if (item.action === 'edit-assistant') parts.push(t('badge.edited'))
	if (item.model) parts.push(formatShortModel(item.model))
	if (archivedSet?.has(item.sessionId)) parts.push(t('badge.archived'))
	return parts.join(' · ')
}

function BranchCounter({ branch, turn, archivedSet, disabled, openBranch, onError, t }) {
	const [switching, setSwitching] = useState(false)
	if (branch === undefined || branch.ids.length < 2) return null
	const previousId = branch.ids[branch.index - 1]
	const nextId = branch.ids[branch.index + 1]
	const badge = versionBadgeInfo(branch.versions, branch.index, t)

	const go = async targetId => {
		if (targetId === undefined) return
		setSwitching(true)
		onError(null)
		try {
			await openBranch(targetId, { turn })
		} catch (error) {
			onError(t('branch.error', { message: error instanceof Error ? error.message : String(error) }))
		} finally {
			setSwitching(false)
		}
	}

	return (
		<span className="ct-branchNav" role="group" aria-label={t('branch.label')}>
			<button
				type="button"
				className="ct-branchButton"
				disabled={disabled || switching || previousId === undefined}
				aria-label={t('branch.previous')}
				title={versionTooltip(branch.versions, branch.index - 1, t('branch.previous'), archivedSet, t)}
				onClick={() => { void go(previousId) }}
			>
				<Icon kind="previous" />
			</button>
			<span className="ct-branchCounter">
				{`${String(branch.index + 1)} / ${String(branch.ids.length)}`}
			</span>
			<button
				type="button"
				className="ct-branchButton"
				disabled={disabled || switching || nextId === undefined}
				aria-label={t('branch.next')}
				title={versionTooltip(branch.versions, branch.index + 1, t('branch.next'), archivedSet, t)}
				onClick={() => { void go(nextId) }}
			>
				<Icon kind="next" />
			</button>
			{badge !== null && (
				<span className="ct-versionTag" title={badge.title}>{badge.text}</span>
			)}
		</span>
	)
}

function RegenerateSplitControl({
	sessionId,
	disabled,
	getModelDirectory,
	onRegenerate,
	t,
}) {
	const [menuOpen, setMenuOpen] = useState(false)
	const wrapRef = useRef(null)
	const directory = useModelDirectory(getModelDirectory, sessionId, menuOpen)
	const groups = useMemo(() => flattenCatalogGroups(directory), [directory])
	const current = directory?.current

	useEffect(() => {
		if (!menuOpen) return
		const handlePointer = event => {
			if (wrapRef.current && !wrapRef.current.contains(event.target)) {
				setMenuOpen(false)
			}
		}
		const handleKey = event => {
			if (event.key === 'Escape') setMenuOpen(false)
		}
		document.addEventListener('pointerdown', handlePointer)
		document.addEventListener('keydown', handleKey)
		return () => {
			document.removeEventListener('pointerdown', handlePointer)
			document.removeEventListener('keydown', handleKey)
		}
	}, [menuOpen])

	return (
		<span ref={wrapRef} className="ct-splitGroup">
			<button
				type="button"
				className="ct-inlineButton"
				disabled={disabled}
				aria-label={t('action.regenerate')}
				title={t('action.regenerate')}
				onClick={() => onRegenerate(undefined)}
			>
				<Icon kind="regenerate" />
			</button>
			<button
				type="button"
				className="ct-inlineButton ct-splitChevron"
				disabled={disabled}
				aria-label={t('action.regenerateWithModel')}
				aria-expanded={menuOpen}
				title={t('action.regenerateWithModel')}
				onClick={() => setMenuOpen(prev => !prev)}
			>
				<Icon kind="caret" />
			</button>

			{menuOpen && (
				<div className="ct-modelPopover" role="menu" aria-label={t('modelMenu.title')}>
					<div className="ct-modelPopoverTitle">{t('modelMenu.title')}</div>
					{(directory === null || directory.status === 'idle' || directory.status === 'loading') && (
						<div className="ct-modelGroupLabel">{t('editor.modelLoading')}</div>
					)}
					{directory?.status === 'error' && (
						<div className="ct-modelGroupLabel">{t('editor.modelError', { message: directory.error })}</div>
					)}
					{directory?.status === 'ready' && groups.length === 0 && (
						<div className="ct-modelGroupLabel">{t('editor.modelUnavailable')}</div>
					)}
					{groups.map(group => (
						<div key={group.providerId}>
							<div className="ct-modelGroupLabel">{group.providerName}</div>
							{group.models.map(option => {
								const isCurrent = current?.provider === option.provider && current?.model === option.model
								return (
									<button
										key={modelKey(option.provider, option.model)}
										type="button"
										role="menuitem"
										className="ct-modelOption"
										data-current={isCurrent ? 'true' : 'false'}
										onClick={() => {
											setMenuOpen(false)
											onRegenerate({
												provider: option.provider,
												model: option.model,
												...(option.defaultEffort === undefined ? {} : { reasoningEffort: option.defaultEffort }),
											})
										}}
									>
										<span>{option.label}</span>
										{isCurrent && <span aria-hidden="true">✓</span>}
									</button>
								)
							})}
						</div>
					))}
				</div>
			)}
		</span>
	)
}

function InlineMessageEditor({
	sessionId,
	role,
	initialText,
	showModelSelector,
	busy,
	error,
	getModelDirectory,
	onCancel,
	onSubmit,
	t,
}) {
	const [text, setText] = useState(initialText)
	const [selectedKey, setSelectedKey] = useState('')
	const [selectedEffort, setSelectedEffort] = useState('')
	const [localError, setLocalError] = useState(null)

	const directory = useModelDirectory(getModelDirectory, sessionId, showModelSelector)
	const groups = useMemo(() => flattenCatalogGroups(directory), [directory])
	const flatOptions = useMemo(() => groups.flatMap(group => group.models.map(item => ({
		...item,
		fullLabel: `${group.providerName} / ${item.label}`,
	}))), [groups])

	useEffect(() => { setText(initialText) }, [initialText])

	useEffect(() => {
		if (!showModelSelector) return
		const current = directory?.current
		const currentKey = current === null || current === undefined
			? ''
			: modelKey(current.provider, current.model)
		setSelectedKey(previous => {
			if (previous !== '' && flatOptions.some(option => modelKey(option.provider, option.model) === previous)) {
				return previous
			}
			if (currentKey !== '' && flatOptions.some(option => modelKey(option.provider, option.model) === currentKey)) {
				return currentKey
			}
			return flatOptions[0] ? modelKey(flatOptions[0].provider, flatOptions[0].model) : ''
		})
	}, [directory?.current, flatOptions, showModelSelector])

	const chosenOption = useMemo(
		() => flatOptions.find(item => modelKey(item.provider, item.model) === selectedKey) ?? null,
		[flatOptions, selectedKey],
	)

	useEffect(() => {
		if (!chosenOption) {
			setSelectedEffort('')
			return
		}
		const current = directory?.current
		if (current?.provider === chosenOption.provider
			&& current?.model === chosenOption.model
			&& typeof current?.reasoningEffort === 'string') {
			setSelectedEffort(current.reasoningEffort)
		} else {
			setSelectedEffort(chosenOption.defaultEffort ?? '')
		}
	}, [chosenOption, directory?.current])

	useEffect(() => {
		const onKeyDown = event => {
			if (event.key === 'Escape' && !busy) onCancel()
		}
		document.addEventListener('keydown', onKeyDown)
		return () => document.removeEventListener('keydown', onKeyDown)
	}, [busy, onCancel])

	const submit = event => {
		event.preventDefault()
		if (text.trim() === '') {
			setLocalError(t('error.blank'))
			return
		}
		let modelSelection
		if (showModelSelector) {
			const parsed = parseModelKey(selectedKey)
			if (parsed === null || chosenOption === null) {
				setLocalError(t('editor.modelUnavailable'))
				return
			}
			modelSelection = {
				provider: parsed.provider,
				model: parsed.model,
				...(selectedEffort !== '' ? { reasoningEffort: selectedEffort } : {}),
			}
		}
		setLocalError(null)
		onSubmit(text, modelSelection)
	}

	const titleKey = role === 'user' ? 'action.editUser' : 'action.editAssistant'
	const messageError = localError ?? error

	return (
		<form
			className="ct-inlineEditor"
			data-role={role}
			onSubmit={submit}
			onKeyDown={event => {
				if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy) {
					submit(event)
				}
			}}
		>
			<div className="ct-editorHeader">
				<span className="ct-editorTitle">{t(titleKey)}</span>
				<span className="ct-editorHelp">{t('editor.help')}</span>
			</div>
			<textarea
				className="ct-editorText"
				aria-label={t(titleKey)}
				value={text}
				disabled={busy}
				autoFocus
				onChange={event => setText(event.target.value)}
			/>
			<div className="ct-editorFooter">
				{showModelSelector && (
					<div className="ct-editorSelectors">
						<label className="ct-editorModel">
							<span>{t('editor.model')}</span>
							<select
								className="ct-editorSelect"
								value={selectedKey}
								disabled={busy || directory?.status !== 'ready' || flatOptions.length === 0}
								onChange={event => setSelectedKey(event.target.value)}
							>
								{(directory === null || directory.status === 'idle' || directory.status === 'loading') && (
									<option value="">{t('editor.modelLoading')}</option>
								)}
								{directory?.status === 'error' && (
									<option value="">{t('editor.modelError', { message: directory.error })}</option>
								)}
								{directory?.status === 'ready' && flatOptions.length === 0 && (
									<option value="">{t('editor.modelUnavailable')}</option>
								)}
								{groups.map(group => (
									<optgroup key={group.providerId} label={group.providerName}>
										{group.models.map(item => {
											const key = modelKey(item.provider, item.model)
											return <option key={key} value={key}>{item.label}</option>
										})}
									</optgroup>
								))}
							</select>
						</label>

						{chosenOption !== null && chosenOption.efforts.length > 0 && (
							<label className="ct-editorModel" data-field="effort">
								<span>{t('editor.effort')}</span>
								<select
									className="ct-editorSelect"
									value={selectedEffort}
									disabled={busy}
									onChange={event => setSelectedEffort(event.target.value)}
								>
									<option value="">{t('editor.effortDefault')}</option>
									{chosenOption.efforts.map(effort => (
										<option key={effort.id} value={effort.id}>{effort.name}</option>
									))}
								</select>
							</label>
						)}
					</div>
				)}

				<div className="ct-editorActions">
					<button type="button" className="ct-editorButton" disabled={busy} onClick={onCancel}>
						{t('editor.cancel')}
					</button>
					<button
						type="submit"
						className="ct-editorButton"
						data-primary="true"
						disabled={busy || (showModelSelector && (directory?.status !== 'ready' || flatOptions.length === 0))}
					>
						{busy ? t('action.working') : t('editor.save')}
					</button>
				</div>
			</div>
			{messageError !== null && <p className="ct-error" role="alert">{messageError}</p>}
		</form>
	)
}

function useInlineEditorSeat(anchorRef, nodeKey, active) {
	const [seat, setSeat] = useState(null)
	useEffect(() => {
		if (!active) {
			setSeat(null)
			return undefined
		}
		const root = anchorRef.current?.closest('[data-slot="conversation.chat.flow"]') ?? document
		const row = findMessageEditSeat(root, nodeKey)
		if (row === null) {
			setSeat(null)
			return undefined
		}
		row.setAttribute('data-ct-editing', 'true')
		setSeat(row)
		return () => { row.removeAttribute('data-ct-editing') }
	}, [active, anchorRef, nodeKey])
	return seat
}

function useUserActionPortal(anchorRef, nodeKey) {
	const [seat, setSeat] = useState(null)
	useEffect(() => {
		if (nodeKey === undefined) {
			setSeat(null)
			return undefined
		}
		const root = anchorRef.current?.closest('[data-slot="conversation.chat.flow"]') ?? document
		const sync = () => {
			const next = findUserActionSeat(root, nodeKey)
			setSeat(previous => (previous === next ? previous : next))
		}
		sync()
		if (typeof MutationObserver !== 'function' || !(root instanceof Node)) return undefined
		let frame
		const observer = new MutationObserver(() => {
			if (frame !== undefined) return
			frame = requestAnimationFrame(() => {
				frame = undefined
				sync()
			})
		})
		observer.observe(root, { childList: true, subtree: true })
		return () => {
			observer.disconnect()
			if (frame !== undefined) cancelAnimationFrame(frame)
		}
	}, [anchorRef, nodeKey])
	return seat
}

async function runBranchAction({ createBranch, openBranch, payload, setBusy, setError, onSuccess, t }) {
	const controller = new AbortController()
	setBusy(true)
	setError(null)
	try {
		const result = await createBranch(payload, controller.signal)
		if (!result?.ok || typeof result.value?.sessionId !== 'string') {
			setError(t('error.branch', { message: resultError(result) }))
			return
		}
		await openBranch(result.value.sessionId)
		onSuccess?.()
	} catch (cause) {
		setError(t('error.branch', { message: cause instanceof Error ? cause.message : String(cause) }))
	} finally {
		setBusy(false)
	}
}

export function selectTurnActions(owner) {
	const turn = owner?.turn
	return turn?.status === 'closed'
		? { turn: turn.turn }
		: null
}

function useNavigationSource(navStore, loadNavigation, sessionId, running) {
	const fallbackStore = useMemo(() => {
		if (navStore) return navStore
		let snapshot = null
		const listeners = new Set()
		let ver = 0
		return {
			subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
			getVersion: () => ver,
			getSessionSnapshot: () => snapshot,
			async revalidate(id) {
				if (typeof loadNavigation !== 'function') return { ok: true, value: { user: {}, assistant: {}, tree: null } }
				const res = await loadNavigation(id)
				if (res?.ok) {
					snapshot = {
						user: res.value?.user ?? {},
						assistant: res.value?.assistant ?? {},
						tree: res.value?.tree ?? null,
						metadata: res.value?.metadata ?? { labels: {}, detached: {} },
						version: ++ver,
					}
					for (const fn of listeners) fn()
				}
				return res
			},
		}
	}, [navStore, loadNavigation])
	return useSwrNavigation(fallbackStore, sessionId, running)
}

export function UserBranchActions({
	matched,
	turn: rawTurn,
	sessionId,
	useSession,
	useChat,
	createBranch,
	navStore,
	loadNavigation,
	openBranch,
	workspaces,
	archivedSessionIds,
	getModelDirectory,
	t,
}) {
	const turn = matched?.turn
		?? (typeof rawTurn === 'number' ? rawTurn : selectTurnActions({ turn: rawTurn })?.turn)
	const anchorRef = useRef(null)
	const [editing, setEditing] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState(null)

	const running = useSession ? Boolean(useSession(snapshot => snapshot?.running)) : false
	const userText = useChat ? useChat(chat => turnUserText({ chat }, turn)) : ''
	const nodeKey = useChat ? useChat(chat => turnUserNodeKey({ chat }, turn)) : undefined
	const archivedIds = useArchivedSessionIds(workspaces, archivedSessionIds)
	const archivedSet = useMemo(() => new Set(archivedIds), [archivedIds])

	const navigation = useNavigationSource(navStore, loadNavigation, sessionId, running)
	const branch = Number.isSafeInteger(turn) ? navigation.user?.[turn] : undefined
	const actionSeat = useUserActionPortal(anchorRef, nodeKey)
	const editorSeat = useInlineEditorSeat(anchorRef, nodeKey, editing)

	if (!Number.isSafeInteger(turn) || (userText === '' && nodeKey === undefined)) return null

	const submitEdit = (editedText, modelSelection) => runBranchAction({
		createBranch,
		openBranch,
		payload: { sessionId, action: 'edit-user', turn, text: editedText, modelSelection },
		setBusy,
		setError,
		onSuccess: () => setEditing(false),
		t,
	})

	const controls = (
		<>
			<BranchCounter
				branch={branch}
				turn={turn}
				archivedSet={archivedSet}
				disabled={running || busy}
				openBranch={openBranch}
				onError={setError}
				t={t}
			/>
			{userText !== '' && (
				<button
					type="button"
					className="ct-inlineButton"
					disabled={running || busy}
					aria-label={t('action.editUser')}
					title={t('action.editUser')}
					onClick={() => { setError(null); setEditing(true) }}
				>
					<Icon kind="edit" />
				</button>
			)}
			{busy && <span className="ct-inlineStatus" role="status">{t('action.working')}</span>}
			{!editing && error !== null && <span className="ct-inlineError" role="alert">{error}</span>}
		</>
	)

	const editor = editing && (
		<InlineMessageEditor
			sessionId={sessionId}
			role="user"
			initialText={userText}
			showModelSelector={true}
			busy={busy}
			error={error}
			getModelDirectory={getModelDirectory}
			onCancel={() => { if (!busy) { setEditing(false); setError(null) } }}
			onSubmit={submitEdit}
			t={t}
		/>
	)

	return (
		<>
			<span ref={anchorRef} hidden />
			{actionSeat !== null
				? createPortal(controls, actionSeat)
				: <div className="ct-actions">{controls}</div>}
			{editing && (editorSeat !== null ? createPortal(editor, editorSeat) : editor)}
		</>
	)
}

export function InterruptedUserBranchActions({ node, useSession, ...props }) {
	const running = useSession ? Boolean(useSession(snapshot => snapshot?.running)) : false
	if (running) return null
	return <UserBranchActions matched={{ turn: node?.data?.turn }} useSession={useSession} {...props} />
}

export function AssistantBranchActions({
	sessionId,
	messageId,
	useSession,
	useChat,
	createBranch,
	navStore,
	loadNavigation,
	openBranch,
	workspaces,
	archivedSessionIds,
	getModelDirectory,
	t,
}) {
	const anchorRef = useRef(null)
	const turn = useChat ? useChat(chat => assistantMessageTurn({ chat }, messageId)) : undefined
	const assistantNodeKey = useChat ? useChat(chat => assistantMessageNodeKey({ chat }, messageId)) : undefined
	const hasUser = useChat ? useChat(chat => turnUserNodeKey({ chat }, turn) !== undefined || turnUserText({ chat }, turn) !== '') : false
	const assistantText = useChat ? useChat(chat => turnAssistantText({ chat }, turn)) : ''
	const running = useSession ? Boolean(useSession(snapshot => snapshot?.running)) : false
	const archivedIds = useArchivedSessionIds(workspaces, archivedSessionIds)
	const archivedSet = useMemo(() => new Set(archivedIds), [archivedIds])

	const [editing, setEditing] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState(null)

	const navigation = useNavigationSource(navStore, loadNavigation, sessionId, running)
	const editorSeat = useInlineEditorSeat(anchorRef, assistantNodeKey, editing)

	if (!Number.isSafeInteger(turn)) return null
	const branch = navigation.assistant?.[turn]

	const regenerate = modelSelection => runBranchAction({
		createBranch,
		openBranch,
		payload: {
			sessionId,
			action: 'regenerate',
			turn,
			...(modelSelection === undefined ? {} : { modelSelection }),
		},
		setBusy,
		setError,
		t,
	})

	const submitEdit = editedText => runBranchAction({
		createBranch,
		openBranch,
		payload: { sessionId, action: 'edit-assistant', turn, text: editedText },
		setBusy,
		setError,
		onSuccess: () => setEditing(false),
		t,
	})

	const editor = editing && (
		<InlineMessageEditor
			sessionId={sessionId}
			role="assistant"
			initialText={assistantText}
			showModelSelector={false}
			busy={busy}
			error={error}
			getModelDirectory={getModelDirectory}
			onCancel={() => { if (!busy) { setEditing(false); setError(null) } }}
			onSubmit={submitEdit}
			t={t}
		/>
	)

	return (
		<>
			<span ref={anchorRef} hidden />
			<BranchCounter
				branch={branch}
				turn={turn}
				archivedSet={archivedSet}
				disabled={running || busy}
				openBranch={openBranch}
				onError={setError}
				t={t}
			/>
			{hasUser && (
				<RegenerateSplitControl
					sessionId={sessionId}
					disabled={running || busy}
					getModelDirectory={getModelDirectory}
					onRegenerate={modelSelection => { void regenerate(modelSelection) }}
					t={t}
				/>
			)}
			{assistantText !== '' && (
				<button
					type="button"
					className="ct-inlineButton"
					disabled={running || busy}
					aria-label={t('action.editAssistant')}
					title={t('action.editAssistant')}
					onClick={() => { setError(null); setEditing(true) }}
				>
					<Icon kind="edit" />
				</button>
			)}
			{busy && <span className="ct-inlineStatus" role="status">{t('action.working')}</span>}
			{!editing && error !== null && <span className="ct-inlineError" role="alert">{error}</span>}
			{editing && (editorSeat !== null ? createPortal(editor, editorSeat) : editor)}
		</>
	)
}

export function ConversationTreeView({
	sessionId,
	useSession,
	navStore,
	loadNavigation,
	workspaces,
	archivedSessionIds,
	previewRequestStore,
	openTurnFromCanvas,
	openSession,
	loadSessionPreview,
	unarchiveBranch,
	renameBranch,
	toggleDetachBranch,
	t,
}) {
	const running = useSession ? Boolean(useSession(snapshot => snapshot?.running)) : false
	const { status, tree, error } = useNavigationSource(navStore, loadNavigation, sessionId, running)
	const effectiveArchivedIds = useArchivedSessionIds(workspaces, archivedSessionIds)
	const [initialPreviewTarget, setInitialPreviewTarget] = useState(
		() => previewRequestStore?.consume?.() ?? null,
	)

	useEffect(() => {
		if (typeof previewRequestStore?.subscribe !== 'function') return undefined
		const take = () => {
			const next = previewRequestStore.consume?.() ?? null
			if (next !== null) setInitialPreviewTarget(next)
		}
		take()
		return previewRequestStore.subscribe(take)
	}, [previewRequestStore])

	const handleOpenTurn = openTurnFromCanvas ?? ((targetId) => openSession?.(targetId))
	return (
		<ConversationTreeCanvas
			sessionId={sessionId}
			tree={tree}
			status={status}
			error={error}
			archivedSessionIds={effectiveArchivedIds}
			initialPreviewTarget={initialPreviewTarget}
			onOpenTurn={handleOpenTurn}
			loadSessionPreview={loadSessionPreview}
			onUnarchiveBranch={unarchiveBranch ?? (async () => {})}
			onRenameBranch={renameBranch ?? (async () => {})}
			onToggleDetach={toggleDetachBranch ?? (async () => {})}
			t={t}
		/>
	)
}

function highlightTurnRow(turn) {
	if (typeof document === 'undefined' || !Number.isSafeInteger(turn)) return false
	const target = document.querySelector(`[data-chat-turn="${String(turn)}"]`)
	if (!target) return false
	target.scrollIntoView({ behavior: 'smooth', block: 'center' })
	target.setAttribute('data-ct-highlight', 'true')
	setTimeout(() => { target.removeAttribute('data-ct-highlight') }, 900)
	return true
}

function ChatNavigationGuard({ sessionId, enterChat, consumePendingScroll }) {
	useEffect(() => {
		enterChat()
		const turn = consumePendingScroll(sessionId)
		if (turn === null) return undefined
		if (highlightTurnRow(turn)) return undefined
		let attempts = 0
		const timer = setInterval(() => {
			attempts++
			if (highlightTurnRow(turn) || attempts >= 12) clearInterval(timer)
		}, 80)
		return () => clearInterval(timer)
	}, [consumePendingScroll, enterChat, sessionId])
	return null
}

/**
 * Decorate `sidebar.workspaces` in place so plugin branches fold into one row per
 * conversation family without touching host `archivedSessionIds`, composing cleanly
 * with `dsh-ui-enhancements` and supporting projectless sessions.
 */
function installSidebarFamilyMerger(ctx, metadataSignal) {
	const slots = ctx.slots
	if (typeof slots?.inject !== 'function' || typeof slots?.entries !== 'function') return () => {}

	const controller = new AbortController()
	const branchOwnership = new Map()
	const requested = new Set()
	const rememberedTargets = new Map()
	const metaListeners = new Set()
	let detachedMap = {}
	let labelsMap = {}
	let ownershipVersion = 0

	const bump = () => {
		ownershipVersion++
		for (const listener of metaListeners) listener()
	}

	const stopMetaSync = metadataSignal.subscribe(nextMeta => {
		const nextDetached = nextMeta?.detached ?? {}
		const nextLabels = nextMeta?.labels ?? {}
		if (JSON.stringify(nextDetached) !== JSON.stringify(detachedMap)
			|| JSON.stringify(nextLabels) !== JSON.stringify(labelsMap)) {
			detachedMap = nextDetached
			labelsMap = nextLabels
			bump()
		}
	})

	const resolveOwnership = () => {
		const sessions = ctx.sessions?.list?.getSnapshot?.()
		if (!sessions) return
		const current = activeMainSessionId(sessions)
		if (current !== undefined) {
			const { rootId } = familyHintIds(sessions, current)
			rememberedTargets.set(rootId, current)
		}

		const missing = (sessions.ids ?? []).filter(id => {
			const row = sessions.byId?.[id]
			return row?.parentId !== undefined
				&& row.origin !== 'subagent'
				&& row.projectionValues?.[branchProjectionKey] === undefined
				&& !requested.has(id)
		})

		for (let offset = 0; offset < missing.length; offset += 64) {
			const sessionIds = missing.slice(offset, offset + 64)
			for (const id of sessionIds) requested.add(id)
			void ctx.connection.rpc.call('/dsh-conversation-tree', 'provenance', { sessionIds }, controller.signal)
				.then(result => {
					if (controller.signal.aborted || !result?.ok) {
						for (const id of sessionIds) requested.delete(id)
						return
					}
					for (const id of sessionIds) {
						if (typeof result.value?.[id] === 'boolean') branchOwnership.set(id, result.value[id])
						else requested.delete(id)
					}
					if (result.value?.__metadata?.detached) {
						detachedMap = result.value.__metadata.detached
					}
					if (result.value?.__metadata?.labels) {
						labelsMap = result.value.__metadata.labels
					}
					bump()
				})
				.catch(() => {
					for (const id of sessionIds) requested.delete(id)
				})
		}
	}

	const stopSessionsWatch = ctx.sessions?.list?.subscribe?.(resolveOwnership) ?? (() => {})
	resolveOwnership()

	const disposeSlot = slots.inject('sidebar.workspaces', () => {
		const entry = slots.entries('sidebar.workspaces').find(item => item.options?.registrant?.startsWith('@deepseek-ai/'))
			?? slots.entries('sidebar.workspaces')[0]
		if (!entry || typeof entry.component !== 'function') return () => {}

		const Original = entry.component
		function ConversationTreeSidebar(props) {
			const subscribeMeta = useCallback(listener => {
				metaListeners.add(listener)
				return () => { metaListeners.delete(listener) }
			}, [])
			const metaVer = useSyncExternalStore(subscribeMeta, () => ownershipVersion, () => ownershipVersion)

			const rawList = props.useSessions(state => state)
			const rawWorkspaces = props.useWorkspaces(state => state)
			const rawStatuses = typeof props.useSessionStatus === 'function'
				? props.useSessionStatus(s => s)
				: null

			const projected = useMemo(() => {
				void metaVer
				return projectSidebarFamilies(
					rawList,
					rawWorkspaces?.archivedSessionIds ?? [],
					branchOwnership,
					detachedMap,
					rememberedTargets,
					labelsMap,
				)
			}, [rawList, rawWorkspaces?.archivedSessionIds, metaVer])

			const projectedWorkspaces = useMemo(() => {
				if (projected.hiddenIds.size === 0 || !Array.isArray(rawWorkspaces?.items)) {
					return rawWorkspaces
				}
				let changed = false
				const filteredItems = rawWorkspaces.items.map(workspace => {
					if (!Array.isArray(workspace.sessionIds)
						|| !workspace.sessionIds.some(id => projected.hiddenIds.has(id))) {
						return workspace
					}
					changed = true
					return {
						...workspace,
						sessionIds: workspace.sessionIds.filter(id => !projected.hiddenIds.has(id)),
					}
				})
				return changed ? { ...rawWorkspaces, items: filteredItems } : rawWorkspaces
			}, [rawWorkspaces, projected.hiddenIds])

			const mergedStatuses = useMemo(() => {
				if (typeof rawStatuses?.get !== 'function' || projected.hiddenIds.size === 0) return rawStatuses
				const next = new Map(rawStatuses)
				for (const [rep, pool] of projected.familyMembersByRep) {
					if (pool.length < 2) continue
					const running = pool.some(id => (rawStatuses.get(id)?.running ?? rawList.byId?.[id]?.running) === true)
					const completionUnread = pool.some(id => rawStatuses.get(id)?.completionUnread === true)
					const pendingInteraction = pool
						.map(id => rawStatuses.get(id)?.pendingInteraction)
						.find(item => item !== undefined)
					next.set(rep, {
						...(rawStatuses.get(rep) ?? {}),
						running,
						completionUnread,
						...(pendingInteraction !== undefined ? { pendingInteraction } : {}),
					})
				}
				return next
			}, [rawStatuses, rawList.byId, projected.hiddenIds, projected.familyMembersByRep])

			const useProjectedSessions = useCallback(
				selector => selector(projected.list),
				[projected.list],
			)

			const useProjectedWorkspaces = useCallback(
				selector => selector(projectedWorkspaces),
				[projectedWorkspaces],
			)

			const useProjectedStatus = useCallback(
				selector => (typeof props.useSessionStatus === 'function' ? selector(mergedStatuses) : undefined),
				[props.useSessionStatus, mergedStatuses],
			)

			const openMerged = useCallback(sessionId => {
				const pool = projected.familyMembersByRep.get(sessionId)
				if (!pool || pool.length < 2) {
					props.open(sessionId)
					return
				}
				const hasMap = typeof rawStatuses?.get === 'function'
				const withPending = hasMap
					? pool.find(id => rawStatuses.get(id)?.pendingInteraction !== undefined)
					: undefined
				const withUnread = hasMap
					? pool.find(id => rawStatuses.get(id)?.completionUnread === true)
					: undefined
				const target = withPending ?? withUnread ?? projected.openTargetByRep.get(sessionId) ?? sessionId
				rememberedTargets.set(sessionId, target)
				props.open(target)
			}, [props, projected.familyMembersByRep, projected.openTargetByRep, rawStatuses])

			return (
				<Original
					{...props}
					useSessions={useProjectedSessions}
					useWorkspaces={useProjectedWorkspaces}
					{...(typeof props.useSessionStatus === 'function' ? { useSessionStatus: useProjectedStatus } : {})}
					open={openMerged}
				/>
			)
		}

		entry.component = ConversationTreeSidebar
		let refreshDispose
		const usedPriorities = new Set(slots.entries('sidebar.workspaces').map(item => item.options?.priority))
		let refreshPriority = Number.MAX_SAFE_INTEGER - 1
		while (usedPriorities.has(refreshPriority)) refreshPriority--
		try {
			refreshDispose = slots.register(
				{ name: 'sidebar.workspaces', priority: refreshPriority, id: `${NS}#refresh-sidebar.workspaces` },
				() => null,
			)
		} catch (error) {
			entry.component = Original
			throw error
		}
		return () => {
			if (entry.component === ConversationTreeSidebar) entry.component = Original
			refreshDispose?.()
		}
	})

	return () => {
		controller.abort()
		stopMetaSync()
		stopSessionsWatch()
		metaListeners.clear()
		disposeSlot?.()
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
	'slots',
	'sessions',
	'workspaces',
	'uiWorkspace',
	'locale',
	'connection',
	'uiConversation',
	'modelDirectories',
]

export function apply(ctx) {
	const t = ctx.locale.bind(NS)
	let pendingChatSession = null
	let pendingScroll = null
	let conversationActionsRef = null

	const metadataListeners = new Set()
	const metadataSignal = {
		publish(meta) {
			if (!meta) return
			for (const fn of metadataListeners) fn(meta)
		},
		subscribe(fn) {
			metadataListeners.add(fn)
			return () => { metadataListeners.delete(fn) }
		},
	}

	let pendingPreviewRequest = null
	const previewRequestListeners = new Set()
	const previewRequestStore = {
		request(sessionId, turn) {
			pendingPreviewRequest = {
				sessionId,
				turn: Number.isSafeInteger(turn) ? turn : null,
				nonce: Date.now() + Math.random(),
			}
			for (const fn of previewRequestListeners) fn()
		},
		consume() {
			const next = pendingPreviewRequest
			pendingPreviewRequest = null
			return next
		},
		subscribe(fn) {
			previewRequestListeners.add(fn)
			return () => { previewRequestListeners.delete(fn) }
		},
	}

	const isSessionArchived = sessionId => {
		const archived = ctx.workspaces?.list?.getSnapshot?.()?.archivedSessionIds
		return Array.isArray(archived) && archived.includes(sessionId)
	}

	const navStore = createFamilyStore(ctx, meta => metadataSignal.publish(meta))

	ctx.effect(() => installStyles(), 'dsh-conversation-tree: styles')
	ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-conversation-tree: dictionaries')
	ctx.effect(() => installSidebarFamilyMerger(ctx, metadataSignal), 'dsh-conversation-tree: sidebar families')
	ctx.effect(() => navStore.watchSessions(), 'dsh-conversation-tree: family sync')
	ctx.uiConversation.events.register(interruptedTurnActionsDefinition)

	const openBranch = async (sessionId, options = {}) => {
		if (isSessionArchived(sessionId)) {
			if (typeof conversationActionsRef?.setView === 'function') {
				previewRequestStore.request(sessionId, options?.turn)
				conversationActionsRef.setView('branches')
				return
			}
			throw new Error(t('branch.archivedError'))
		}
		if (ctx.sessions.list.getSnapshot().byId[sessionId] === undefined) await ctx.sessions.refresh()
		if (ctx.sessions.list.getSnapshot().byId[sessionId] === undefined) {
			throw new Error(`branch "${sessionId}" is not available in the session list`)
		}
		pendingChatSession = sessionId
		if (typeof ctx.uiWorkspace?.openSession === 'function') {
			await ctx.uiWorkspace.openSession(sessionId)
		} else if (typeof ctx.sessions?.open === 'function') {
			await ctx.sessions.open(sessionId)
		} else {
			throw new Error('uiWorkspace.openSession is not available')
		}
	}

	const openTurnFromCanvas = async (targetSessionId, turn) => {
		if (isSessionArchived(targetSessionId)) {
			previewRequestStore.request(targetSessionId, turn)
			return
		}
		const activeId = activeMainSessionId(ctx.sessions.list.getSnapshot())
		pendingScroll = Number.isSafeInteger(turn) ? { sessionId: targetSessionId, turn } : null
		if (targetSessionId === activeId) {
			conversationActionsRef?.setView?.('chat')
			if (Number.isSafeInteger(turn)) {
				setTimeout(() => {
					if (pendingScroll?.sessionId === targetSessionId) {
						const targetTurn = pendingScroll.turn
						pendingScroll = null
						highlightTurnRow(targetTurn)
					}
				}, 30)
			}
			return
		}
		await openBranch(targetSessionId, { turn })
	}

	const loadSessionPreview = async targetSessionId => ctx.connection.rpc.call(
		'/dsh-conversation-tree',
		'preview',
		{ sessionId: targetSessionId },
	)

	const unarchiveBranch = async targetSessionId => {
		if (typeof ctx.uiWorkspace?.unarchiveSession === 'function') {
			await ctx.uiWorkspace.unarchiveSession(targetSessionId)
		} else if (typeof ctx.workspaces?.unarchiveSession === 'function') {
			await ctx.workspaces.unarchiveSession(targetSessionId)
		} else {
			throw new Error('uiWorkspace.unarchiveSession is not available')
		}
		void navStore.revalidate(targetSessionId, true).catch(() => {})
	}

	const createBranch = async (payload, signal) => {
		let modelSelection
		if (payload.modelSelection !== undefined) {
			modelSelection = plainModelSelection(payload.modelSelection)
		} else {
			try {
				modelSelection = await currentModelSelection(ctx, payload.sessionId)
			} catch {
				modelSelection = undefined
			}
		}
		const result = await ctx.connection.rpc.call(
			'/dsh-conversation-tree',
			'branch',
			{
				...payload,
				...(modelSelection === undefined ? {} : { modelSelection }),
			},
			signal,
		)
		if (result?.ok && typeof result.value?.sessionId === 'string') {
			await navStore.revalidate(result.value.sessionId, true)
		}
		return result
	}

	const renameBranch = async (targetSessionId, label) => {
		const result = await ctx.connection.rpc.call('/dsh-conversation-tree', 'metadata', {
			action: 'rename',
			sessionId: targetSessionId,
			label,
		})
		if (!result?.ok) throw new Error(resultError(result))
		metadataSignal.publish(result.value?.metadata)
		await navStore.revalidate(targetSessionId, true)
	}

	const toggleDetachBranch = async (targetSessionId, detached) => {
		const result = await ctx.connection.rpc.call('/dsh-conversation-tree', 'metadata', {
			action: 'detach',
			sessionId: targetSessionId,
			detached,
		})
		if (!result?.ok) throw new Error(resultError(result))
		metadataSignal.publish(result.value?.metadata)
		await navStore.revalidate(targetSessionId, true)
	}

	const injectBranch = () => ({
		createBranch,
		navStore,
		openBranch,
		workspaces: ctx.workspaces,
		getModelDirectory: sessionId => ctx.modelDirectories.directoryFor(sessionId),
	})

	ctx.slots.inject('conversation.view', () => ctx.slots.register({
		name: 'conversation.view',
		id: 'branches',
		order: 20,
		locale: NS,
		label: () => t('view.tree'),
		inject: () => ({
			navStore,
			workspaces: ctx.workspaces,
			previewRequestStore,
			openTurnFromCanvas,
			loadSessionPreview,
			unarchiveBranch,
			renameBranch,
			toggleDetachBranch,
		}),
	}, ConversationTreeView))

	ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
		name: 'conversation.chat.turnTail',
		id: 'user-branch-actions',
		order: 20,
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
			inject: (_sessionId, actions) => {
				conversationActionsRef = actions
				return {
					enterChat: () => {
						if (pendingChatSession !== _sessionId) return
						pendingChatSession = null
						actions.setView('chat')
					},
					consumePendingScroll: currentId => {
						if (pendingScroll?.sessionId !== currentId) return null
						const turn = pendingScroll.turn
						pendingScroll = null
						return turn
					},
				}
			},
		}, ChatNavigationGuard)
	})
}
