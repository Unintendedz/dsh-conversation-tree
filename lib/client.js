window.__ModuleLoader__.load({id:"dsh-conversation-tree",factory:(require)=>{var module={exports:{}};var exports=module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.jsx
var client_exports = {};
__export(client_exports, {
  AssistantBranchActions: () => AssistantBranchActions,
  ConversationTreeView: () => ConversationTreeView,
  InterruptedUserBranchActions: () => InterruptedUserBranchActions,
  UserBranchActions: () => UserBranchActions,
  apply: () => apply,
  conversationTreeStats: () => conversationTreeStats,
  inject: () => inject,
  interruptedTurnActionsDefinition: () => interruptedTurnActionsDefinition,
  logicalConversationArchiveIds: () => logicalConversationArchiveIds,
  selectTurnActions: () => selectTurnActions
});
module.exports = __toCommonJS(client_exports);
var import_react = require("react");
var import_react_dom = require("react-dom");

// src/tree.js
var branchProjectionKey = "dsh-conversation-tree";
var interruptedTurnActionsDefinition = {
  kind: "dsh-conversation-tree-interrupted-actions",
  target: "chat",
  match: (event) => {
    const turn = event.data?.turn;
    if (!Number.isSafeInteger(turn)) return null;
    if (event.type === "turn/start") return { id: String(turn), role: "start" };
    return ["step/start", "step/end", "turn/end"].includes(event.type) ? { id: String(turn), role: "update" } : null;
  },
  start: (_context, match) => {
    if (match.event.type !== "turn/start") throw new Error("interrupted actions require turn/start");
    return { turn: match.event.data.turn, ended: false, closed: false, anchorSeq: 0 };
  },
  update: (context, match) => {
    if (match.event.type === "step/start") return { ...context.state, ended: false };
    if (match.event.type === "step/end") {
      return { ...context.state, ended: true, anchorSeq: match.event.seq };
    }
    if (match.event.type === "turn/end") return { ...context.state, closed: true };
    return context.state;
  },
  buildViewNode: (context) => {
    const state = context.state;
    if ((state?.anchorSeq ?? 0) === 0) return null;
    const location = context.start?.location ?? context.matches[0]?.location ?? { kind: "unresolved" };
    return {
      key: context.key,
      kind: "dsh-conversation-tree-interrupted-actions",
      id: context.id,
      target: "chat",
      anchorSeq: state.anchorSeq,
      location,
      visibility: state.ended && !state.closed ? "visible" : "hidden",
      data: { turn: state.turn }
    };
  }
};
function logicalConversationArchiveIds(list, hostArchivedIds, branchOwnership = /* @__PURE__ */ new Map()) {
  const byId = list?.byId ?? {};
  const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(byId);
  const hostArchived = new Set(hostArchivedIds);
  const families = /* @__PURE__ */ new Map();
  const pluginBranch = (id) => byId[id]?.projectionValues?.[branchProjectionKey] === id || branchOwnership.get(id) === true;
  const rootFor = (id) => {
    const seen = /* @__PURE__ */ new Set();
    let current = id;
    while (pluginBranch(current)) {
      if (seen.has(current)) return null;
      seen.add(current);
      const parent = byId[current]?.parentId;
      if (typeof parent !== "string" || byId[parent] === void 0 || byId[parent]?.origin === "subagent") return current;
      current = parent;
    }
    return current;
  };
  for (const id of ids) {
    if (byId[id]?.origin === "subagent") continue;
    const root = rootFor(id);
    if (root === null) continue;
    const family = families.get(root) ?? [];
    family.push(id);
    families.set(root, family);
  }
  const hidden = new Set(hostArchived);
  for (const family of families.values()) {
    if (family.length < 2) continue;
    if (family.some((id) => hostArchived.has(id))) {
      for (const id of family) hidden.add(id);
      continue;
    }
    const visible = family.includes(list.current) ? list.current : [...family].sort((left, right) => {
      const byTime = (byId[right]?.updatedAt ?? 0) - (byId[left]?.updatedAt ?? 0);
      return byTime || left.localeCompare(right);
    })[0];
    for (const id of family) if (id !== visible) hidden.add(id);
  }
  return [
    ...hostArchivedIds,
    ...ids.filter((id) => hidden.has(id) && !hostArchived.has(id))
  ];
}
function conversationTreeStats(tree) {
  if (tree === null) return { sessions: 0, messages: 0, forks: 0 };
  let messages = 0;
  let forks = tree.children.length > 1 ? 1 : 0;
  const walk = (node) => {
    messages++;
    if (node.children.length > 1) forks++;
    for (const child of node.children) walk(child);
  };
  for (const child of tree.children) walk(child);
  return { sessions: tree.sessionIds.length, messages, forks };
}
function nodeTurn(node) {
  const location = node?.location;
  return location?.kind === "turn" || location?.kind === "step" ? location.turn?.turn : void 0;
}
function joinedText(blocks, kind, field = "text") {
  return blocks.filter((block) => block?.[kind.key] === kind.value && typeof block?.[field] === "string").map((block) => block[field].trim()).filter(Boolean).join("\n\n");
}
function turnUserText(snapshot, turn) {
  const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? [];
  for (const key of keys) {
    const node = snapshot.chat.nodes.get(key);
    if (node?.kind === "user" && nodeTurn(node) === turn && Array.isArray(node.data?.content)) {
      return joinedText(node.data.content, { key: "type", value: "text" });
    }
  }
  return "";
}
function turnUserNodeKey(snapshot, turn) {
  const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? [];
  for (const key of keys) {
    const node = snapshot.chat.nodes.get(key);
    if (node?.kind === "user" && nodeTurn(node) === turn) return key;
  }
  return void 0;
}
function assistantMessageNode(snapshot, messageId) {
  const nodes = snapshot?.chat?.nodes?.values?.();
  if (nodes === void 0) return void 0;
  for (const node of nodes) {
    if (node?.kind === "assistant-step" && node.data?.finalNode?.messageId === messageId) {
      return node;
    }
  }
  return void 0;
}
function assistantMessageTurn(snapshot, messageId) {
  return nodeTurn(assistantMessageNode(snapshot, messageId));
}
function assistantMessageNodeKey(snapshot, messageId) {
  return assistantMessageNode(snapshot, messageId)?.key;
}
function findMessageEditSeat(root, nodeKey) {
  if (root?.querySelectorAll === void 0 || typeof nodeKey !== "string") return null;
  for (const row of root.querySelectorAll("[data-chat-anchor-key]")) {
    if (row.getAttribute?.("data-chat-anchor-key") === nodeKey) return row;
  }
  return null;
}
function findUserActionSeat(root, nodeKey) {
  return findMessageEditSeat(root, nodeKey)?.querySelector?.('[data-slot="conversation.chat.node"]')?.firstElementChild?.lastElementChild ?? null;
}
function turnAssistantText(snapshot, turn) {
  const keys = snapshot?.chat?.locations?.getTurn?.(turn) ?? [];
  let closing;
  for (const key of keys) {
    const node = snapshot.chat.nodes.get(key);
    if (node?.kind !== "assistant-step" || nodeTurn(node) !== turn || node.data?.finalNode === void 0 || !Array.isArray(node.data?.blocks)) continue;
    if (closing === void 0 || node.data.finalNode.seq > closing.finalNode.seq) closing = node.data;
  }
  return closing === void 0 ? "" : joinedText(closing.blocks, { key: "kind", value: "text" });
}

// src/client.jsx
var import_jsx_runtime = require("react/jsx-runtime");
var NS = "dsh-conversation-tree";
var zh = {
  "view.tree": "\u6811",
  "tree.title": "\u5BF9\u8BDD\u5206\u652F\u6811",
  "tree.description": "\u5171\u4EAB\u5386\u53F2\u53EA\u663E\u793A\u4E00\u6B21\uFF1B\u7F16\u8F91\u6216\u91CD\u65B0\u751F\u6210\u4F1A\u5728\u5BF9\u5E94\u7684\u63D0\u95EE\u6216\u56DE\u7B54\u5904\u5206\u53C9\u3002",
  "tree.emptyTitle": "\u6682\u65E0\u53EF\u663E\u793A\u7684\u6D88\u606F\u6811",
  "tree.emptyBody": "\u8FD9\u6761\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u666E\u901A\u5BF9\u8BDD\u6D88\u606F\uFF0C\u6216\u5C5E\u4E8E\u5B50\u4EE3\u7406\u4F1A\u8BDD\u3002",
  "tree.loading": "\u6B63\u5728\u8BFB\u53D6\u5BF9\u8BDD\u6811\u2026",
  "tree.error": "\u65E0\u6CD5\u8BFB\u53D6\u5BF9\u8BDD\u6811\uFF1A{message}",
  "tree.sessions": "{count} \u4E2A\u4F1A\u8BDD\u7248\u672C",
  "tree.messages": "{count} \u6761\u6D88\u606F",
  "tree.forks": "{count} \u4E2A\u5206\u53C9\u70B9",
  "tree.open": "\u6253\u5F00{role}\u6240\u5728\u7684\u4F1A\u8BDD\uFF1A{text}",
  "tree.turn": "\u7B2C {count} \u8F6E",
  "tree.versions": "{count} \u4E2A\u540E\u7EED\u7248\u672C",
  "message.user": "\u63D0\u95EE",
  "message.assistant": "\u56DE\u7B54",
  "message.nonText": "\u975E\u6587\u672C\u6D88\u606F",
  "status.current": "\u5F53\u524D\u8DEF\u5F84",
  "status.currentBranch": "\u5F53\u524D\u4F1A\u8BDD",
  "action.regenerate": "\u91CD\u65B0\u751F\u6210",
  "action.editUser": "\u7F16\u8F91\u63D0\u95EE",
  "action.editAssistant": "\u7F16\u8F91\u56DE\u7B54",
  "action.working": "\u6B63\u5728\u521B\u5EFA\u5206\u652F\u2026",
  "branch.label": "\u5207\u6362\u6B64\u6D88\u606F\u7684\u5206\u652F",
  "branch.previous": "\u4E0A\u4E00\u4E2A\u5206\u652F",
  "branch.next": "\u4E0B\u4E00\u4E2A\u5206\u652F",
  "branch.error": "\u65E0\u6CD5\u5207\u6362\u5206\u652F\uFF1A{message}",
  "editor.help": "\u539F\u5206\u652F\u4FDD\u6301\u4E0D\u53D8\uFF1B\u4FDD\u5B58\u540E\u4F1A\u6253\u5F00\u65B0\u7684\u5B50\u5206\u652F\u3002",
  "editor.model": "\u6A21\u578B",
  "editor.modelLoading": "\u6B63\u5728\u8BFB\u53D6\u53EF\u7528\u6A21\u578B\u2026",
  "editor.modelUnavailable": "\u6CA1\u6709\u53EF\u7528\u6A21\u578B",
  "editor.modelError": "\u65E0\u6CD5\u8BFB\u53D6\u6A21\u578B\uFF1A{message}",
  "editor.cancel": "\u53D6\u6D88",
  "editor.save": "\u4FDD\u5B58\u4E3A\u65B0\u5206\u652F",
  "error.blank": "\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002",
  "error.branch": "\u65E0\u6CD5\u521B\u5EFA\u5206\u652F\uFF1A{message}"
};
var en = {
  "view.tree": "Tree",
  "tree.title": "Conversation branches",
  "tree.description": "Shared history appears once; edits and regenerations fork at the exact prompt or reply they replace.",
  "tree.emptyTitle": "No message tree to display",
  "tree.emptyBody": "This session has no ordinary conversation messages yet, or it belongs to a subagent.",
  "tree.loading": "Loading conversation tree\u2026",
  "tree.error": "Could not load the conversation tree: {message}",
  "tree.sessions": "{count} conversation versions",
  "tree.messages": "{count} messages",
  "tree.forks": "{count} fork points",
  "tree.open": "Open the session containing this {role}: {text}",
  "tree.turn": "Turn {count}",
  "tree.versions": "{count} next versions",
  "message.user": "Prompt",
  "message.assistant": "Reply",
  "message.nonText": "Non-text message",
  "status.current": "Current path",
  "status.currentBranch": "Current conversation",
  "action.regenerate": "Regenerate",
  "action.editUser": "Edit prompt",
  "action.editAssistant": "Edit reply",
  "action.working": "Creating branch\u2026",
  "branch.label": "Switch branches for this message",
  "branch.previous": "Previous branch",
  "branch.next": "Next branch",
  "branch.error": "Could not switch branch: {message}",
  "editor.help": "The original branch stays unchanged; saving opens a new child branch.",
  "editor.model": "Model",
  "editor.modelLoading": "Loading available models\u2026",
  "editor.modelUnavailable": "No models available",
  "editor.modelError": "Could not load models: {message}",
  "editor.cancel": "Cancel",
  "editor.save": "Save as branch",
  "error.blank": "Content cannot be blank.",
  "error.branch": "Could not create branch: {message}"
};
var css = `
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
`;
function installStyles() {
  if (typeof document === "undefined") return;
  const id = "dsh-conversation-tree/client.css";
  if (document.querySelector(`style[data-plugin-css="${id}"]`) !== null) return;
  const tag = document.createElement("style");
  tag.setAttribute("data-plugin-css", id);
  tag.dataset.plugin = NS;
  tag.textContent = css;
  document.head.appendChild(tag);
}
installStyles();
function Icon({ kind }) {
  const paths = kind === "regenerate" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 7a6 6 0 1 1 1.5 6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 3v4h4" })
  ] }) : kind === "previous" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m11 4-4 5 4 5" }) : kind === "next" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m7 4 4 5-4 5" }) : kind === "tree" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 3v4M4 13v-2a4 4 0 0 1 4-4 4 4 0 0 1 4 4v2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "2", y: "13", width: "4", height: "3", rx: "1" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "10", y: "13", width: "4", height: "3", rx: "1" })
  ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 13.5V16h2.5L14 7.5 11.5 5 3 13.5Z" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m10.5 6 2.5 2.5" })
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { className: kind === "previous" || kind === "next" ? "ct-icon ct-chevron" : "ct-icon", viewBox: "0 0 18 18", "aria-hidden": "true", children: paths });
}
function useConversationTree(loadNavigation, sessionId, running) {
  const [state, setState] = (0, import_react.useState)({ status: "loading", tree: null, error: null });
  (0, import_react.useEffect)(() => {
    let current = true;
    setState({ status: "loading", tree: null, error: null });
    void loadNavigation(sessionId).then((result) => {
      if (!current) return;
      if (!result?.ok) {
        setState({ status: "error", tree: null, error: resultError(result) });
        return;
      }
      setState({ status: "ready", tree: result.value?.tree ?? null, error: null });
    }).catch((cause) => {
      if (current) setState({ status: "error", tree: null, error: cause instanceof Error ? cause.message : String(cause) });
    });
    return () => {
      current = false;
    };
  }, [loadNavigation, running, sessionId]);
  return state;
}
function MessageNode({ node, currentId, openSession, t }) {
  const currentPath = node.sessionIds.includes(currentId);
  const currentTerminal = node.terminalSessionIds.includes(currentId);
  const targetSession = currentPath ? currentId : node.terminalSessionIds.at(-1) ?? node.sessionIds.at(-1);
  const role = t(node.role === "user" ? "message.user" : "message.assistant");
  const text = node.text === "" ? t("message.nonText") : node.text;
  const actionKey = node.action === "edit-user" ? "action.editUser" : node.action === "edit-assistant" ? "action.editAssistant" : node.action === "regenerate" ? "action.regenerate" : null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { className: "ct-messageItem", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
      "button",
      {
        type: "button",
        className: "ct-message",
        "data-current-path": currentPath ? "true" : "false",
        "data-current-terminal": currentTerminal ? "true" : "false",
        "aria-current": currentTerminal ? "page" : void 0,
        "aria-label": t("tree.open", { role, text }),
        onClick: () => {
          if (targetSession !== void 0) openSession(targetSession);
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-messageHeader", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-messageRole", "data-role": node.role, children: role }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-turn", children: t("tree.turn", { count: String(node.turn) }) }),
            actionKey !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-pill", children: t(actionKey) }),
            currentTerminal && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-pill", "data-current": "true", children: t("status.currentBranch") }),
            node.children.length > 1 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-pill", children: t("tree.versions", { count: String(node.children.length) }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-messageText", title: text, children: text })
        ]
      }
    ),
    node.children.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", { className: "ct-messageChildren", "data-fork": node.children.length > 1 ? "true" : "false", children: node.children.map((child) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MessageNode, { node: child, currentId, openSession, t }, child.id)) })
  ] });
}
function ConversationTreeView({ sessionId, useSession, loadNavigation, openSession, t }) {
  const running = useSession((snapshot) => snapshot.running);
  const { status, tree, error } = useConversationTree(loadNavigation, sessionId, running);
  const stats = (0, import_react.useMemo)(() => conversationTreeStats(tree), [tree]);
  if (status !== "ready" || tree === null || tree.children.length === 0) {
    const failed = status === "error";
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("section", { className: "ct-page", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-empty", role: failed ? "alert" : "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: failed ? t("tree.error", { message: error ?? "unknown error" }) : status === "loading" ? t("tree.loading") : t("tree.emptyTitle") }),
      !failed && status === "ready" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("tree.emptyBody") })
    ] }) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "ct-page", "aria-labelledby": "ct-tree-title", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", { className: "ct-hero", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "ct-eyebrow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { kind: "tree" }),
        t("view.tree")
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", { className: "ct-title", id: "ct-tree-title", children: t("tree.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-description", children: t("tree.description") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", { className: "ct-stats", "aria-label": t("tree.title"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.sessions", { count: String(stats.sessions) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.messages", { count: String(stats.messages) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.forks", { count: String(stats.forks) }) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", { className: "ct-treeWrap", "aria-label": t("tree.title"), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", { className: "ct-messageTree", "data-fork": tree.children.length > 1 ? "true" : "false", children: tree.children.map((child) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MessageNode, { node: child, currentId: tree.currentId, openSession, t }, child.id)) }) })
  ] });
}
function InlineEditor({ action, initialText, busy, error, directory, onCancel, onSubmit, t }) {
  const [text, setText] = (0, import_react.useState)(initialText);
  const textarea = (0, import_react.useRef)(null);
  const userEdit = action === "edit-user";
  const modelState = (0, import_react.useSyncExternalStore)(
    (listener) => directory.store.subscribe(listener),
    () => directory.store.getSnapshot()
  );
  const [modelTouched, setModelTouched] = (0, import_react.useState)(false);
  const [selection, setSelection] = (0, import_react.useState)(() => modelState.current === null ? null : plainModelSelection(modelState.current));
  const choices = (0, import_react.useMemo)(() => modelState.groups.flatMap((group) => group.models.map((model) => ({
    key: JSON.stringify([group.id, model.id]),
    group: group.name,
    label: model.name,
    selection: {
      provider: group.id,
      model: model.id,
      ...model.reasoning?.defaultEffort === void 0 ? {} : { reasoningEffort: model.reasoning.defaultEffort }
    }
  }))), [modelState.groups]);
  const selectedKey = choices.find((choice) => choice.selection.provider === selection?.provider && choice.selection.model === selection?.model)?.key ?? "";
  (0, import_react.useEffect)(() => {
    textarea.current?.focus();
    textarea.current?.setSelectionRange(initialText.length, initialText.length);
  }, [initialText]);
  (0, import_react.useEffect)(() => {
    void directory.load().catch(() => {
    });
  }, [directory]);
  (0, import_react.useEffect)(() => {
    if (!modelTouched && modelState.current !== null) {
      setSelection(plainModelSelection(modelState.current));
    }
  }, [modelState.current, modelTouched]);
  const blank = text.trim() === "";
  const modelStatus = modelState.error !== null ? t("editor.modelError", { message: modelState.error }) : selection === null && modelState.status === "loading" ? t("editor.modelLoading") : selection === null ? t("editor.modelUnavailable") : null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "form",
    {
      className: "ct-inlineEditor",
      "data-role": userEdit ? "user" : "assistant",
      onKeyDown: (event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          onCancel();
        }
      },
      onSubmit: (event) => {
        event.preventDefault();
        if (!busy && !blank && selection !== null) onSubmit(text, selection);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-editorHeader", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-editorTitle", children: t(userEdit ? "action.editUser" : "action.editAssistant") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-editorHelp", children: t("editor.help") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "textarea",
          {
            ref: textarea,
            className: "ct-editorText",
            value: text,
            disabled: busy,
            onChange: (event) => {
              setText(event.target.value);
            },
            "aria-label": t(userEdit ? "action.editUser" : "action.editAssistant")
          }
        ) }),
        blank && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-error", children: t("error.blank") }),
        error !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-error", role: "alert", children: error }),
        modelStatus !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-error", role: "alert", children: modelStatus }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-editorFooter", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "ct-editorModel", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("editor.model") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "select",
              {
                className: "ct-editorSelect",
                value: selectedKey,
                disabled: busy || choices.length === 0,
                onChange: (event) => {
                  const choice = choices.find((item) => item.key === event.target.value);
                  if (choice === void 0) return;
                  setModelTouched(true);
                  setSelection(choice.selection);
                },
                children: [
                  selectedKey === "" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "", children: selection === null ? t(modelState.status === "loading" ? "editor.modelLoading" : "editor.modelUnavailable") : `${selection.provider} / ${selection.model}` }),
                  modelState.groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("optgroup", { label: group.name, children: choices.filter((choice) => choice.selection.provider === group.id).map((choice) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: choice.key, children: choice.label }, choice.key)) }, group.id))
                ]
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-editorActions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "ct-editorButton", disabled: busy, onClick: onCancel, children: t("editor.cancel") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "submit",
                className: "ct-editorButton",
                "data-primary": "true",
                disabled: busy || blank || selection === null,
                children: t("editor.save")
              }
            )
          ] })
        ] })
      ]
    }
  );
}
function selectTurnActions(owner) {
  const turn = owner?.turn;
  return turn?.status === "closed" ? { turn: turn.turn } : null;
}
function resultError(result) {
  return result?.ok === false && typeof result.error?.message === "string" ? result.error.message : "unknown error";
}
function useBranchNavigation(loadNavigation, sessionId, turn, role, running) {
  const [all, setAll] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    let current = true;
    setAll(null);
    if (!Number.isSafeInteger(turn)) return () => {
      current = false;
    };
    void loadNavigation(sessionId).then((result) => {
      if (current && result?.ok) setAll(result.value);
    });
    return () => {
      current = false;
    };
  }, [loadNavigation, role, running, sessionId, turn]);
  return all?.[role]?.[turn] ?? null;
}
function useBranchMutation({ sessionId, turn, createBranch, openBranch, t }) {
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [error, setError] = (0, import_react.useState)(null);
  const abort = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => () => {
    abort.current?.abort();
  }, []);
  const run = async (action, text, modelSelection, onCreated) => {
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await createBranch({
        sessionId,
        action,
        turn,
        ...text === void 0 ? {} : { text },
        ...modelSelection === void 0 ? {} : { modelSelection }
      }, controller.signal);
      if (!result?.ok) throw new Error(resultError(result));
      onCreated?.();
      await openBranch(result.value.sessionId);
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(t("error.branch", { message }));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return { busy, error, setError, run };
}
function BranchNavigator({ navigation, openBranch, t }) {
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [error, setError] = (0, import_react.useState)(null);
  if (navigation === null || navigation.ids.length < 2) return null;
  const move = async (index) => {
    setBusy(true);
    setError(null);
    try {
      await openBranch(navigation.ids[index]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(t("branch.error", { message }));
      setBusy(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("nav", { className: "ct-branchNav", "aria-label": t("branch.label"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          className: "ct-branchButton",
          "aria-label": t("branch.previous"),
          title: t("branch.previous"),
          disabled: busy || navigation.index === 0,
          onClick: () => {
            void move(navigation.index - 1);
          },
          children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { kind: "previous" })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-branchCounter", "aria-live": "polite", children: [
        navigation.index + 1,
        " / ",
        navigation.ids.length
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          className: "ct-branchButton",
          "aria-label": t("branch.next"),
          title: t("branch.next"),
          disabled: busy || navigation.index === navigation.ids.length - 1,
          onClick: () => {
            void move(navigation.index + 1);
          },
          children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { kind: "next" })
        }
      )
    ] }),
    error !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineError", role: "alert", title: error, children: error })
  ] });
}
function EditButton({ kind = "edit", label, disabled, onClick }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "button",
    {
      type: "button",
      className: "ct-inlineButton",
      "aria-label": label,
      title: label,
      disabled,
      onClick,
      children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { kind })
    }
  );
}
function UserBranchActions({ matched, sessionId, useSession, useChat, createBranch, loadNavigation, openBranch, getModelDirectory, t }) {
  const turn = matched.turn;
  const userText = useChat((chat) => turnUserText({ chat }, turn));
  const userNodeKey = useChat((chat) => turnUserNodeKey({ chat }, turn));
  const running = useSession((snapshot) => snapshot.running);
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, "user", running);
  const [seat, setSeat] = (0, import_react.useState)(null);
  const [editorSeat, setEditorSeat] = (0, import_react.useState)(null);
  const [editing, setEditing] = (0, import_react.useState)(false);
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t });
  (0, import_react.useEffect)(() => {
    if (typeof document === "undefined") return;
    setSeat(findUserActionSeat(document, userNodeKey));
    setEditorSeat(findMessageEditSeat(document, userNodeKey));
  }, [userNodeKey]);
  (0, import_react.useEffect)(() => {
    if (!editing || editorSeat === null) return;
    editorSeat.setAttribute("data-ct-editing", "true");
    return () => {
      editorSeat.removeAttribute("data-ct-editing");
    };
  }, [editing, editorSeat]);
  const controls = seat === null ? null : (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditButton,
      {
        label: t("action.editUser"),
        disabled: mutation.busy || userText === "",
        onClick: () => {
          mutation.setError(null);
          setEditing(true);
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BranchNavigator, { navigation, openBranch, t }),
    mutation.busy && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    mutation.error !== null && !editing && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineError", role: "alert", title: mutation.error, children: mutation.error })
  ] }), seat);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    controls,
    editing && editorSeat !== null && (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      InlineEditor,
      {
        action: "edit-user",
        initialText: userText,
        busy: mutation.busy,
        error: mutation.error,
        directory: getModelDirectory(sessionId),
        onCancel: () => {
          setEditing(false);
          mutation.setError(null);
        },
        onSubmit: (text, modelSelection) => {
          void mutation.run("edit-user", text, modelSelection, () => {
            setEditing(false);
          });
        },
        t
      }
    ), editorSeat)
  ] });
}
function InterruptedUserBranchActions({ node, useSession, ...props }) {
  const running = useSession((snapshot) => snapshot.running);
  if (running) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(UserBranchActions, { matched: { turn: node.data.turn }, useSession, ...props });
}
function AssistantBranchActions({ messageId, sessionId, useSession, useChat, createBranch, loadNavigation, openBranch, getModelDirectory, t }) {
  const turn = useChat((chat) => assistantMessageTurn({ chat }, messageId));
  const assistantNodeKey = useChat((chat) => assistantMessageNodeKey({ chat }, messageId));
  const userText = useChat((chat) => turnUserText({ chat }, turn));
  const assistantText = useChat((chat) => turnAssistantText({ chat }, turn));
  const running = useSession((snapshot) => snapshot.running);
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, "assistant", running);
  const [editorSeat, setEditorSeat] = (0, import_react.useState)(null);
  const [editing, setEditing] = (0, import_react.useState)(false);
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t });
  (0, import_react.useEffect)(() => {
    if (typeof document === "undefined") return;
    setEditorSeat(findMessageEditSeat(document, assistantNodeKey));
  }, [assistantNodeKey]);
  (0, import_react.useEffect)(() => {
    if (!editing || editorSeat === null) return;
    editorSeat.setAttribute("data-ct-editing", "true");
    return () => {
      editorSeat.removeAttribute("data-ct-editing");
    };
  }, [editing, editorSeat]);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditButton,
      {
        kind: "regenerate",
        label: t("action.regenerate"),
        disabled: mutation.busy || userText === "" || !Number.isSafeInteger(turn),
        onClick: () => {
          void mutation.run("regenerate");
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditButton,
      {
        label: t("action.editAssistant"),
        disabled: mutation.busy || assistantText === "" || !Number.isSafeInteger(turn),
        onClick: () => {
          mutation.setError(null);
          setEditing(true);
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BranchNavigator, { navigation, openBranch, t }),
    mutation.busy && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    mutation.error !== null && !editing && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineError", role: "alert", title: mutation.error, children: mutation.error }),
    editing && editorSeat !== null && (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      InlineEditor,
      {
        action: "edit-assistant",
        initialText: assistantText,
        busy: mutation.busy,
        error: mutation.error,
        directory: getModelDirectory(sessionId),
        onCancel: () => {
          setEditing(false);
          mutation.setError(null);
        },
        onSubmit: (text, modelSelection) => {
          void mutation.run("edit-assistant", text, modelSelection, () => {
            setEditing(false);
          });
        },
        t
      }
    ), editorSeat)
  ] });
}
function ChatNavigationGuard({ enterChat }) {
  (0, import_react.useEffect)(() => {
    enterChat();
  }, [enterChat]);
  return null;
}
function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}
function installLogicalConversationProjection(ctx) {
  const list = ctx.workspaces.list;
  const read = list.getSnapshot;
  const subscribe = list.subscribe;
  const branchOwnership = /* @__PURE__ */ new Map();
  const requested = /* @__PURE__ */ new Set();
  const listeners = /* @__PURE__ */ new Set();
  const controller = new AbortController();
  let ownershipVersion = 0;
  let previousVersion = -1;
  let previousWorkspace;
  let previousSessions;
  let projected;
  const project = () => {
    const workspace = read.call(list);
    const sessions = ctx.sessions.list.getSnapshot();
    if (workspace === previousWorkspace && sessions === previousSessions && ownershipVersion === previousVersion) return projected;
    const archivedSessionIds = logicalConversationArchiveIds(sessions, workspace.archivedSessionIds ?? [], branchOwnership);
    projected = sameIds(archivedSessionIds, workspace.archivedSessionIds ?? []) ? workspace : { ...workspace, archivedSessionIds };
    previousWorkspace = workspace;
    previousSessions = sessions;
    previousVersion = ownershipVersion;
    return projected;
  };
  const observe = (listener) => {
    const disposeWorkspaces = subscribe.call(list, listener);
    const disposeSessions = ctx.sessions.list.subscribe(listener);
    listeners.add(listener);
    return () => {
      disposeWorkspaces();
      disposeSessions();
      listeners.delete(listener);
    };
  };
  const resolveOwnership = () => {
    const sessions = ctx.sessions.list.getSnapshot();
    const missing = sessions.ids.filter((id) => {
      const row = sessions.byId[id];
      return row?.parentId !== void 0 && row.origin !== "subagent" && row.projectionValues?.[NS] === void 0 && !requested.has(id);
    });
    for (let offset = 0; offset < missing.length; offset += 64) {
      const sessionIds = missing.slice(offset, offset + 64);
      for (const id of sessionIds) requested.add(id);
      void ctx.connection.rpc.call("/dsh-conversation-tree", "provenance", { sessionIds }, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        if (!result?.ok) throw new Error(resultError(result));
        for (const id of sessionIds) {
          if (typeof result.value?.[id] === "boolean") branchOwnership.set(id, result.value[id]);
          else requested.delete(id);
        }
        ownershipVersion++;
        for (const listener of listeners) listener();
      }).catch((error) => {
        for (const id of sessionIds) requested.delete(id);
        if (!controller.signal.aborted) console.warn("dsh-conversation-tree: branch provenance unavailable", error);
      });
    }
  };
  list.getSnapshot = project;
  list.subscribe = observe;
  const stopOwnership = ctx.sessions.list.subscribe(resolveOwnership);
  resolveOwnership();
  return () => {
    controller.abort();
    stopOwnership();
    listeners.clear();
    if (list.getSnapshot === project) list.getSnapshot = read;
    if (list.subscribe === observe) list.subscribe = subscribe;
  };
}
function plainModelSelection(selection) {
  if (typeof selection?.provider !== "string" || selection.provider === "" || typeof selection?.model !== "string" || selection.model === "") {
    throw new Error("the current session has no valid model selection");
  }
  return {
    provider: selection.provider,
    model: selection.model,
    ...selection.reasoningEffort === void 0 ? {} : { reasoningEffort: selection.reasoningEffort }
  };
}
async function currentModelSelection(ctx, sessionId) {
  const directory = ctx.modelDirectories.directoryFor(sessionId);
  const current = directory.store.getSnapshot().current;
  return plainModelSelection(current ?? (await directory.load()).current);
}
var inject = [
  "slots",
  "sessions",
  "workspaces",
  "locale",
  "connection",
  "uiConversation",
  "modelDirectories"
];
function apply(ctx) {
  const t = ctx.locale.bind(NS);
  const navigationCache = /* @__PURE__ */ new Map();
  let pendingChatSession = null;
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-conversation-tree: dictionaries");
  ctx.effect(() => installLogicalConversationProjection(ctx), "dsh-conversation-tree: logical conversations");
  ctx.uiConversation.events.register(interruptedTurnActionsDefinition);
  const openBranch = async (sessionId) => {
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) await ctx.sessions.refresh();
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) {
      throw new Error(`new branch "${sessionId}" is not available in the session list`);
    }
    pendingChatSession = sessionId;
    ctx.sessions.open(sessionId);
  };
  const createBranch = async (payload, signal) => {
    const modelSelection = payload.modelSelection === void 0 ? await currentModelSelection(ctx, payload.sessionId) : plainModelSelection(payload.modelSelection);
    const result = await ctx.connection.rpc.call(
      "/dsh-conversation-tree",
      "branch",
      { ...payload, modelSelection },
      signal
    );
    if (result?.ok) navigationCache.clear();
    return result;
  };
  const loadNavigation = (sessionId) => {
    const cached = navigationCache.get(sessionId);
    if (cached !== void 0) return cached;
    const request = ctx.connection.rpc.call("/dsh-conversation-tree", "navigation", { sessionId }).finally(() => {
      if (navigationCache.get(sessionId) === request) navigationCache.delete(sessionId);
    });
    navigationCache.set(sessionId, request);
    return request;
  };
  const injectBranch = () => ({
    createBranch,
    loadNavigation,
    openBranch,
    getModelDirectory: (sessionId) => ctx.modelDirectories.directoryFor(sessionId)
  });
  ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "branches",
    order: 20,
    locale: NS,
    label: () => t("view.tree"),
    inject: () => ({ loadNavigation, openSession: (sessionId) => {
      ctx.sessions.open(sessionId);
    } })
  }, ConversationTreeView));
  ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
    name: "conversation.chat.turnTail",
    locale: NS,
    select: selectTurnActions,
    inject: injectBranch
  }, UserBranchActions));
  ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
    name: "conversation.chat.assistant-actions",
    id: "branch-actions",
    order: 20,
    locale: NS,
    inject: injectBranch
  }, AssistantBranchActions));
  ctx.slots.inject("conversation.chat.node", () => ctx.slots.register({
    name: "conversation.chat.node",
    key: interruptedTurnActionsDefinition.kind,
    locale: NS,
    inject: injectBranch
  }, InterruptedUserBranchActions));
  ctx.slots.inject("conversation.session.header.actions", () => {
    const store = ctx.slots.entries("conversation.session").find((entry) => entry.store !== void 0)?.store;
    if (store === void 0) throw new Error("dsh-conversation-tree could not find the conversation session store");
    return ctx.slots.register({
      name: "conversation.session.header.actions",
      id: "branch-chat-navigation",
      store,
      inject: (sessionId, actions) => ({
        enterChat: () => {
          if (pendingChatSession !== sessionId) return;
          pendingChatSession = null;
          actions.setView("chat");
        }
      })
    }, ChatNavigationGuard);
  });
}
return module.exports;}});
