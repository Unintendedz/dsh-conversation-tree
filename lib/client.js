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
  UserBranchActions: () => UserBranchActions,
  apply: () => apply,
  buildConversationTree: () => buildConversationTree,
  inject: () => inject,
  selectTurnActions: () => selectTurnActions
});
module.exports = __toCommonJS(client_exports);
var import_react = require("react");
var import_react_dom = require("react-dom");

// src/tree.js
function ordinary(summary) {
  return summary !== void 0 && summary.origin !== "subagent";
}
function orderedChildren(rows, parentId) {
  return rows.filter((row) => ordinary(row) && row.parentId === parentId).sort((left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id));
}
function buildConversationTree(list, currentId) {
  const current = list?.byId?.[currentId];
  if (!ordinary(current)) return null;
  let root = current;
  const ancestry = /* @__PURE__ */ new Set([root.id]);
  while (root.parentId !== void 0) {
    const parent = list.byId[root.parentId];
    if (!ordinary(parent) || ancestry.has(parent.id)) break;
    ancestry.add(parent.id);
    root = parent;
  }
  const rows = Object.values(list.byId);
  const visit = (summary, path) => {
    const nextPath = new Set(path);
    nextPath.add(summary.id);
    return {
      ...summary,
      isCurrent: summary.id === currentId,
      children: orderedChildren(rows, summary.id).filter((child) => !nextPath.has(child.id)).map((child) => visit(child, nextPath))
    };
  };
  return visit(root, /* @__PURE__ */ new Set());
}
function conversationTreeStats(tree) {
  if (tree === null) return { nodes: 0, branches: 0, depth: 0 };
  let nodes = 0;
  let depth = 0;
  const walk = (node, level) => {
    nodes++;
    depth = Math.max(depth, level);
    for (const child of node.children) walk(child, level + 1);
  };
  walk(tree, 1);
  return { nodes, branches: Math.max(0, nodes - 1), depth };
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
function assistantMessageTurn(snapshot, messageId) {
  const nodes = snapshot?.chat?.nodes?.values?.();
  if (nodes === void 0) return void 0;
  for (const node of nodes) {
    if (node?.kind === "assistant-step" && node.data?.finalNode?.messageId === messageId) {
      return nodeTurn(node);
    }
  }
  return void 0;
}
function findUserActionSeat(root, nodeKey) {
  if (root?.querySelectorAll === void 0 || typeof nodeKey !== "string") return null;
  for (const row of root.querySelectorAll("[data-chat-anchor-key]")) {
    if (row.getAttribute?.("data-chat-anchor-key") !== nodeKey) continue;
    return row.querySelector?.("[data-time-hover-root]")?.lastElementChild ?? null;
  }
  return null;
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
  "tree.description": "\u6BCF\u6B21\u91CD\u65B0\u751F\u6210\u6216\u7F16\u8F91\u90FD\u4F1A\u4FDD\u7559\u539F\u5BF9\u8BDD\uFF0C\u5E76\u5728\u8FD9\u91CC\u957F\u51FA\u4E00\u6761\u65B0\u5206\u652F\u3002",
  "tree.emptyTitle": "\u8FD9\u6761\u4F1A\u8BDD\u4E0D\u5728\u666E\u901A\u5206\u652F\u6811\u4E2D",
  "tree.emptyBody": "\u5B50\u4EE3\u7406\u4F1A\u8BDD\u4F7F\u7528\u5355\u72EC\u7684\u5C42\u7EA7\u5BFC\u822A\u3002",
  "tree.nodes": "{count} \u4E2A\u4F1A\u8BDD",
  "tree.branches": "{count} \u6761\u5206\u652F",
  "tree.depth": "{count} \u5C42",
  "tree.open": "\u6253\u5F00\u4F1A\u8BDD\uFF1A{title}",
  "tree.root": "\u6839\u4F1A\u8BDD",
  "tree.child": "\u5206\u652F",
  "status.current": "\u5F53\u524D",
  "status.running": "\u751F\u6210\u4E2D",
  "status.ready": "\u5DF2\u4FDD\u5B58",
  "action.regenerate": "\u91CD\u65B0\u751F\u6210",
  "action.editUser": "\u7F16\u8F91\u63D0\u95EE",
  "action.editAssistant": "\u7F16\u8F91\u56DE\u7B54",
  "action.working": "\u6B63\u5728\u521B\u5EFA\u5206\u652F\u2026",
  "branch.label": "\u5207\u6362\u6B64\u6D88\u606F\u7684\u5206\u652F",
  "branch.previous": "\u4E0A\u4E00\u4E2A\u5206\u652F",
  "branch.next": "\u4E0B\u4E00\u4E2A\u5206\u652F",
  "branch.error": "\u65E0\u6CD5\u5207\u6362\u5206\u652F\uFF1A{message}",
  "dialog.editUserTitle": "\u7F16\u8F91\u63D0\u95EE\u5E76\u751F\u6210\u65B0\u5206\u652F",
  "dialog.editAssistantTitle": "\u7F16\u8F91\u56DE\u7B54\u5E76\u751F\u6210\u65B0\u5206\u652F",
  "dialog.help": "\u539F\u5206\u652F\u4E0D\u4F1A\u88AB\u4FEE\u6539\u3002\u4FDD\u5B58\u540E\u4F1A\u6253\u5F00\u65B0\u7684\u5B50\u5206\u652F\u3002",
  "dialog.labelUser": "\u63D0\u95EE\u5185\u5BB9",
  "dialog.labelAssistant": "\u56DE\u7B54\u5185\u5BB9",
  "dialog.cancel": "\u53D6\u6D88",
  "dialog.save": "\u4FDD\u5B58\u4E3A\u65B0\u5206\u652F",
  "error.blank": "\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002",
  "error.branch": "\u65E0\u6CD5\u521B\u5EFA\u5206\u652F\uFF1A{message}"
};
var en = {
  "view.tree": "Tree",
  "tree.title": "Conversation branches",
  "tree.description": "Every regenerate or edit keeps the original conversation and grows a new branch here.",
  "tree.emptyTitle": "This session is outside the ordinary branch tree",
  "tree.emptyBody": "Subagent sessions use their own lineage navigation.",
  "tree.nodes": "{count} sessions",
  "tree.branches": "{count} branches",
  "tree.depth": "{count} levels",
  "tree.open": "Open session: {title}",
  "tree.root": "Root session",
  "tree.child": "Branch",
  "status.current": "Current",
  "status.running": "Generating",
  "status.ready": "Saved",
  "action.regenerate": "Regenerate",
  "action.editUser": "Edit prompt",
  "action.editAssistant": "Edit reply",
  "action.working": "Creating branch\u2026",
  "branch.label": "Switch branches for this message",
  "branch.previous": "Previous branch",
  "branch.next": "Next branch",
  "branch.error": "Could not switch branch: {message}",
  "dialog.editUserTitle": "Edit prompt and create a branch",
  "dialog.editAssistantTitle": "Edit reply and create a branch",
  "dialog.help": "The original branch stays unchanged. Saving opens a new child branch.",
  "dialog.labelUser": "Prompt",
  "dialog.labelAssistant": "Reply",
  "dialog.cancel": "Cancel",
  "dialog.save": "Save as branch",
  "error.blank": "Content cannot be blank.",
  "error.branch": "Could not create branch: {message}"
};
var css = `
.ct-page{box-sizing:border-box;min-height:100%;padding:24px clamp(16px,4vw,44px) 48px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-family:var(--dsw-font-family,ui-sans-serif,system-ui,sans-serif)}
.ct-page *{box-sizing:border-box}.ct-hero{max-width:920px;margin:0 auto 22px;padding-bottom:18px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.ct-eyebrow{display:flex;align-items:center;gap:8px;margin:0 0 7px;color:var(--dsw-alias-state-business-primary);font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.ct-title{margin:0;color:var(--dsw-alias-label-primary);font-size:24px;line-height:32px;font-weight:650}.ct-description{max-width:680px;margin:7px 0 0;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}
.ct-stats{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 0;padding:0;list-style:none}.ct-stat{padding:4px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}
.ct-treeWrap{max-width:920px;margin:0 auto}.ct-tree,.ct-children{margin:0;padding:0;list-style:none}.ct-children{position:relative;margin:10px 0 0 23px;padding-left:24px}.ct-children:before{position:absolute;top:-10px;bottom:20px;left:7px;width:1px;background:var(--dsw-alias-border-l2);content:""}
.ct-item{position:relative;margin:0 0 10px}.ct-children>.ct-item:before{position:absolute;top:24px;left:-16px;width:16px;height:1px;background:var(--dsw-alias-border-l2);content:""}
.ct-node{display:grid;width:100%;grid-template-columns:minmax(0,1fr) auto;gap:10px 16px;align-items:center;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;color:inherit;background:transparent;text-align:left;cursor:pointer;transition:border-color .16s ease,background .16s ease,transform .16s ease}
.ct-node:hover{border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-interactive-bg-hover);transform:translateY(-1px)}.ct-node:focus-visible,.ct-inlineButton:focus-visible,.ct-branchButton:focus-visible,.ct-dialogButton:focus-visible,.ct-dialogText:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.ct-node[data-current=true]{border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-module-platform);box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary)}
.ct-nodeMain{min-width:0}.ct-nodeLabel{display:flex;align-items:center;gap:8px;min-width:0}.ct-nodeTitle{overflow:hidden;color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px;font-weight:560;text-overflow:ellipsis;white-space:nowrap}.ct-nodeKind{flex:none;color:var(--dsw-alias-label-caption);font-size:11px;line-height:16px}
.ct-nodeMeta{display:flex;flex-wrap:wrap;gap:6px 10px;margin-top:3px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}.ct-nodeId{max-width:260px;overflow:hidden;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;text-overflow:ellipsis;white-space:nowrap}.ct-status{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px}.ct-statusDot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-caption)}.ct-status[data-state=running] .ct-statusDot{background:var(--dsw-alias-state-warn-primary)}.ct-status[data-state=current] .ct-statusDot{background:var(--dsw-alias-state-business-primary)}
.ct-empty{max-width:680px;margin:48px auto;padding:22px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;text-align:center}.ct-empty h2{margin:0 0 6px;font-size:16px}.ct-empty p{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px}
.ct-actions{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:3px 0 5px}.ct-action{display:inline-flex;min-height:30px;align-items:center;gap:5px;padding:4px 8px;border:0;border-radius:6px;color:var(--dsw-alias-label-tertiary);background:transparent;font:inherit;font-size:12px;line-height:18px;cursor:pointer;transition:color .15s ease,background .15s ease}.ct-action:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.ct-action:disabled{opacity:.48;cursor:not-allowed}.ct-icon{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.ct-working{margin-left:4px;color:var(--dsw-alias-label-tertiary);font-size:11px}.ct-error{flex-basis:100%;margin:2px 0 0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.ct-inlineButton,.ct-branchButton{display:inline-flex;width:28px;height:28px;flex:none;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;color:var(--dsw-alias-label-tertiary);background:transparent;font:inherit;cursor:pointer;transition:color .15s ease,background .15s ease}.ct-inlineButton:hover:not(:disabled),.ct-branchButton:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.ct-inlineButton:disabled,.ct-branchButton:disabled{opacity:.38;cursor:not-allowed}.ct-branchNav{order:1;display:inline-flex;height:28px;align-items:center;gap:1px;margin-inline:2px;color:var(--dsw-alias-label-tertiary)}.ct-branchCounter{min-width:34px;text-align:center;font-size:11px;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap}.ct-branchButton{width:24px}.ct-chevron{width:13px;height:13px}.ct-inlineStatus{margin-inline:3px;color:var(--dsw-alias-label-tertiary);font-size:11px;white-space:nowrap}.ct-inlineError{max-width:240px;overflow:hidden;margin-inline:3px;color:var(--dsw-alias-state-error-primary);font-size:11px;text-overflow:ellipsis;white-space:nowrap}
.ct-overlay{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.46)}.ct-dialog{width:min(620px,100%);max-height:min(720px,calc(100vh - 40px));overflow:auto;padding:20px;border:1px solid var(--dsw-alias-border-l2-darkmode-thin,var(--dsw-alias-border-l2));border-radius:12px;color:var(--dsw-alias-label-primary);background:var(--dsw-specific-menu,var(--dsw-alias-bg-base));box-shadow:var(--dsw-shadow-lv3)}.ct-dialogTitle{margin:0;font-size:17px;line-height:24px}.ct-dialogHelp{margin:5px 0 18px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}.ct-dialogLabel{display:block;margin:0 0 7px;color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600}.ct-dialogText{display:block;width:100%;min-height:220px;resize:vertical;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;color:var(--dsw-alias-label-primary);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base));font:inherit;font-size:14px;line-height:22px}.ct-dialogActions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}.ct-dialogButton{min-height:36px;padding:7px 13px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;color:var(--dsw-alias-label-primary);background:transparent;font:inherit;font-size:13px;cursor:pointer}.ct-dialogButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.ct-dialogButton[data-primary=true]{border-color:var(--dsw-alias-state-business-primary);color:#fff;background:var(--dsw-alias-state-business-primary)}.ct-dialogButton[data-primary=true]:hover:not(:disabled){filter:brightness(1.08)}.ct-dialogButton:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:600px){.ct-page{padding:18px 12px 36px}.ct-title{font-size:20px;line-height:28px}.ct-children{margin-left:10px;padding-left:16px}.ct-children:before{left:4px}.ct-children>.ct-item:before{left:-12px;width:12px}.ct-node{grid-template-columns:1fr;padding:11px}.ct-status{justify-self:start}.ct-inlineButton,.ct-branchButton{width:40px;height:40px}.ct-branchNav{height:40px}.ct-dialogButton{min-height:44px}.ct-dialog{padding:16px}.ct-dialogText{min-height:180px}}
@media(prefers-reduced-motion:reduce){.ct-node,.ct-inlineButton,.ct-branchButton{transition:none}.ct-node:hover{transform:none}}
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
function formatTime(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function TreeNode({ node, depth, openSession, t }) {
  const state = node.isCurrent ? "current" : node.running ? "running" : "ready";
  const status = node.isCurrent ? t("status.current") : node.running ? t("status.running") : t("status.ready");
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { className: "ct-item", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
      "button",
      {
        type: "button",
        className: "ct-node",
        "data-current": node.isCurrent ? "true" : "false",
        "aria-current": node.isCurrent ? "page" : void 0,
        "aria-label": t("tree.open", { title: node.displayTitle }),
        onClick: () => {
          openSession(node.id);
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-nodeMain", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-nodeLabel", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-nodeKind", children: depth === 0 ? t("tree.root") : t("tree.child") }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-nodeTitle", children: node.displayTitle })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-nodeMeta", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-nodeId", children: node.id }),
              formatTime(node.updatedAt) !== "" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("time", { dateTime: new Date(node.updatedAt).toISOString(), children: formatTime(node.updatedAt) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-status", "data-state": state, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-statusDot", "aria-hidden": "true" }),
            status
          ] })
        ]
      }
    ),
    node.children.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", { className: "ct-children", children: node.children.map((child) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TreeNode, { node: child, depth: depth + 1, openSession, t }, child.id)) })
  ] });
}
function ConversationTreeView({ sessionId, useSessions, openSession, t }) {
  const list = useSessions((state) => state);
  const tree = (0, import_react.useMemo)(() => buildConversationTree(list, sessionId), [list, sessionId]);
  const stats = (0, import_react.useMemo)(() => conversationTreeStats(tree), [tree]);
  if (tree === null) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("section", { className: "ct-page", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: t("tree.emptyTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("tree.emptyBody") })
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
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.nodes", { count: String(stats.nodes) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.branches", { count: String(stats.branches) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { className: "ct-stat", children: t("tree.depth", { count: String(stats.depth) }) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", { className: "ct-treeWrap", "aria-label": t("tree.title"), children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ol", { className: "ct-tree", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TreeNode, { node: tree, depth: 0, openSession, t }) }) })
  ] });
}
function EditDialog({ action, initialText, busy, error, onCancel, onSubmit, t }) {
  const [text, setText] = (0, import_react.useState)(initialText);
  const textarea = (0, import_react.useRef)(null);
  const userEdit = action === "edit-user";
  (0, import_react.useEffect)(() => {
    textarea.current?.focus();
    textarea.current?.select();
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, onCancel]);
  const blank = text.trim() === "";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-overlay", onMouseDown: (event) => {
    if (event.target === event.currentTarget && !busy) onCancel();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "section",
    {
      className: "ct-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "ct-dialog-title",
      "aria-describedby": "ct-dialog-help",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { className: "ct-dialogTitle", id: "ct-dialog-title", children: t(userEdit ? "dialog.editUserTitle" : "dialog.editAssistantTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-dialogHelp", id: "ct-dialog-help", children: t("dialog.help") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { className: "ct-dialogLabel", htmlFor: "ct-dialog-text", children: t(userEdit ? "dialog.labelUser" : "dialog.labelAssistant") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "textarea",
          {
            ref: textarea,
            id: "ct-dialog-text",
            className: "ct-dialogText",
            value: text,
            disabled: busy,
            onChange: (event) => {
              setText(event.target.value);
            }
          }
        ),
        blank && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-error", children: t("error.blank") }),
        error !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-error", role: "alert", children: error }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-dialogActions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "ct-dialogButton", disabled: busy, onClick: onCancel, children: t("dialog.cancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              className: "ct-dialogButton",
              "data-primary": "true",
              disabled: busy || blank,
              onClick: () => {
                onSubmit(text);
              },
              children: t("dialog.save")
            }
          )
        ] })
      ]
    }
  ) });
}
function selectTurnActions(owner) {
  const turn = owner?.turn;
  const closing = turn?.data?.get?.("turn-tail")?.closing;
  return turn?.status === "closed" && closing !== null && closing !== void 0 ? { turn: turn.turn } : null;
}
function resultError(result) {
  return result?.ok === false && typeof result.error?.message === "string" ? result.error.message : "unknown error";
}
function useBranchNavigation(loadNavigation, sessionId, turn, role) {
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
  }, [loadNavigation, role, sessionId, turn]);
  return all?.[role]?.[turn] ?? null;
}
function useBranchMutation({ sessionId, turn, createBranch, openBranch, t }) {
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [error, setError] = (0, import_react.useState)(null);
  const abort = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => () => {
    abort.current?.abort();
  }, []);
  const run = async (action, text, onCreated) => {
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await createBranch({
        sessionId,
        action,
        turn,
        ...text === void 0 ? {} : { text }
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
function UserBranchActions({ matched, sessionId, useSession, createBranch, loadNavigation, openBranch, t }) {
  const turn = matched.turn;
  const userText = useSession((snapshot) => turnUserText(snapshot, turn));
  const userNodeKey = useSession((snapshot) => turnUserNodeKey(snapshot, turn));
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, "user");
  const [seat, setSeat] = (0, import_react.useState)(null);
  const [dialog, setDialog] = (0, import_react.useState)(null);
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t });
  (0, import_react.useEffect)(() => {
    setSeat(typeof document === "undefined" ? null : findUserActionSeat(document, userNodeKey));
  }, [userNodeKey]);
  const controls = seat === null ? null : (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditButton,
      {
        label: t("action.editUser"),
        disabled: mutation.busy || userText === "",
        onClick: () => {
          mutation.setError(null);
          setDialog({ action: "edit-user", text: userText });
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BranchNavigator, { navigation, openBranch, t }),
    mutation.busy && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    mutation.error !== null && dialog === null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineError", role: "alert", title: mutation.error, children: mutation.error })
  ] }), seat);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    controls,
    dialog !== null && typeof document !== "undefined" && (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditDialog,
      {
        action: dialog.action,
        initialText: dialog.text,
        busy: mutation.busy,
        error: mutation.error,
        onCancel: () => {
          setDialog(null);
          mutation.setError(null);
        },
        onSubmit: (text) => {
          void mutation.run(dialog.action, text, () => {
            setDialog(null);
          });
        },
        t
      }
    ), document.body)
  ] });
}
function AssistantBranchActions({ messageId, sessionId, useSession, createBranch, loadNavigation, openBranch, t }) {
  const turn = useSession((snapshot) => assistantMessageTurn(snapshot, messageId));
  const userText = useSession((snapshot) => turnUserText(snapshot, turn));
  const assistantText = useSession((snapshot) => turnAssistantText(snapshot, turn));
  const navigation = useBranchNavigation(loadNavigation, sessionId, turn, "assistant");
  const [dialog, setDialog] = (0, import_react.useState)(null);
  const mutation = useBranchMutation({ sessionId, turn, createBranch, openBranch, t });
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
          setDialog({ action: "edit-assistant", text: assistantText });
        }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BranchNavigator, { navigation, openBranch, t }),
    mutation.busy && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    mutation.error !== null && dialog === null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-inlineError", role: "alert", title: mutation.error, children: mutation.error }),
    dialog !== null && typeof document !== "undefined" && (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      EditDialog,
      {
        action: dialog.action,
        initialText: dialog.text,
        busy: mutation.busy,
        error: mutation.error,
        onCancel: () => {
          setDialog(null);
          mutation.setError(null);
        },
        onSubmit: (text) => {
          void mutation.run(dialog.action, text, () => {
            setDialog(null);
          });
        },
        t
      }
    ), document.body)
  ] });
}
var inject = ["slots", "sessions", "locale", "connection"];
function apply(ctx) {
  const t = ctx.locale.bind(NS);
  const navigationCache = /* @__PURE__ */ new Map();
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-conversation-tree: dictionaries");
  const openBranch = async (sessionId) => {
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) await ctx.sessions.refresh();
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) {
      throw new Error(`new branch "${sessionId}" is not available in the session list`);
    }
    ctx.sessions.open(sessionId);
  };
  const createBranch = async (payload, signal) => {
    const result = await ctx.connection.rpc.call("/dsh-conversation-tree", "branch", payload, signal);
    if (result?.ok) navigationCache.clear();
    return result;
  };
  const loadNavigation = (sessionId) => {
    const cached = navigationCache.get(sessionId);
    if (cached !== void 0) return cached;
    const request = ctx.connection.rpc.call("/dsh-conversation-tree", "navigation", { sessionId }).then((result) => {
      if (!result?.ok) navigationCache.delete(sessionId);
      return result;
    });
    navigationCache.set(sessionId, request);
    return request;
  };
  const injectBranch = () => ({ createBranch, loadNavigation, openBranch });
  ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "branches",
    order: 20,
    locale: NS,
    label: () => t("view.tree"),
    inject: () => ({ openSession: (sessionId) => {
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
}
return module.exports;}});
