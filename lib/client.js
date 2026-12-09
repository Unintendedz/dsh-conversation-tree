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
  buildCanvasLayout: () => buildCanvasLayout,
  conversationTreeStats: () => conversationTreeStats,
  inject: () => inject,
  interruptedTurnActionsDefinition: () => interruptedTurnActionsDefinition,
  logicalConversationArchiveIds: () => logicalConversationArchiveIds,
  projectSidebarFamilies: () => projectSidebarFamilies,
  selectTurnActions: () => selectTurnActions
});
module.exports = __toCommonJS(client_exports);
var import_react2 = require("react");
var import_react_dom = require("react-dom");

// src/canvas.jsx
var import_react = require("react");

// src/tree.js
var branchProjectionKey = "dsh-conversation-tree";
var lineageAnchorProjectionKey = "dsh-conversation-tree-anchor";
var CARD_WIDTH = 264;
var CARD_HEIGHT = 114;
var STACK_HEIGHT = 64;
var H_GAP = 28;
var V_GAP = 42;
var CANVAS_PAD = 36;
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
function activeMainSessionId(list) {
  if (typeof list?.current === "string" && list.current !== "") return list.current;
  const byId = list?.byId ?? {};
  for (const id of Object.keys(byId)) {
    if ((byId[id]?.retainedBy?.mainView ?? 0) > 0) return id;
  }
  return void 0;
}
function familyHintIds(list, sessionId) {
  const byId = list?.byId ?? {};
  if (byId[sessionId] === void 0) return { rootId: sessionId, ids: [sessionId] };
  const orderedIds = Array.isArray(list?.ids) ? list.ids : Object.keys(byId);
  const orderIndex = new Map(orderedIds.map((id, idx) => [id, idx]));
  const childrenByParent = /* @__PURE__ */ new Map();
  const membersByAnchor = /* @__PURE__ */ new Map();
  for (const id of orderedIds) {
    const row = byId[id];
    if (row === void 0 || row.origin === "subagent") continue;
    if (typeof row.parentId === "string" && byId[row.parentId] !== void 0 && byId[row.parentId]?.origin !== "subagent") {
      const group = childrenByParent.get(row.parentId) ?? [];
      group.push(id);
      childrenByParent.set(row.parentId, group);
    }
    const anchor = row.projectionValues?.[lineageAnchorProjectionKey];
    if (typeof anchor === "string" && anchor !== "") {
      const group = membersByAnchor.get(anchor) ?? [];
      group.push(id);
      membersByAnchor.set(anchor, group);
    }
  }
  const component = /* @__PURE__ */ new Set();
  const queue = [sessionId];
  while (queue.length > 0) {
    const id = queue.shift();
    if (component.has(id) || byId[id] === void 0 || byId[id]?.origin === "subagent") continue;
    component.add(id);
    const row = byId[id];
    if (typeof row.parentId === "string" && byId[row.parentId] !== void 0 && byId[row.parentId]?.origin !== "subagent") {
      queue.push(row.parentId);
    }
    for (const childId of childrenByParent.get(id) ?? []) queue.push(childId);
    const anchor = row.projectionValues?.[lineageAnchorProjectionKey];
    if (typeof anchor === "string" && anchor !== "") {
      for (const peerId of membersByAnchor.get(anchor) ?? []) queue.push(peerId);
    }
  }
  const roots = [...component].filter((id) => {
    const parent = byId[id]?.parentId;
    return typeof parent !== "string" || !component.has(parent);
  });
  roots.sort((left, right) => {
    const leftBranch = byId[left]?.projectionValues?.[branchProjectionKey] === left ? 1 : 0;
    const rightBranch = byId[right]?.projectionValues?.[branchProjectionKey] === right ? 1 : 0;
    if (leftBranch !== rightBranch) return leftBranch - rightBranch;
    const leftOrder = orderIndex.get(left) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = orderIndex.get(right) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.localeCompare(right);
  });
  const root = roots[0] ?? sessionId;
  const ids = [];
  const seen = /* @__PURE__ */ new Set();
  const visit = (id) => {
    if (seen.has(id) || !component.has(id)) return;
    seen.add(id);
    ids.push(id);
    for (const childId of childrenByParent.get(id) ?? []) visit(childId);
  };
  visit(root);
  for (const id of roots) visit(id);
  for (const id of component) visit(id);
  return { rootId: root, ids };
}
function isPluginOwnedBranch(byId, branchOwnership, id) {
  return byId[id]?.projectionValues?.[branchProjectionKey] === id || branchOwnership.get(id) === true;
}
function projectSidebarFamilies(list, hostArchivedIds = [], branchOwnership = /* @__PURE__ */ new Map(), detached = {}, rememberedTargets = /* @__PURE__ */ new Map(), labels = {}) {
  const byId = list?.byId ?? {};
  const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(byId);
  const archived = new Set(hostArchivedIds);
  const current = activeMainSessionId(list);
  const rootFor = (id) => {
    const seen = /* @__PURE__ */ new Set();
    let cursor = id;
    while (isPluginOwnedBranch(byId, branchOwnership, cursor) && detached?.[cursor] !== true) {
      if (seen.has(cursor)) return null;
      seen.add(cursor);
      const parent = byId[cursor]?.parentId;
      if (typeof parent !== "string" || byId[parent] === void 0 || byId[parent]?.origin === "subagent") {
        return cursor;
      }
      cursor = parent;
    }
    return cursor;
  };
  const families = /* @__PURE__ */ new Map();
  for (const id of ids) {
    if (byId[id] === void 0 || byId[id]?.origin === "subagent") continue;
    const root = rootFor(id);
    if (root === null) continue;
    const members = families.get(root) ?? [];
    members.push(id);
    families.set(root, members);
  }
  const hiddenIds = /* @__PURE__ */ new Set();
  const projectedById = { ...byId };
  const familyMembersByRep = /* @__PURE__ */ new Map();
  const openTargetByRep = /* @__PURE__ */ new Map();
  let rowMutated = false;
  for (const [root, members] of families) {
    if (members.length < 2) {
      familyMembersByRep.set(root, members);
      openTargetByRep.set(root, root);
      const customLabel = typeof labels?.[root] === "string" && labels[root] !== "" ? labels[root] : void 0;
      if (customLabel !== void 0 && projectedById[root] !== void 0 && projectedById[root].title !== customLabel) {
        projectedById[root] = { ...projectedById[root], title: customLabel };
        rowMutated = true;
      }
      continue;
    }
    const unarchived = members.filter((id) => !archived.has(id));
    const rep = !archived.has(root) ? root : unarchived[0] ?? root;
    for (const id of members) {
      if (id !== rep) {
        hiddenIds.add(id);
        delete projectedById[id];
      }
    }
    const pool = unarchived.length > 0 ? unarchived : members;
    familyMembersByRep.set(rep, pool);
    const activeMember = pool.find((id) => id === current);
    const remembered = rememberedTargets.get(rep);
    const preferredTarget = activeMember ?? (remembered !== void 0 && pool.includes(remembered) ? remembered : void 0) ?? [...pool].sort((left, right) => {
      const byTime = (byId[right]?.updatedAt ?? 0) - (byId[left]?.updatedAt ?? 0);
      return byTime || left.localeCompare(right);
    })[0] ?? rep;
    openTargetByRep.set(rep, preferredTarget);
    const maxUpdatedAt = pool.reduce((best, id) => {
      const time = byId[id]?.updatedAt;
      return Number.isFinite(time) ? Math.max(best, time) : best;
    }, byId[rep]?.updatedAt ?? 0);
    const anyRunning = pool.some((id) => byId[id]?.running === true);
    const maxMainView = pool.reduce(
      (best, id) => Math.max(best, byId[id]?.retainedBy?.mainView ?? 0),
      byId[rep]?.retainedBy?.mainView ?? 0
    );
    const allBlank = pool.every((id) => byId[id]?.blank === true);
    const repRow = byId[rep];
    if (repRow !== void 0) {
      const customRootLabel = typeof labels?.[rep] === "string" && labels[rep] !== "" ? labels[rep] : void 0;
      const inheritedTitle = customRootLabel ?? (typeof repRow.title === "string" && repRow.title !== "" ? repRow.title : pool.map((id) => byId[id]?.title).find((val) => typeof val === "string" && val !== ""));
      projectedById[rep] = {
        ...repRow,
        ...inheritedTitle !== void 0 ? { title: inheritedTitle } : {},
        updatedAt: maxUpdatedAt,
        running: anyRunning,
        blank: allBlank,
        retainedBy: maxMainView !== (repRow.retainedBy?.mainView ?? 0) ? { ...repRow.retainedBy ?? {}, mainView: maxMainView } : repRow.retainedBy
      };
      rowMutated = true;
    }
  }
  const projectedIds = ids.filter((id) => !hiddenIds.has(id));
  const projectedCurrent = current !== void 0 && hiddenIds.has(current) ? [...familyMembersByRep.entries()].find(([, pool]) => pool.includes(current))?.[0] ?? current : list?.current;
  return {
    list: hiddenIds.size === 0 && !rowMutated && projectedCurrent === list?.current ? list : {
      ...list,
      ids: projectedIds,
      byId: projectedById,
      ...list?.current !== void 0 ? { current: projectedCurrent } : {}
    },
    hiddenIds,
    familyMembersByRep,
    openTargetByRep
  };
}
function logicalConversationArchiveIds(list, hostArchivedIds, branchOwnership = /* @__PURE__ */ new Map(), detached = {}) {
  const projected = projectSidebarFamilies(list, hostArchivedIds, branchOwnership, detached);
  const ids = Array.isArray(list?.ids) ? list.ids : Object.keys(list?.byId ?? {});
  const hostSet = new Set(hostArchivedIds);
  return [
    ...hostArchivedIds,
    ...ids.filter((id) => projected.hiddenIds.has(id) && !hostSet.has(id))
  ];
}
function conversationTreeStats(tree) {
  if (tree === null || tree === void 0) return { sessions: 0, turns: 0, forks: 0 };
  let turns = 0;
  let forks = tree.children.length > 1 ? 1 : 0;
  const walk = (node) => {
    turns++;
    if (node.children.length > 1 || (node.terminalSessionIds?.length ?? 0) > 0 && node.children.length > 0) {
      forks++;
    }
    for (const child of node.children) walk(child);
  };
  for (const child of tree.children) walk(child);
  return { sessions: tree.sessionIds.length, turns, forks };
}
function resolveTurnCardTarget(item, currentId, archivedIds) {
  if (!item) return void 0;
  const archived = archivedIds instanceof Set ? archivedIds : new Set(archivedIds ?? []);
  if (item.currentTerminal) return currentId;
  const terminals = Array.isArray(item.terminalSessionIds) ? item.terminalSessionIds : [];
  for (let index = terminals.length - 1; index >= 0; index--) {
    if (terminals[index] !== currentId && !archived.has(terminals[index])) return terminals[index];
  }
  if (item.currentPath) return currentId;
  const sessions = Array.isArray(item.sessionIds) ? item.sessionIds : [];
  for (let index = sessions.length - 1; index >= 0; index--) {
    if (!archived.has(sessions[index])) return sessions[index];
  }
  for (let index = terminals.length - 1; index >= 0; index--) {
    if (terminals[index] !== currentId) return terminals[index];
  }
  return sessions.at(-1);
}
function buildCanvasLayout(tree, options = {}) {
  if (!tree || !Array.isArray(tree.children) || tree.children.length === 0) {
    return { items: [], edges: [], width: 0, height: 0, currentItemId: null, collapsibleCount: 0 };
  }
  const currentId = options.currentId ?? tree.currentId;
  const collapseLongRuns = options.collapseLongRuns !== false;
  const expandedIds = typeof options.expandedStackIds?.has === "function" ? options.expandedStackIds : /* @__PURE__ */ new Set();
  const archived = options.archivedSessionIds instanceof Set ? options.archivedSessionIds : new Set(options.archivedSessionIds ?? []);
  const minChain = options.minChain ?? 3;
  let collapsibleCount = 0;
  function isCollapsiblePassThrough(node, isRootChild, siblingCount) {
    if (siblingCount !== 1) return false;
    if (node.children.length !== 1) return false;
    if (!isRootChild && node.action !== null) return false;
    if (node.label !== null && node.label !== void 0 && node.label !== "") return false;
    if (node.detached === true) return false;
    if ((node.terminalSessionIds?.length ?? 0) > 0) return false;
    return true;
  }
  function compressChildren(nodes, isRootLevel) {
    const out = [];
    for (const node of nodes) {
      if (isCollapsiblePassThrough(node, isRootLevel, nodes.length)) {
        const chain = [node];
        let cursor = node.children[0];
        while (cursor !== void 0 && isCollapsiblePassThrough(cursor, false, 1)) {
          chain.push(cursor);
          cursor = cursor.children[0];
        }
        if (chain.length >= minChain) {
          collapsibleCount++;
          const stackId = `stack-${chain[0].id}-${chain.at(-1).id}`;
          if (collapseLongRuns && !expandedIds.has(stackId)) {
            const tailChildren = cursor !== void 0 ? compressChildren([cursor], false) : [];
            const allSessionIds = [...new Set(chain.flatMap((item) => item.sessionIds))];
            out.push({
              kind: "stack",
              id: stackId,
              startTurn: chain[0].turn,
              endTurn: chain.at(-1).turn,
              count: chain.length,
              firstPrompt: chain[0].userText,
              currentPath: allSessionIds.includes(currentId),
              currentTerminal: false,
              allArchived: allSessionIds.length > 0 && allSessionIds.every((id) => archived.has(id)),
              sessionIds: allSessionIds,
              turns: chain,
              children: tailChildren
            });
            continue;
          }
        }
      }
      const sessionIds = Array.isArray(node.sessionIds) ? node.sessionIds : [];
      const terminalSessionIds = Array.isArray(node.terminalSessionIds) ? node.terminalSessionIds : [];
      out.push({
        kind: "turn",
        ...node,
        currentPath: sessionIds.includes(currentId),
        currentTerminal: terminalSessionIds.includes(currentId),
        allArchived: sessionIds.length > 0 && sessionIds.every((id) => archived.has(id)),
        archivedTerminalIds: terminalSessionIds.filter((id) => archived.has(id)),
        children: compressChildren(node.children, false)
      });
    }
    return out;
  }
  const visualRoots = compressChildren(tree.children, true);
  const items = [];
  const edges = [];
  let leafCursorX = 0;
  let maxRight = 0;
  let maxBottom = 0;
  let currentItemId = null;
  function place(node, topY) {
    const width = CARD_WIDTH;
    const height = node.kind === "stack" ? STACK_HEIGHT : CARD_HEIGHT;
    const nextTopY = topY + height + V_GAP;
    let centerX;
    if (node.children.length === 0) {
      centerX = leafCursorX + width / 2;
      leafCursorX += width + H_GAP;
    } else {
      const childCenters = node.children.map((child) => place(child, nextTopY));
      centerX = (childCenters[0] + childCenters.at(-1)) / 2;
    }
    const x = Math.round(CANVAS_PAD + centerX - width / 2);
    const y = Math.round(CANVAS_PAD + topY);
    maxRight = Math.max(maxRight, x + width + CANVAS_PAD);
    maxBottom = Math.max(maxBottom, y + height + CANVAS_PAD);
    if (node.currentTerminal) currentItemId = node.id;
    else if (currentItemId === null && node.currentPath) currentItemId = node.id;
    const placed = { ...node, x, y, width, height };
    items.push(placed);
    for (const child of node.children) {
      const placedChild = items.find((candidate) => candidate.id === child.id);
      if (placedChild !== void 0) {
        const x1 = x + width / 2;
        const y1 = y + height;
        const x2 = placedChild.x + placedChild.width / 2;
        const y2 = placedChild.y;
        const midY = (y1 + y2) / 2;
        edges.push({
          id: `${node.id}->${placedChild.id}`,
          d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
          active: Boolean(node.currentPath && placedChild.currentPath),
          waiting: Boolean(placedChild.waiting),
          archived: Boolean(placedChild.allArchived)
        });
      }
    }
    return centerX;
  }
  for (const root of visualRoots) {
    place(root, 0);
  }
  items.sort((left, right) => left.y - right.y || left.x - right.x);
  return {
    items,
    edges,
    width: Math.max(maxRight, CARD_WIDTH + CANVAS_PAD * 2),
    height: Math.max(maxBottom, CARD_HEIGHT + CANVAS_PAD * 2),
    currentItemId,
    collapsibleCount
  };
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
function formatShortModel(model) {
  if (typeof model !== "string" || model.trim() === "") return null;
  const raw = model.trim();
  const slash = raw.lastIndexOf("/");
  const base = slash >= 0 ? raw.slice(slash + 1) : raw;
  return base.length > 22 ? `${base.slice(0, 20)}\u2026` : base;
}

// src/canvas.jsx
var import_jsx_runtime = require("react/jsx-runtime");
var MIN_SCALE = 0.35;
var MAX_SCALE = 1.6;
function clamp(min, value, max) {
  return Math.min(max, Math.max(min, value));
}
function CanvasIcon({ kind }) {
  const paths = kind === "fit" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 7V3h4M15 7V3h-4M3 11v4h4M15 11v4h-4" }) : kind === "locate" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "9", cy: "9", r: "3.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9 2v2.5M9 13.5V16M2 9h2.5M13.5 9H16" })
  ] }) : kind === "collapse" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "3", y: "3.5", width: "12", height: "4", rx: "1" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M5 10.5h8M6.5 13.5h5" })
  ] }) : kind === "more" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "4.5", cy: "9", r: "1", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "9", cy: "9", r: "1", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "13.5", cy: "9", r: "1", fill: "currentColor", stroke: "none" })
  ] }) : kind === "close" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m4.5 4.5 9 9M13.5 4.5l-9 9" }) : kind === "plus" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9 4v10M4 9h10" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4 9h10" });
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { className: "ct-icon", viewBox: "0 0 18 18", "aria-hidden": "true", children: paths });
}
function StackCard({ item, onExpand, t }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "button",
    {
      type: "button",
      className: "ct-stackCard",
      "data-current-path": item.currentPath ? "true" : "false",
      "data-archived": item.allArchived ? "true" : "false",
      style: {
        insetInlineStart: `${String(item.x)}px`,
        insetBlockStart: `${String(item.y)}px`,
        inlineSize: `${String(item.width)}px`,
        blockSize: `${String(item.height)}px`
      },
      onClick: onExpand,
      "aria-label": t("canvas.expandTurns", { start: String(item.startTurn), end: String(item.endTurn) }),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-stackHeader", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-turnRange", children: t("canvas.turnRange", { start: String(item.startTurn), end: String(item.endTurn) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-stackCount", children: t("canvas.collapsedCount", { count: String(item.count) }) })
        ] }),
        item.firstPrompt !== "" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-stackPreview", children: item.firstPrompt })
      ]
    }
  );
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
  t
}) {
  const [renaming, setRenaming] = (0, import_react.useState)(false);
  const [draftLabel, setDraftLabel] = (0, import_react.useState)(item.label ?? "");
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [menuError, setMenuError] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!menuOpen) {
      setRenaming(false);
      setDraftLabel(item.label ?? "");
      setMenuError(null);
    }
  }, [menuOpen, item.label]);
  const targetSession = resolveTurnCardTarget(item, currentId, archivedSet);
  const isTargetArchived = targetSession !== void 0 && archivedSet.has(targetSession);
  const archivedTerminalId = !isTargetArchived ? (item.archivedTerminalIds ?? []).findLast((id) => id !== currentId && archivedSet.has(id)) : void 0;
  const archivedActionSessionId = isTargetArchived ? targetSession : archivedTerminalId;
  const hasOtherSessionEnd = !item.currentTerminal && item.children.length > 0 && item.terminalSessionIds.some((id) => id !== currentId && !archivedSet.has(id));
  const hasArchivedOnlySessionEnd = !item.currentTerminal && item.children.length > 0 && !hasOtherSessionEnd && archivedTerminalId !== void 0;
  const previewSelected = previewSessionId !== null && isTargetArchived && item.sessionIds.includes(previewSessionId);
  const actionBadge = item.action === "edit-user" ? t("badge.editUser") : item.action === "edit-assistant" ? t("badge.editAssistant") : item.action === "regenerate" ? t("badge.regenerate") : item.action === "fork" ? t("badge.fork") : null;
  const shortModel = formatShortModel(item.model);
  const turnLabel = item.waiting ? t("canvas.forkPendingTurn") : t("tree.turn", { count: String(item.turn) });
  const promptSummary = item.waiting ? item.sessionTitle || t("canvas.forkWaitingPrompt") : item.samePromptAsParent ? t("canvas.samePrompt") : item.userText !== "" ? item.userText : item.userNonText ? t("message.nonText") : "\u2014";
  const replySummary = item.waiting ? t("canvas.forkWaitingBody") : item.pending ? t("canvas.generating") : item.assistantText !== "" ? item.assistantText : item.assistantNonText ? t("message.nonText") : item.completed ? "\u2014" : t("canvas.generating");
  const openLabel = isTargetArchived ? item.waiting ? t("canvas.openArchivedFork", { text: promptSummary }) : t("canvas.openArchivedTurn", { turn: String(item.turn), text: item.userText || replySummary }) : item.waiting ? t("canvas.openFork", { text: promptSummary }) : t("canvas.openTurn", { turn: String(item.turn), text: item.userText || replySummary });
  const saveLabel = async (nextLabel) => {
    setBusy(true);
    setMenuError(null);
    try {
      await onRenameBranch(item.ownerSessionId, nextLabel);
      setRenaming(false);
      onCloseMenu();
    } catch (error) {
      setMenuError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const toggleDetach = async () => {
    setBusy(true);
    setMenuError(null);
    try {
      await onToggleDetach(item.ownerSessionId, !item.detached);
      onCloseMenu();
    } catch (error) {
      setMenuError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const unarchiveFromMenu = async () => {
    if (archivedActionSessionId === void 0) return;
    setBusy(true);
    setMenuError(null);
    try {
      await onUnarchiveBranch(archivedActionSessionId);
      onCloseMenu();
    } catch (error) {
      setMenuError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "article",
    {
      className: "ct-turnCard",
      "data-current-path": item.currentPath ? "true" : "false",
      "data-current-terminal": item.currentTerminal ? "true" : "false",
      "data-waiting": item.waiting ? "true" : "false",
      "data-archived": isTargetArchived ? "true" : "false",
      "data-preview-selected": previewSelected ? "true" : "false",
      "data-action": item.action ?? void 0,
      "data-menu-open": menuOpen ? "true" : "false",
      style: {
        insetInlineStart: `${String(item.x)}px`,
        insetBlockStart: `${String(item.y)}px`,
        inlineSize: `${String(item.width)}px`,
        blockSize: `${String(item.height)}px`
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "button",
          {
            type: "button",
            className: "ct-turnCardMain",
            "aria-current": item.currentTerminal ? "page" : void 0,
            "aria-label": openLabel,
            onClick: () => {
              if (targetSession === void 0) return;
              const targetTurn = item.waiting ? null : item.turn;
              if (isTargetArchived) onPreviewArchived(targetSession, targetTurn);
              else onOpenTurn(targetSession, targetTurn);
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-cardHeader", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-turnBadge", children: turnLabel }),
                isTargetArchived && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "archived", children: t("badge.archived") }),
                !item.waiting && actionBadge !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": item.action, children: actionBadge }),
                shortModel !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "model", title: item.model, children: shortModel }),
                hasOtherSessionEnd && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "session-end", children: t("badge.sessionEnd") }),
                hasArchivedOnlySessionEnd && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "archived-end", children: t("badge.archivedEnd") }),
                item.currentTerminal && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "current", children: t("badge.current") })
              ] }),
              (item.label !== null || item.detached) && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "ct-cardMetaRow", children: [
                item.label !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-branchLabelPill", title: item.label, children: item.label }),
                item.detached && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "detached", children: t("badge.detached") })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-cardPrompt", "data-same": item.samePromptAsParent ? "true" : "false", children: promptSummary }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-cardReply", "data-pending": item.pending || item.waiting ? "true" : "false", children: replySummary })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "ct-cardMenuBtn",
            "aria-label": t("canvas.branchMenu"),
            "aria-expanded": menuOpen,
            onClick: (event) => {
              event.stopPropagation();
              onToggleMenu();
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "more" })
          }
        ),
        menuOpen && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "div",
          {
            className: "ct-cardPopover",
            role: "dialog",
            "aria-label": t("canvas.branchMenu"),
            onClick: (event) => event.stopPropagation(),
            onKeyDown: (event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                onCloseMenu();
              }
            },
            children: [
              renaming ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                "form",
                {
                  className: "ct-renameForm",
                  onSubmit: (event) => {
                    event.preventDefault();
                    void saveLabel(draftLabel);
                  },
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", { className: "ct-renameLabel", htmlFor: `ct-rename-${item.id}`, children: t("canvas.branchNameLabel") }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                      "input",
                      {
                        id: `ct-rename-${item.id}`,
                        className: "ct-renameInput",
                        type: "text",
                        maxLength: 80,
                        value: draftLabel,
                        autoFocus: true,
                        disabled: busy,
                        onChange: (event) => setDraftLabel(event.target.value)
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-renameActions", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "ct-popoverSecondaryBtn",
                          disabled: busy,
                          onClick: () => setRenaming(false),
                          children: t("editor.cancel")
                        }
                      ),
                      item.label !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "ct-popoverSecondaryBtn",
                          disabled: busy,
                          onClick: () => {
                            void saveLabel("");
                          },
                          children: t("canvas.clearName")
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                        "button",
                        {
                          type: "submit",
                          className: "ct-popoverPrimaryBtn",
                          disabled: busy,
                          children: t("canvas.saveName")
                        }
                      )
                    ] })
                  ]
                }
              ) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-popoverMenu", children: [
                archivedActionSessionId !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                    "button",
                    {
                      type: "button",
                      className: "ct-popoverItem",
                      disabled: busy,
                      onClick: () => {
                        onCloseMenu();
                        onPreviewArchived(archivedActionSessionId, item.waiting ? null : item.turn);
                      },
                      children: t("canvas.viewArchived")
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                    "button",
                    {
                      type: "button",
                      className: "ct-popoverItem",
                      disabled: busy,
                      onClick: () => {
                        void unarchiveFromMenu();
                      },
                      children: busy ? t("canvas.unarchiving") : t("canvas.unarchiveBranch")
                    }
                  )
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "ct-popoverItem",
                    disabled: busy,
                    onClick: () => {
                      setDraftLabel(item.label ?? "");
                      setRenaming(true);
                    },
                    children: item.label !== null ? t("canvas.editBranchName") : t("canvas.nameBranch")
                  }
                ),
                item.canDetach && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "ct-popoverItem",
                    disabled: busy,
                    onClick: () => {
                      void toggleDetach();
                    },
                    children: item.detached ? t("canvas.reattachBranch") : t("canvas.promoteBranch")
                  }
                )
              ] }),
              menuError !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-popoverError", role: "alert", children: menuError })
            ]
          }
        )
      ]
    }
  );
}
function ArchivedSessionPreviewDrawer({
  target,
  isArchived,
  escapeDisabled,
  loadSessionPreview,
  onUnarchiveBranch,
  onOpenSession,
  onClose,
  t
}) {
  const bodyRef = (0, import_react.useRef)(null);
  const [state, setState] = (0, import_react.useState)({ sessionId: target.sessionId, status: "loading", data: null, error: null });
  const [unarchiving, setUnarchiving] = (0, import_react.useState)(false);
  const [actionError, setActionError] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    let alive = true;
    setActionError(null);
    setState({ sessionId: target.sessionId, status: "loading", data: null, error: null });
    if (typeof loadSessionPreview !== "function") {
      setState({ sessionId: target.sessionId, status: "error", data: null, error: "preview loader unavailable" });
      return () => {
        alive = false;
      };
    }
    void loadSessionPreview(target.sessionId).then((result) => {
      if (!alive) return;
      if (!result?.ok || !result.value) {
        setState({
          sessionId: target.sessionId,
          status: "error",
          data: null,
          error: result?.error?.message ?? "unknown error"
        });
        return;
      }
      setState({ sessionId: target.sessionId, status: "ready", data: result.value, error: null });
    }).catch((cause) => {
      if (!alive) return;
      setState({
        sessionId: target.sessionId,
        status: "error",
        data: null,
        error: cause instanceof Error ? cause.message : String(cause)
      });
    });
    return () => {
      alive = false;
    };
  }, [target.sessionId, loadSessionPreview]);
  (0, import_react.useEffect)(() => {
    if (state.status !== "ready" || state.sessionId !== target.sessionId || !Number.isSafeInteger(target.turn)) return;
    const row = bodyRef.current?.querySelector?.(`[data-preview-turn="${String(target.turn)}"]`);
    row?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [state.status, state.sessionId, target.sessionId, target.turn, target.nonce]);
  (0, import_react.useEffect)(() => {
    if (escapeDisabled || typeof document === "undefined") return void 0;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [escapeDisabled, onClose]);
  const handleUnarchive = async () => {
    setUnarchiving(true);
    setActionError(null);
    try {
      await onUnarchiveBranch(target.sessionId);
    } catch (cause) {
      setActionError(t("preview.unarchiveError", {
        message: cause instanceof Error ? cause.message : String(cause)
      }));
    } finally {
      setUnarchiving(false);
    }
  };
  const preview = state.sessionId === target.sessionId ? state.data : null;
  const heading = preview?.label || preview?.title || t("preview.titleFallback");
  const turns = preview?.turns ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "aside",
    {
      className: "ct-previewDrawer",
      role: "region",
      "aria-label": heading,
      "data-archived": isArchived ? "true" : "false",
      onClick: (event) => event.stopPropagation(),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", { className: "ct-previewHeader", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-previewHeadingWrap", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "ct-previewTitle", title: heading, children: heading }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-previewMeta", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": isArchived ? "archived" : "restored", children: isArchived ? t("preview.readOnlyBadge") : t("preview.restoredBadge") }),
              state.status === "ready" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-previewCount", children: t("preview.turnCount", { count: String(turns.length) }) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-previewHeaderActions", children: [
            isArchived ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-previewActionBtn",
                "data-primary": "true",
                disabled: unarchiving,
                onClick: () => {
                  void handleUnarchive();
                },
                children: unarchiving ? t("preview.unarchiving") : t("preview.unarchive")
              }
            ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-previewActionBtn",
                "data-primary": "true",
                onClick: () => {
                  onClose();
                  onOpenSession(target.sessionId, target.turn);
                },
                children: t("preview.openSession")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-previewCloseBtn",
                "aria-label": t("preview.close"),
                title: t("preview.close"),
                onClick: onClose,
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "close" })
              }
            )
          ] })
        ] }),
        actionError !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-previewBannerError", role: "alert", children: actionError }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { ref: bodyRef, className: "ct-previewBody", children: [
          state.status === "loading" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-previewState", children: t("preview.loading") }),
          state.status === "error" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-previewState", "data-error": "true", role: "alert", children: t("preview.error", { message: state.error }) }),
          state.status === "ready" && turns.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "ct-previewState", children: t("preview.empty") }),
          state.status === "ready" && turns.map((turn) => {
            const shortModel = formatShortModel(turn.model);
            return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "section",
              {
                className: "ct-previewTurn",
                "data-preview-turn": String(turn.turn),
                "data-focused": target.turn === turn.turn ? "true" : "false",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-previewTurnHeader", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-turnBadge", children: t("tree.turn", { count: String(turn.turn) }) }),
                    shortModel !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "model", title: turn.model, children: shortModel }),
                    !turn.completed && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", "data-kind": "incomplete", children: t("preview.incomplete") })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-previewMessages", children: turn.messages.map((message, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                    "div",
                    {
                      className: "ct-previewMessage",
                      "data-role": message.role,
                      children: [
                        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-previewRole", children: [
                          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: message.role === "user" ? t("preview.roleUser") : t("preview.roleAssistant") }),
                          message.attachments > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-chip", children: t("preview.attachments", { count: String(message.attachments) }) })
                        ] }),
                        message.toolCalls.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-previewTools", children: t("preview.toolCalls", { names: message.toolCalls.join(", ") }) }),
                        message.text !== "" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-previewText", children: message.text })
                      ]
                    },
                    `${String(turn.turn)}-${message.role}-${String(index)}`
                  )) })
                ]
              },
              turn.turn
            );
          })
        ] })
      ]
    }
  );
}
function ConversationTreeCanvas({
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
  t
}) {
  const viewportRef = (0, import_react.useRef)(null);
  const dragState = (0, import_react.useRef)(null);
  const initializedRootRef = (0, import_react.useRef)(null);
  const [collapseLongRuns, setCollapseLongRuns] = (0, import_react.useState)(true);
  const [expandedStackIds, setExpandedStackIds] = (0, import_react.useState)(() => /* @__PURE__ */ new Set());
  const [openMenuCardId, setOpenMenuCardId] = (0, import_react.useState)(null);
  const [previewTarget, setPreviewTarget] = (0, import_react.useState)(() => initialPreviewTarget);
  const [transform, setTransform] = (0, import_react.useState)({ x: 24, y: 56, scale: 1 });
  const [dragging, setDragging] = (0, import_react.useState)(false);
  const archivedSet = (0, import_react.useMemo)(
    () => archivedSessionIds instanceof Set ? archivedSessionIds : new Set(archivedSessionIds ?? []),
    [archivedSessionIds]
  );
  (0, import_react.useEffect)(() => {
    if (initialPreviewTarget !== null) setPreviewTarget(initialPreviewTarget);
  }, [initialPreviewTarget]);
  const layout = (0, import_react.useMemo)(
    () => buildCanvasLayout(tree, {
      currentId: sessionId,
      collapseLongRuns,
      expandedStackIds,
      archivedSessionIds: archivedSet
    }),
    [tree, sessionId, collapseLongRuns, expandedStackIds, archivedSet]
  );
  const stats = (0, import_react.useMemo)(() => conversationTreeStats(tree), [tree]);
  const TOP_RESERVE = 56;
  const BOTTOM_RESERVE = 132;
  const openArchivedPreview = (0, import_react.useCallback)((targetSessionId, turn) => {
    setOpenMenuCardId(null);
    setPreviewTarget({
      sessionId: targetSessionId,
      turn: Number.isSafeInteger(turn) ? turn : null,
      nonce: Date.now() + Math.random()
    });
  }, []);
  const closeArchivedPreview = (0, import_react.useCallback)(() => {
    setPreviewTarget(null);
  }, []);
  const fitCanvas = (0, import_react.useCallback)(() => {
    const el = viewportRef.current;
    if (!el || layout.items.length === 0) return;
    const vw = el.clientWidth || 800;
    const vh = el.clientHeight || 600;
    const availW = Math.max(240, vw - 32);
    const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE);
    const scale = clamp(MIN_SCALE, Math.min(availW / layout.width, availH / layout.height, 1), 1);
    const x = Math.round((vw - layout.width * scale) / 2);
    const y = Math.round(TOP_RESERVE + Math.max(8, (availH - layout.height * scale) / 2));
    setTransform({ x, y, scale });
  }, [layout]);
  const focusCurrent = (0, import_react.useCallback)(() => {
    const el = viewportRef.current;
    if (!el || layout.items.length === 0) return;
    const target = layout.items.find((item) => item.id === layout.currentItemId) ?? layout.items.at(-1);
    if (!target) return;
    const vw = el.clientWidth || 800;
    const vh = el.clientHeight || 600;
    const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE);
    const scale = clamp(0.75, transform.scale, 1.1);
    const x = Math.round(vw / 2 - (target.x + target.width / 2) * scale);
    const y = Math.round(TOP_RESERVE + availH / 2 - (target.y + target.height / 2) * scale);
    setTransform({ x, y, scale });
  }, [layout, transform.scale]);
  (0, import_react.useEffect)(() => {
    if (!tree || layout.items.length === 0) return;
    if (initializedRootRef.current === tree.rootSessionId) return;
    initializedRootRef.current = tree.rootSessionId;
    setPreviewTarget((prev) => prev !== null && tree.sessionIds.includes(prev.sessionId) ? prev : null);
    const el = viewportRef.current;
    if (!el) return;
    const vw = el.clientWidth || 800;
    const vh = el.clientHeight || 600;
    const availH = Math.max(180, vh - TOP_RESERVE - BOTTOM_RESERVE);
    const fitScale = Math.min((vw - 32) / layout.width, availH / layout.height, 1);
    if (fitScale >= 0.6) {
      fitCanvas();
    } else {
      const target = layout.items.find((item) => item.id === layout.currentItemId) ?? layout.items.at(-1);
      const scale = 0.88;
      setTransform({
        x: Math.round(vw / 2 - (target.x + target.width / 2) * scale),
        y: Math.round(TOP_RESERVE + availH / 2 - (target.y + target.height / 2) * scale),
        scale
      });
    }
  }, [tree, layout, fitCanvas]);
  (0, import_react.useEffect)(() => {
    if (openMenuCardId === null || typeof document === "undefined") return void 0;
    const close = () => setOpenMenuCardId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [openMenuCardId]);
  const adjustZoom = (delta) => {
    const el = viewportRef.current;
    setTransform((prev) => {
      const nextScale = clamp(MIN_SCALE, Math.round((prev.scale + delta) * 20) / 20, MAX_SCALE);
      if (nextScale === prev.scale || !el) return prev;
      const cx = el.clientWidth / 2;
      const cy = el.clientHeight / 2;
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: Math.round(cx - (cx - prev.x) * ratio),
        y: Math.round(cy - (cy - prev.y) * ratio)
      };
    });
  };
  const onWheel = (event) => {
    if (event.target?.closest?.(".ct-previewDrawer")) return;
    const el = viewportRef.current;
    if (!el) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      setTransform((prev) => {
        const nextScale = clamp(MIN_SCALE, prev.scale * factor, MAX_SCALE);
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: px - (px - prev.x) * ratio,
          y: py - (py - prev.y) * ratio
        };
      });
      return;
    }
    setTransform((prev) => ({
      ...prev,
      x: prev.x - event.deltaX,
      y: prev.y - event.deltaY
    }));
  };
  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    if (event.target?.closest?.("button, input, form, .ct-cardPopover, .ct-canvasToolbar, .ct-previewDrawer")) return;
    setOpenMenuCardId(null);
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: transform.x,
      originY: transform.y
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const drag = dragState.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setTransform((prev) => ({
      ...prev,
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY)
    }));
  };
  const stopDrag = (event) => {
    if (dragState.current?.pointerId === event.pointerId) {
      dragState.current = null;
      setDragging(false);
    }
  };
  if (status === "loading" && !tree) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-page", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-empty", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("tree.loading") }) }) });
  }
  if (status === "error" && !tree) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-page", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-empty", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("tree.error", { message: error }) }) }) });
  }
  if (!tree || tree.children.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "ct-page", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: t("tree.emptyTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("tree.emptyBody") })
    ] }) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      ref: viewportRef,
      className: "ct-canvasViewport",
      "data-dragging": dragging ? "true" : "false",
      onWheel,
      onPointerDown,
      onPointerMove,
      onPointerUp: stopDrag,
      onPointerCancel: stopDrag,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-canvasTopBar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-canvasSummary", "aria-live": "polite", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("tree.sessions", { count: String(stats.sessions) }) }),
            stats.forks > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-summaryDot", "aria-hidden": "true", children: "\xB7" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("tree.forks", { count: String(stats.forks) }) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ct-canvasToolbar", role: "toolbar", "aria-label": t("canvas.toolbar"), children: [
            (layout.collapsibleCount > 0 || expandedStackIds.size > 0) && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "button",
              {
                type: "button",
                className: "ct-toolBtn",
                "data-active": collapseLongRuns && expandedStackIds.size === 0 ? "true" : "false",
                onClick: () => {
                  if (collapseLongRuns && expandedStackIds.size === 0) {
                    setCollapseLongRuns(false);
                  } else {
                    setExpandedStackIds(/* @__PURE__ */ new Set());
                    setCollapseLongRuns(true);
                  }
                },
                title: collapseLongRuns && expandedStackIds.size === 0 ? t("canvas.expandAll") : t("canvas.collapseRuns"),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "collapse" }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: collapseLongRuns && expandedStackIds.size === 0 ? t("canvas.expandAll") : t("canvas.collapseRuns") })
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-toolBtn",
                onClick: focusCurrent,
                title: t("canvas.locateCurrent"),
                "aria-label": t("canvas.locateCurrent"),
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "locate" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-toolBtn",
                onClick: fitCanvas,
                title: t("canvas.fitView"),
                "aria-label": t("canvas.fitView"),
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "fit" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-toolDivider", "aria-hidden": "true" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-toolBtn",
                onClick: () => adjustZoom(-0.15),
                disabled: transform.scale <= MIN_SCALE,
                "aria-label": t("canvas.zoomOut"),
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "minus" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ct-zoomReadout", children: `${String(Math.round(transform.scale * 100))}%` }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "ct-toolBtn",
                onClick: () => adjustZoom(0.15),
                disabled: transform.scale >= MAX_SCALE,
                "aria-label": t("canvas.zoomIn"),
                children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasIcon, { kind: "plus" })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "div",
          {
            className: "ct-canvasStage",
            style: {
              inlineSize: `${String(layout.width)}px`,
              blockSize: `${String(layout.height)}px`,
              transform: `translate3d(${String(Math.round(transform.x))}px, ${String(Math.round(transform.y))}px, 0) scale(${String(transform.scale)})`
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "svg",
                {
                  className: "ct-canvasEdges",
                  width: layout.width,
                  height: layout.height,
                  viewBox: `0 0 ${String(layout.width)} ${String(layout.height)}`,
                  "aria-hidden": "true",
                  children: layout.edges.map((edge) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                    "path",
                    {
                      d: edge.d,
                      className: "ct-canvasEdge",
                      "data-active": edge.active ? "true" : "false",
                      "data-waiting": edge.waiting ? "true" : "false",
                      "data-archived": edge.archived ? "true" : "false"
                    },
                    edge.id
                  ))
                }
              ),
              layout.items.map((item) => item.kind === "stack" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                StackCard,
                {
                  item,
                  t,
                  onExpand: () => {
                    setExpandedStackIds((prev) => {
                      const next = new Set(prev);
                      next.add(item.id);
                      return next;
                    });
                  }
                },
                item.id
              ) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                TurnCard,
                {
                  item,
                  currentId: sessionId,
                  archivedSet,
                  previewSessionId: previewTarget?.sessionId ?? null,
                  menuOpen: openMenuCardId === item.id,
                  onToggleMenu: () => setOpenMenuCardId((prev) => prev === item.id ? null : item.id),
                  onCloseMenu: () => setOpenMenuCardId(null),
                  onOpenTurn,
                  onPreviewArchived: openArchivedPreview,
                  onUnarchiveBranch: onUnarchiveBranch ?? (async () => {
                  }),
                  onRenameBranch,
                  onToggleDetach,
                  t
                },
                item.id
              ))
            ]
          }
        ),
        previewTarget !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          ArchivedSessionPreviewDrawer,
          {
            target: previewTarget,
            isArchived: archivedSet.has(previewTarget.sessionId),
            escapeDisabled: openMenuCardId !== null,
            loadSessionPreview,
            onUnarchiveBranch: onUnarchiveBranch ?? (async () => {
            }),
            onOpenSession: onOpenTurn,
            onClose: closeArchivedPreview,
            t
          }
        )
      ]
    }
  );
}

// src/client.jsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var NS = "dsh-conversation-tree";
var zh = {
  "view.tree": "\u6811",
  "tree.emptyTitle": "\u6682\u65E0\u5BF9\u8BDD\u8F6E\u6B21",
  "tree.emptyBody": "\u53D1\u9001\u7B2C\u4E00\u6761\u6D88\u606F\u540E\u5373\u53EF\u5728\u6B64\u67E5\u770B\u5BF9\u8BDD\u6811\u4E0E\u5206\u652F\u3002",
  "tree.loading": "\u6B63\u5728\u8BFB\u53D6\u5BF9\u8BDD\u6811\u2026",
  "tree.error": "\u65E0\u6CD5\u8BFB\u53D6\u5BF9\u8BDD\u6811\uFF1A{message}",
  "tree.sessions": "{count} \u4E2A\u5206\u652F\u7248\u672C",
  "tree.forks": "{count} \u5904\u5206\u53C9",
  "tree.turn": "\u7B2C {count} \u8F6E",
  "message.nonText": "\u9644\u4EF6\u6D88\u606F",
  "action.regenerate": "\u91CD\u65B0\u751F\u6210",
  "action.regenerateWithModel": "\u6362\u6A21\u578B\u91CD\u65B0\u751F\u6210",
  "action.editUser": "\u7F16\u8F91\u63D0\u95EE",
  "action.editAssistant": "\u7F16\u8F91\u56DE\u7B54",
  "action.working": "\u6B63\u5728\u521B\u5EFA\u5206\u652F\u2026",
  "branch.label": "\u5207\u6362\u6B64\u6D88\u606F\u7684\u5206\u652F",
  "branch.previous": "\u4E0A\u4E00\u4E2A\u5206\u652F",
  "branch.next": "\u4E0B\u4E00\u4E2A\u5206\u652F",
  "branch.error": "\u65E0\u6CD5\u5207\u6362\u5206\u652F\uFF1A{message}",
  "branch.archivedError": "\u8BE5\u5206\u652F\u5DF2\u5F52\u6863\uFF0C\u8BF7\u5148\u53D6\u6D88\u5F52\u6863\u540E\u518D\u6253\u5F00\u3002",
  "badge.editUser": "\u6539\u63D0\u95EE",
  "badge.editAssistant": "\u6539\u56DE\u590D",
  "badge.regenerate": "\u91CD\u8DD1",
  "badge.fork": "\u72EC\u7ACB\u5206\u652F",
  "badge.edited": "\u5DF2\u7F16\u8F91",
  "badge.current": "\u5F53\u524D",
  "badge.detached": "\u72EC\u7ACB\u4FA7\u680F",
  "badge.sessionEnd": "\u4F1A\u8BDD\u7EC8\u70B9",
  "badge.archived": "\u5DF2\u5F52\u6863",
  "badge.archivedEnd": "\u5DF2\u5F52\u6863\u7EC8\u70B9",
  "editor.help": "\u4FDD\u5B58\u4E3A\u65B0\u5206\u652F\uFF0C\u539F\u5BF9\u8BDD\u4FDD\u6301\u4E0D\u53D8",
  "editor.model": "\u6A21\u578B",
  "editor.effort": "\u63A8\u7406\u5F3A\u5EA6",
  "editor.effortDefault": "\u9ED8\u8BA4",
  "editor.modelLoading": "\u6B63\u5728\u8BFB\u53D6\u53EF\u7528\u6A21\u578B\u2026",
  "editor.modelUnavailable": "\u6CA1\u6709\u53EF\u7528\u6A21\u578B",
  "editor.modelError": "\u65E0\u6CD5\u8BFB\u53D6\u6A21\u578B\uFF1A{message}",
  "editor.cancel": "\u53D6\u6D88",
  "editor.save": "\u4FDD\u5B58\u4E3A\u65B0\u5206\u652F",
  "error.blank": "\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002",
  "error.branch": "\u65E0\u6CD5\u521B\u5EFA\u5206\u652F\uFF1A{message}",
  "modelMenu.title": "\u9009\u62E9\u6A21\u578B\u91CD\u8DD1\u6B64\u8F6E",
  "canvas.toolbar": "\u5BF9\u8BDD\u6811\u753B\u5E03\u5DE5\u5177\u680F",
  "canvas.turnRange": "\u7B2C {start}\u2013{end} \u8F6E",
  "canvas.collapsedCount": "{count} \u8F6E\u672A\u5206\u53C9 \xB7 \u70B9\u51FB\u5C55\u5F00",
  "canvas.expandTurns": "\u5C55\u5F00\u7B2C {start} \u81F3 {end} \u8F6E",
  "canvas.collapseRuns": "\u6298\u53E0\u957F\u6BB5",
  "canvas.expandAll": "\u5C55\u5F00\u5168\u90E8",
  "canvas.locateCurrent": "\u5B9A\u4F4D\u5F53\u524D\u5206\u652F",
  "canvas.fitView": "\u9002\u5E94\u753B\u5E03",
  "canvas.zoomIn": "\u653E\u5927\u753B\u5E03",
  "canvas.zoomOut": "\u7F29\u5C0F\u753B\u5E03",
  "canvas.samePrompt": "\u540C\u539F\u63D0\u95EE",
  "canvas.generating": "\u6B63\u5728\u751F\u6210\u2026",
  "canvas.forkPendingTurn": "\u65B0\u5206\u652F",
  "canvas.forkWaitingPrompt": "\u65B0\u5BF9\u8BDD\u5206\u652F",
  "canvas.forkWaitingBody": "\u5C1A\u672A\u53D1\u9001\u65B0\u6D88\u606F\uFF0C\u70B9\u51FB\u5207\u6362\u7EE7\u7EED",
  "canvas.openTurn": "\u6253\u5F00\u7B2C {turn} \u8F6E\uFF1A{text}",
  "canvas.openFork": "\u6253\u5F00\u72EC\u7ACB\u5206\u652F\uFF1A{text}",
  "canvas.openArchivedTurn": "\u53EA\u8BFB\u67E5\u770B\u5DF2\u5F52\u6863\u7B2C {turn} \u8F6E\uFF1A{text}",
  "canvas.openArchivedFork": "\u53EA\u8BFB\u67E5\u770B\u5DF2\u5F52\u6863\u5206\u652F\uFF1A{text}",
  "canvas.viewArchived": "\u53EA\u8BFB\u67E5\u770B\u5DF2\u5F52\u6863\u5BF9\u8BDD",
  "canvas.unarchiveBranch": "\u53D6\u6D88\u5F52\u6863",
  "canvas.unarchiving": "\u6B63\u5728\u53D6\u6D88\u5F52\u6863\u2026",
  "canvas.branchMenu": "\u5206\u652F\u64CD\u4F5C",
  "canvas.nameBranch": "\u547D\u540D\u6B64\u5206\u652F",
  "canvas.editBranchName": "\u4FEE\u6539\u5206\u652F\u540D\u79F0",
  "canvas.branchNameLabel": "\u5206\u652F\u540D\u79F0",
  "canvas.saveName": "\u4FDD\u5B58",
  "canvas.clearName": "\u6E05\u9664",
  "canvas.promoteBranch": "\u63D0\u5347\u4E3A\u72EC\u7ACB\u4F1A\u8BDD\uFF08\u5E38\u9A7B\u4FA7\u680F\uFF09",
  "canvas.reattachBranch": "\u6536\u56DE\u5BF9\u8BDD\u6811\uFF08\u5408\u5E76\u4FA7\u680F\uFF09",
  "preview.titleFallback": "\u5DF2\u5F52\u6863\u5BF9\u8BDD",
  "preview.readOnlyBadge": "\u5DF2\u5F52\u6863 \xB7 \u53EA\u8BFB",
  "preview.restoredBadge": "\u5DF2\u53D6\u6D88\u5F52\u6863",
  "preview.turnCount": "{count} \u8F6E\u5BF9\u8BDD",
  "preview.unarchive": "\u53D6\u6D88\u5F52\u6863",
  "preview.unarchiving": "\u53D6\u6D88\u5F52\u6863\u4E2D\u2026",
  "preview.openSession": "\u6253\u5F00\u4F1A\u8BDD",
  "preview.close": "\u5173\u95ED\u53EA\u8BFB\u9884\u89C8",
  "preview.loading": "\u6B63\u5728\u8BFB\u53D6\u5DF2\u5F52\u6863\u5BF9\u8BDD\u2026",
  "preview.empty": "\u6B64\u5F52\u6863\u4F1A\u8BDD\u6682\u65E0\u5BF9\u8BDD\u6D88\u606F\u3002",
  "preview.error": "\u65E0\u6CD5\u8BFB\u53D6\u5DF2\u5F52\u6863\u5BF9\u8BDD\uFF1A{message}",
  "preview.unarchiveError": "\u53D6\u6D88\u5F52\u6863\u5931\u8D25\uFF1A{message}",
  "preview.roleUser": "\u6211",
  "preview.roleAssistant": "\u52A9\u624B",
  "preview.attachments": "{count} \u4E2A\u9644\u4EF6",
  "preview.toolCalls": "\u8C03\u7528\u5DE5\u5177\uFF1A{names}",
  "preview.incomplete": "\u672A\u5B8C\u6210"
};
var en = {
  "view.tree": "Tree",
  "tree.emptyTitle": "No turns yet",
  "tree.emptyBody": "Send a message to view and branch the conversation tree.",
  "tree.loading": "Loading conversation tree\u2026",
  "tree.error": "Could not load conversation tree: {message}",
  "tree.sessions": "{count} versions",
  "tree.forks": "{count} forks",
  "tree.turn": "Turn {count}",
  "message.nonText": "Attachment message",
  "action.regenerate": "Regenerate",
  "action.regenerateWithModel": "Regenerate with model\u2026",
  "action.editUser": "Edit prompt",
  "action.editAssistant": "Edit reply",
  "action.working": "Creating branch\u2026",
  "branch.label": "Switch branches for this message",
  "branch.previous": "Previous branch",
  "branch.next": "Next branch",
  "branch.error": "Could not switch branch: {message}",
  "branch.archivedError": "This branch is archived. Unarchive it before opening.",
  "badge.editUser": "Edited prompt",
  "badge.editAssistant": "Edited reply",
  "badge.regenerate": "Rerun",
  "badge.fork": "Fork",
  "badge.edited": "Edited",
  "badge.current": "Current",
  "badge.detached": "Standalone",
  "badge.sessionEnd": "Session end",
  "badge.archived": "Archived",
  "badge.archivedEnd": "Archived end",
  "editor.help": "Saves as a new branch; the original stays intact",
  "editor.model": "Model",
  "editor.effort": "Reasoning",
  "editor.effortDefault": "Default",
  "editor.modelLoading": "Loading models\u2026",
  "editor.modelUnavailable": "No models available",
  "editor.modelError": "Could not load models: {message}",
  "editor.cancel": "Cancel",
  "editor.save": "Save as branch",
  "error.blank": "Content cannot be blank.",
  "error.branch": "Could not create branch: {message}",
  "modelMenu.title": "Rerun this turn with model",
  "canvas.toolbar": "Conversation tree toolbar",
  "canvas.turnRange": "Turns {start}\u2013{end}",
  "canvas.collapsedCount": "{count} linear turns \xB7 Expand",
  "canvas.expandTurns": "Expand turns {start} to {end}",
  "canvas.collapseRuns": "Collapse runs",
  "canvas.expandAll": "Expand all",
  "canvas.locateCurrent": "Center on current branch",
  "canvas.fitView": "Fit to view",
  "canvas.zoomIn": "Zoom in",
  "canvas.zoomOut": "Zoom out",
  "canvas.samePrompt": "Same prompt",
  "canvas.generating": "Generating\u2026",
  "canvas.forkPendingTurn": "New fork",
  "canvas.forkWaitingPrompt": "New branched chat",
  "canvas.forkWaitingBody": "No new messages yet \xB7 click to open",
  "canvas.openTurn": "Open turn {turn}: {text}",
  "canvas.openFork": "Open forked chat: {text}",
  "canvas.openArchivedTurn": "View archived turn {turn} (read-only): {text}",
  "canvas.openArchivedFork": "View archived branch (read-only): {text}",
  "canvas.viewArchived": "View archived conversation (read-only)",
  "canvas.unarchiveBranch": "Unarchive",
  "canvas.unarchiving": "Unarchiving\u2026",
  "canvas.branchMenu": "Branch actions",
  "canvas.nameBranch": "Name branch",
  "canvas.editBranchName": "Rename branch",
  "canvas.branchNameLabel": "Branch name",
  "canvas.saveName": "Save",
  "canvas.clearName": "Clear",
  "canvas.promoteBranch": "Promote to standalone sidebar session",
  "canvas.reattachBranch": "Fold back into conversation tree",
  "preview.titleFallback": "Archived conversation",
  "preview.readOnlyBadge": "Archived \xB7 Read-only",
  "preview.restoredBadge": "Restored",
  "preview.turnCount": "{count} turns",
  "preview.unarchive": "Unarchive",
  "preview.unarchiving": "Unarchiving\u2026",
  "preview.openSession": "Open in Chat",
  "preview.close": "Close read-only preview",
  "preview.loading": "Loading archived conversation\u2026",
  "preview.empty": "This archived session has no messages.",
  "preview.error": "Could not load archived conversation: {message}",
  "preview.unarchiveError": "Could not unarchive session: {message}",
  "preview.roleUser": "You",
  "preview.roleAssistant": "Assistant",
  "preview.attachments": "{count} attachment(s)",
  "preview.toolCalls": "Tools: {names}",
  "preview.incomplete": "Incomplete"
};
var css = `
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
`;
function installStyles() {
  if (typeof document === "undefined") return () => {
  };
  const id = "dsh-conversation-tree/client.css";
  const existing = document.querySelector(`style[data-plugin-css="${id}"]`);
  if (existing !== null) {
    existing.textContent = css;
    return () => {
    };
  }
  const tag = document.createElement("style");
  tag.setAttribute("data-plugin-css", id);
  tag.dataset.plugin = NS;
  tag.textContent = css;
  document.head.appendChild(tag);
  return () => {
    tag.remove();
  };
}
function Icon({ kind }) {
  const paths = kind === "regenerate" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "M3 7a6 6 0 1 1 1.5 6" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "M3 3v4h4" })
  ] }) : kind === "previous" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "m11 4-4 5 4 5" }) : kind === "next" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "m7 4 4 5-4 5" }) : kind === "caret" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "m5 7 4 4 4-4" }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "M3 13.5V16h2.5L14 7.5 11.5 5 3 13.5Z" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "m10.5 6 2.5 2.5" })
  ] });
  const cls = kind === "previous" || kind === "next" ? "ct-icon ct-chevron" : kind === "caret" ? "ct-icon ct-caret" : "ct-icon";
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("svg", { className: cls, viewBox: "0 0 18 18", "aria-hidden": "true", children: paths });
}
function resultError(result) {
  return result?.error?.message ?? "unknown error";
}
function modelKey(provider, model) {
  return JSON.stringify([provider, model]);
}
function parseModelKey(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && typeof parsed[0] === "string" && typeof parsed[1] === "string" ? { provider: parsed[0], model: parsed[1] } : null;
  } catch {
    return null;
  }
}
function useModelDirectory(getModelDirectory, sessionId, enabled) {
  const directory = (0, import_react2.useMemo)(
    () => enabled ? getModelDirectory(sessionId) : null,
    [enabled, getModelDirectory, sessionId]
  );
  const subscribe = (0, import_react2.useCallback)(
    (listener) => directory === null ? () => {
    } : directory.store.subscribe(listener),
    [directory]
  );
  const getSnapshot = (0, import_react2.useCallback)(
    () => directory === null ? null : directory.store.getSnapshot(),
    [directory]
  );
  const snapshot = (0, import_react2.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
  (0, import_react2.useEffect)(() => {
    if (directory !== null && snapshot?.status === "idle") void directory.load();
  }, [directory, snapshot?.status]);
  return snapshot;
}
function flattenCatalogGroups(snapshot) {
  const rawGroups = snapshot?.groups ?? snapshot?.catalog ?? [];
  const groups = [];
  for (const item of rawGroups) {
    const group = item?.kind === "group" ? item.group : item;
    if (!group || !Array.isArray(group.models) || group.models.length === 0) continue;
    groups.push({
      providerId: group.id,
      providerName: group.name,
      models: group.models.map((model) => ({
        provider: group.id,
        model: model.id,
        label: model.name,
        defaultEffort: model.reasoning?.defaultEffort,
        efforts: model.reasoning?.efforts ?? []
      }))
    });
  }
  return groups;
}
function familySignature(list, sessionId) {
  if (!list?.byId || typeof sessionId !== "string" || sessionId === "") return "";
  const { ids } = familyHintIds(list, sessionId);
  return ids.map((id) => {
    const row = list.byId[id];
    return `${id}:${row?.parentId ?? ""}:${row?.running ? "1" : "0"}:${row?.title ?? ""}`;
  }).join("|");
}
function createFamilyStore(ctx, onMetadataSync) {
  const familyByRoot = /* @__PURE__ */ new Map();
  const rootBySession = /* @__PURE__ */ new Map();
  const inflightByRoot = /* @__PURE__ */ new Map();
  const lastSignatureByRoot = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let version = 0;
  const notify = () => {
    version++;
    for (const listener of listeners) listener();
  };
  const rootForSession = (sessionId) => {
    const known = rootBySession.get(sessionId);
    if (typeof known === "string" && known !== "") return known;
    const list = ctx.sessions?.list?.getSnapshot?.();
    return familyHintIds(list, sessionId).rootId;
  };
  const getSessionSnapshot = (sessionId) => {
    const rootId = rootForSession(sessionId);
    const entry = familyByRoot.get(rootId);
    if (entry === void 0) return null;
    const counters = entry.bySession?.[sessionId];
    if (counters === void 0) return null;
    return {
      user: counters.user ?? {},
      assistant: counters.assistant ?? {},
      tree: entry.tree ? { ...entry.tree, currentId: sessionId } : null,
      metadata: entry.metadata,
      version
    };
  };
  const revalidate = async (sessionId, force = false) => {
    if (typeof sessionId !== "string" || sessionId === "") return null;
    const list = ctx.sessions?.list?.getSnapshot?.();
    const hinted = familyHintIds(list, sessionId);
    const lookupRoot = rootBySession.get(sessionId) ?? hinted.rootId;
    if (!force && inflightByRoot.has(lookupRoot)) return inflightByRoot.get(lookupRoot);
    const task = ctx.connection.rpc.call("/dsh-conversation-tree", "navigation", {
      sessionId,
      hintSessionIds: hinted.ids
    }).then((result) => {
      if (result?.ok && result.value) {
        const canonicalRoot = result.value.tree?.rootSessionId ?? lookupRoot;
        const prev = familyByRoot.get(canonicalRoot) ?? familyByRoot.get(lookupRoot);
        const bySession = {
          ...prev?.bySession ?? {},
          ...result.value.bySession ?? {
            [sessionId]: {
              user: result.value.user ?? {},
              assistant: result.value.assistant ?? {}
            }
          }
        };
        if (canonicalRoot !== lookupRoot) {
          familyByRoot.delete(lookupRoot);
          lastSignatureByRoot.delete(lookupRoot);
        }
        for (const memberId of Object.keys(bySession)) {
          rootBySession.set(memberId, canonicalRoot);
        }
        rootBySession.set(sessionId, canonicalRoot);
        familyByRoot.set(canonicalRoot, {
          bySession,
          tree: result.value.tree ?? null,
          metadata: result.value.metadata ?? { labels: {}, detached: {} }
        });
        const latestList = ctx.sessions?.list?.getSnapshot?.();
        lastSignatureByRoot.set(canonicalRoot, familySignature(latestList, canonicalRoot));
        onMetadataSync?.(result.value.metadata);
        notify();
      }
      return result;
    }).finally(() => {
      if (inflightByRoot.get(lookupRoot) === task) inflightByRoot.delete(lookupRoot);
    });
    inflightByRoot.set(lookupRoot, task);
    return task;
  };
  const watchSessions = () => ctx.sessions?.list?.subscribe?.(() => {
    if (listeners.size === 0) return;
    const list = ctx.sessions?.list?.getSnapshot?.();
    const activeId = activeMainSessionId(list);
    if (activeId === void 0) return;
    const knownRoot = rootBySession.get(activeId) ?? familyHintIds(list, activeId).rootId;
    if (!familyByRoot.has(knownRoot)) return;
    const sig = familySignature(list, activeId);
    if (sig === "" || lastSignatureByRoot.get(knownRoot) === sig) return;
    lastSignatureByRoot.set(knownRoot, sig);
    void revalidate(activeId, false);
  }) ?? (() => {
  });
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
    getSessionSnapshot,
    revalidate,
    watchSessions,
    clear() {
      familyByRoot.clear();
      rootBySession.clear();
      lastSignatureByRoot.clear();
      notify();
    }
  };
}
function useSwrNavigation(navStore, sessionId, running) {
  const subscribe = (0, import_react2.useCallback)((listener) => navStore.subscribe(listener), [navStore]);
  const version = (0, import_react2.useSyncExternalStore)(subscribe, navStore.getVersion, navStore.getVersion);
  const cached = (0, import_react2.useMemo)(() => {
    void version;
    return navStore.getSessionSnapshot(sessionId);
  }, [navStore, sessionId, version]);
  const [fetchState, setFetchState] = (0, import_react2.useState)({ status: "idle", error: null });
  (0, import_react2.useEffect)(() => {
    let alive = true;
    if (cached === null) setFetchState({ status: "loading", error: null });
    void navStore.revalidate(sessionId, true).then((result) => {
      if (!alive) return;
      if (!result?.ok) {
        setFetchState({ status: "error", error: resultError(result) });
        return;
      }
      setFetchState({ status: "ready", error: null });
    }).catch((cause) => {
      if (alive) {
        setFetchState({
          status: "error",
          error: cause instanceof Error ? cause.message : String(cause)
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [navStore, sessionId, running]);
  return {
    user: cached?.user ?? {},
    assistant: cached?.assistant ?? {},
    tree: cached?.tree ?? null,
    status: cached !== null ? "ready" : fetchState.status,
    error: cached !== null ? null : fetchState.error
  };
}
function versionBadgeInfo(versions, index, t) {
  if (!Array.isArray(versions) || versions.length < 2) return null;
  const current = versions[index];
  if (!current) return null;
  if (typeof current.label === "string" && current.label !== "") {
    return { text: current.label, title: current.label };
  }
  if (current.action === "edit-assistant") {
    return { text: t("badge.edited"), title: t("badge.editAssistant") };
  }
  const models = new Set(versions.map((v) => v.model).filter(Boolean));
  if (models.size > 1 && current.model) {
    return { text: formatShortModel(current.model), title: current.model };
  }
  return null;
}
var EMPTY_ARCHIVED_IDS = Object.freeze([]);
function useArchivedSessionIds(workspaces, override) {
  const subscribe = (0, import_react2.useCallback)(
    (listener) => typeof workspaces?.list?.subscribe === "function" ? workspaces.list.subscribe(listener) : () => {
    },
    [workspaces]
  );
  const getSnapshot = (0, import_react2.useCallback)(
    () => workspaces?.list?.getSnapshot?.()?.archivedSessionIds ?? EMPTY_ARCHIVED_IDS,
    [workspaces]
  );
  const fromStore = (0, import_react2.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
  return override ?? fromStore;
}
function versionTooltip(versions, targetIndex, fallbackLabel, archivedSet, t) {
  const item = versions?.[targetIndex];
  if (!item) return fallbackLabel;
  const parts = [fallbackLabel];
  if (item.label) parts.push(item.label);
  else if (item.action === "edit-assistant") parts.push(t("badge.edited"));
  if (item.model) parts.push(formatShortModel(item.model));
  if (archivedSet?.has(item.sessionId)) parts.push(t("badge.archived"));
  return parts.join(" \xB7 ");
}
function BranchCounter({ branch, turn, archivedSet, disabled, openBranch, onError, t }) {
  const [switching, setSwitching] = (0, import_react2.useState)(false);
  if (branch === void 0 || branch.ids.length < 2) return null;
  const previousId = branch.ids[branch.index - 1];
  const nextId = branch.ids[branch.index + 1];
  const badge = versionBadgeInfo(branch.versions, branch.index, t);
  const go = async (targetId) => {
    if (targetId === void 0) return;
    setSwitching(true);
    onError(null);
    try {
      await openBranch(targetId, { turn });
    } catch (error) {
      onError(t("branch.error", { message: error instanceof Error ? error.message : String(error) }));
    } finally {
      setSwitching(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "ct-branchNav", role: "group", "aria-label": t("branch.label"), children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-branchButton",
        disabled: disabled || switching || previousId === void 0,
        "aria-label": t("branch.previous"),
        title: versionTooltip(branch.versions, branch.index - 1, t("branch.previous"), archivedSet, t),
        onClick: () => {
          void go(previousId);
        },
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "previous" })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-branchCounter", children: `${String(branch.index + 1)} / ${String(branch.ids.length)}` }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-branchButton",
        disabled: disabled || switching || nextId === void 0,
        "aria-label": t("branch.next"),
        title: versionTooltip(branch.versions, branch.index + 1, t("branch.next"), archivedSet, t),
        onClick: () => {
          void go(nextId);
        },
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "next" })
      }
    ),
    badge !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-versionTag", title: badge.title, children: badge.text })
  ] });
}
function RegenerateSplitControl({
  sessionId,
  disabled,
  getModelDirectory,
  onRegenerate,
  t
}) {
  const [menuOpen, setMenuOpen] = (0, import_react2.useState)(false);
  const wrapRef = (0, import_react2.useRef)(null);
  const directory = useModelDirectory(getModelDirectory, sessionId, menuOpen);
  const groups = (0, import_react2.useMemo)(() => flattenCatalogGroups(directory), [directory]);
  const current = directory?.current;
  (0, import_react2.useEffect)(() => {
    if (!menuOpen) return;
    const handlePointer = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { ref: wrapRef, className: "ct-splitGroup", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-inlineButton",
        disabled,
        "aria-label": t("action.regenerate"),
        title: t("action.regenerate"),
        onClick: () => onRegenerate(void 0),
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "regenerate" })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-inlineButton ct-splitChevron",
        disabled,
        "aria-label": t("action.regenerateWithModel"),
        "aria-expanded": menuOpen,
        title: t("action.regenerateWithModel"),
        onClick: () => setMenuOpen((prev) => !prev),
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "caret" })
      }
    ),
    menuOpen && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ct-modelPopover", role: "menu", "aria-label": t("modelMenu.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-modelPopoverTitle", children: t("modelMenu.title") }),
      (directory === null || directory.status === "idle" || directory.status === "loading") && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-modelGroupLabel", children: t("editor.modelLoading") }),
      directory?.status === "error" && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-modelGroupLabel", children: t("editor.modelError", { message: directory.error }) }),
      directory?.status === "ready" && groups.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-modelGroupLabel", children: t("editor.modelUnavailable") }),
      groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-modelGroupLabel", children: group.providerName }),
        group.models.map((option) => {
          const isCurrent = current?.provider === option.provider && current?.model === option.model;
          return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "ct-modelOption",
              "data-current": isCurrent ? "true" : "false",
              onClick: () => {
                setMenuOpen(false);
                onRegenerate({
                  provider: option.provider,
                  model: option.model,
                  ...option.defaultEffort === void 0 ? {} : { reasoningEffort: option.defaultEffort }
                });
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: option.label }),
                isCurrent && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { "aria-hidden": "true", children: "\u2713" })
              ]
            },
            modelKey(option.provider, option.model)
          );
        })
      ] }, group.providerId))
    ] })
  ] });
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
  t
}) {
  const [text, setText] = (0, import_react2.useState)(initialText);
  const [selectedKey, setSelectedKey] = (0, import_react2.useState)("");
  const [selectedEffort, setSelectedEffort] = (0, import_react2.useState)("");
  const [localError, setLocalError] = (0, import_react2.useState)(null);
  const directory = useModelDirectory(getModelDirectory, sessionId, showModelSelector);
  const groups = (0, import_react2.useMemo)(() => flattenCatalogGroups(directory), [directory]);
  const flatOptions = (0, import_react2.useMemo)(() => groups.flatMap((group) => group.models.map((item) => ({
    ...item,
    fullLabel: `${group.providerName} / ${item.label}`
  }))), [groups]);
  (0, import_react2.useEffect)(() => {
    setText(initialText);
  }, [initialText]);
  (0, import_react2.useEffect)(() => {
    if (!showModelSelector) return;
    const current = directory?.current;
    const currentKey = current === null || current === void 0 ? "" : modelKey(current.provider, current.model);
    setSelectedKey((previous) => {
      if (previous !== "" && flatOptions.some((option) => modelKey(option.provider, option.model) === previous)) {
        return previous;
      }
      if (currentKey !== "" && flatOptions.some((option) => modelKey(option.provider, option.model) === currentKey)) {
        return currentKey;
      }
      return flatOptions[0] ? modelKey(flatOptions[0].provider, flatOptions[0].model) : "";
    });
  }, [directory?.current, flatOptions, showModelSelector]);
  const chosenOption = (0, import_react2.useMemo)(
    () => flatOptions.find((item) => modelKey(item.provider, item.model) === selectedKey) ?? null,
    [flatOptions, selectedKey]
  );
  (0, import_react2.useEffect)(() => {
    if (!chosenOption) {
      setSelectedEffort("");
      return;
    }
    const current = directory?.current;
    if (current?.provider === chosenOption.provider && current?.model === chosenOption.model && typeof current?.reasoningEffort === "string") {
      setSelectedEffort(current.reasoningEffort);
    } else {
      setSelectedEffort(chosenOption.defaultEffort ?? "");
    }
  }, [chosenOption, directory?.current]);
  (0, import_react2.useEffect)(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);
  const submit = (event) => {
    event.preventDefault();
    if (text.trim() === "") {
      setLocalError(t("error.blank"));
      return;
    }
    let modelSelection;
    if (showModelSelector) {
      const parsed = parseModelKey(selectedKey);
      if (parsed === null || chosenOption === null) {
        setLocalError(t("editor.modelUnavailable"));
        return;
      }
      modelSelection = {
        provider: parsed.provider,
        model: parsed.model,
        ...selectedEffort !== "" ? { reasoningEffort: selectedEffort } : {}
      };
    }
    setLocalError(null);
    onSubmit(text, modelSelection);
  };
  const titleKey = role === "user" ? "action.editUser" : "action.editAssistant";
  const messageError = localError ?? error;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "form",
    {
      className: "ct-inlineEditor",
      "data-role": role,
      onSubmit: submit,
      onKeyDown: (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !busy) {
          submit(event);
        }
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ct-editorHeader", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-editorTitle", children: t(titleKey) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-editorHelp", children: t("editor.help") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "textarea",
          {
            className: "ct-editorText",
            "aria-label": t(titleKey),
            value: text,
            disabled: busy,
            autoFocus: true,
            onChange: (event) => setText(event.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ct-editorFooter", children: [
          showModelSelector && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ct-editorSelectors", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "ct-editorModel", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t("editor.model") }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "select",
                {
                  className: "ct-editorSelect",
                  value: selectedKey,
                  disabled: busy || directory?.status !== "ready" || flatOptions.length === 0,
                  onChange: (event) => setSelectedKey(event.target.value),
                  children: [
                    (directory === null || directory.status === "idle" || directory.status === "loading") && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: "", children: t("editor.modelLoading") }),
                    directory?.status === "error" && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: "", children: t("editor.modelError", { message: directory.error }) }),
                    directory?.status === "ready" && flatOptions.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: "", children: t("editor.modelUnavailable") }),
                    groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("optgroup", { label: group.providerName, children: group.models.map((item) => {
                      const key = modelKey(item.provider, item.model);
                      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: key, children: item.label }, key);
                    }) }, group.providerId))
                  ]
                }
              )
            ] }),
            chosenOption !== null && chosenOption.efforts.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "ct-editorModel", "data-field": "effort", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t("editor.effort") }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "select",
                {
                  className: "ct-editorSelect",
                  value: selectedEffort,
                  disabled: busy,
                  onChange: (event) => setSelectedEffort(event.target.value),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: "", children: t("editor.effortDefault") }),
                    chosenOption.efforts.map((effort) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: effort.id, children: effort.name }, effort.id))
                  ]
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ct-editorActions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "ct-editorButton", disabled: busy, onClick: onCancel, children: t("editor.cancel") }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              "button",
              {
                type: "submit",
                className: "ct-editorButton",
                "data-primary": "true",
                disabled: busy || showModelSelector && (directory?.status !== "ready" || flatOptions.length === 0),
                children: busy ? t("action.working") : t("editor.save")
              }
            )
          ] })
        ] }),
        messageError !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "ct-error", role: "alert", children: messageError })
      ]
    }
  );
}
function useInlineEditorSeat(anchorRef, nodeKey, active) {
  const [seat, setSeat] = (0, import_react2.useState)(null);
  (0, import_react2.useEffect)(() => {
    if (!active) {
      setSeat(null);
      return void 0;
    }
    const root = anchorRef.current?.closest('[data-slot="conversation.chat.flow"]') ?? document;
    const row = findMessageEditSeat(root, nodeKey);
    if (row === null) {
      setSeat(null);
      return void 0;
    }
    row.setAttribute("data-ct-editing", "true");
    setSeat(row);
    return () => {
      row.removeAttribute("data-ct-editing");
    };
  }, [active, anchorRef, nodeKey]);
  return seat;
}
function useUserActionPortal(anchorRef, nodeKey) {
  const [seat, setSeat] = (0, import_react2.useState)(null);
  (0, import_react2.useEffect)(() => {
    if (nodeKey === void 0) {
      setSeat(null);
      return void 0;
    }
    const root = anchorRef.current?.closest('[data-slot="conversation.chat.flow"]') ?? document;
    const sync = () => {
      const next = findUserActionSeat(root, nodeKey);
      setSeat((previous) => previous === next ? previous : next);
    };
    sync();
    if (typeof MutationObserver !== "function" || !(root instanceof Node)) return void 0;
    let frame;
    const observer = new MutationObserver(() => {
      if (frame !== void 0) return;
      frame = requestAnimationFrame(() => {
        frame = void 0;
        sync();
      });
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame !== void 0) cancelAnimationFrame(frame);
    };
  }, [anchorRef, nodeKey]);
  return seat;
}
async function runBranchAction({ createBranch, openBranch, payload, setBusy, setError, onSuccess, t }) {
  const controller = new AbortController();
  setBusy(true);
  setError(null);
  try {
    const result = await createBranch(payload, controller.signal);
    if (!result?.ok || typeof result.value?.sessionId !== "string") {
      setError(t("error.branch", { message: resultError(result) }));
      return;
    }
    await openBranch(result.value.sessionId);
    onSuccess?.();
  } catch (cause) {
    setError(t("error.branch", { message: cause instanceof Error ? cause.message : String(cause) }));
  } finally {
    setBusy(false);
  }
}
function selectTurnActions(owner) {
  const turn = owner?.turn;
  return turn?.status === "closed" ? { turn: turn.turn } : null;
}
function useNavigationSource(navStore, loadNavigation, sessionId, running) {
  const fallbackStore = (0, import_react2.useMemo)(() => {
    if (navStore) return navStore;
    let snapshot = null;
    const listeners = /* @__PURE__ */ new Set();
    let ver = 0;
    return {
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      getVersion: () => ver,
      getSessionSnapshot: () => snapshot,
      async revalidate(id) {
        if (typeof loadNavigation !== "function") return { ok: true, value: { user: {}, assistant: {}, tree: null } };
        const res = await loadNavigation(id);
        if (res?.ok) {
          snapshot = {
            user: res.value?.user ?? {},
            assistant: res.value?.assistant ?? {},
            tree: res.value?.tree ?? null,
            metadata: res.value?.metadata ?? { labels: {}, detached: {} },
            version: ++ver
          };
          for (const fn of listeners) fn();
        }
        return res;
      }
    };
  }, [navStore, loadNavigation]);
  return useSwrNavigation(fallbackStore, sessionId, running);
}
function UserBranchActions({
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
  t
}) {
  const turn = matched?.turn ?? (typeof rawTurn === "number" ? rawTurn : selectTurnActions({ turn: rawTurn })?.turn);
  const anchorRef = (0, import_react2.useRef)(null);
  const [editing, setEditing] = (0, import_react2.useState)(false);
  const [busy, setBusy] = (0, import_react2.useState)(false);
  const [error, setError] = (0, import_react2.useState)(null);
  const running = useSession ? Boolean(useSession((snapshot) => snapshot?.running)) : false;
  const userText = useChat ? useChat((chat) => turnUserText({ chat }, turn)) : "";
  const nodeKey = useChat ? useChat((chat) => turnUserNodeKey({ chat }, turn)) : void 0;
  const archivedIds = useArchivedSessionIds(workspaces, archivedSessionIds);
  const archivedSet = (0, import_react2.useMemo)(() => new Set(archivedIds), [archivedIds]);
  const navigation = useNavigationSource(navStore, loadNavigation, sessionId, running);
  const branch = Number.isSafeInteger(turn) ? navigation.user?.[turn] : void 0;
  const actionSeat = useUserActionPortal(anchorRef, nodeKey);
  const editorSeat = useInlineEditorSeat(anchorRef, nodeKey, editing);
  if (!Number.isSafeInteger(turn) || userText === "" && nodeKey === void 0) return null;
  const submitEdit = (editedText, modelSelection) => runBranchAction({
    createBranch,
    openBranch,
    payload: { sessionId, action: "edit-user", turn, text: editedText, modelSelection },
    setBusy,
    setError,
    onSuccess: () => setEditing(false),
    t
  });
  const controls = /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      BranchCounter,
      {
        branch,
        turn,
        archivedSet,
        disabled: running || busy,
        openBranch,
        onError: setError,
        t
      }
    ),
    userText !== "" && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-inlineButton",
        disabled: running || busy,
        "aria-label": t("action.editUser"),
        title: t("action.editUser"),
        onClick: () => {
          setError(null);
          setEditing(true);
        },
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "edit" })
      }
    ),
    busy && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    !editing && error !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-inlineError", role: "alert", children: error })
  ] });
  const editor = editing && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    InlineMessageEditor,
    {
      sessionId,
      role: "user",
      initialText: userText,
      showModelSelector: true,
      busy,
      error,
      getModelDirectory,
      onCancel: () => {
        if (!busy) {
          setEditing(false);
          setError(null);
        }
      },
      onSubmit: submitEdit,
      t
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { ref: anchorRef, hidden: true }),
    actionSeat !== null ? (0, import_react_dom.createPortal)(controls, actionSeat) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ct-actions", children: controls }),
    editing && (editorSeat !== null ? (0, import_react_dom.createPortal)(editor, editorSeat) : editor)
  ] });
}
function InterruptedUserBranchActions({ node, useSession, ...props }) {
  const running = useSession ? Boolean(useSession((snapshot) => snapshot?.running)) : false;
  if (running) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(UserBranchActions, { matched: { turn: node?.data?.turn }, useSession, ...props });
}
function AssistantBranchActions({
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
  t
}) {
  const anchorRef = (0, import_react2.useRef)(null);
  const turn = useChat ? useChat((chat) => assistantMessageTurn({ chat }, messageId)) : void 0;
  const assistantNodeKey = useChat ? useChat((chat) => assistantMessageNodeKey({ chat }, messageId)) : void 0;
  const hasUser = useChat ? useChat((chat) => turnUserNodeKey({ chat }, turn) !== void 0 || turnUserText({ chat }, turn) !== "") : false;
  const assistantText = useChat ? useChat((chat) => turnAssistantText({ chat }, turn)) : "";
  const running = useSession ? Boolean(useSession((snapshot) => snapshot?.running)) : false;
  const archivedIds = useArchivedSessionIds(workspaces, archivedSessionIds);
  const archivedSet = (0, import_react2.useMemo)(() => new Set(archivedIds), [archivedIds]);
  const [editing, setEditing] = (0, import_react2.useState)(false);
  const [busy, setBusy] = (0, import_react2.useState)(false);
  const [error, setError] = (0, import_react2.useState)(null);
  const navigation = useNavigationSource(navStore, loadNavigation, sessionId, running);
  const editorSeat = useInlineEditorSeat(anchorRef, assistantNodeKey, editing);
  if (!Number.isSafeInteger(turn)) return null;
  const branch = navigation.assistant?.[turn];
  const regenerate = (modelSelection) => runBranchAction({
    createBranch,
    openBranch,
    payload: {
      sessionId,
      action: "regenerate",
      turn,
      ...modelSelection === void 0 ? {} : { modelSelection }
    },
    setBusy,
    setError,
    t
  });
  const submitEdit = (editedText) => runBranchAction({
    createBranch,
    openBranch,
    payload: { sessionId, action: "edit-assistant", turn, text: editedText },
    setBusy,
    setError,
    onSuccess: () => setEditing(false),
    t
  });
  const editor = editing && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    InlineMessageEditor,
    {
      sessionId,
      role: "assistant",
      initialText: assistantText,
      showModelSelector: false,
      busy,
      error,
      getModelDirectory,
      onCancel: () => {
        if (!busy) {
          setEditing(false);
          setError(null);
        }
      },
      onSubmit: submitEdit,
      t
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { ref: anchorRef, hidden: true }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      BranchCounter,
      {
        branch,
        turn,
        archivedSet,
        disabled: running || busy,
        openBranch,
        onError: setError,
        t
      }
    ),
    hasUser && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      RegenerateSplitControl,
      {
        sessionId,
        disabled: running || busy,
        getModelDirectory,
        onRegenerate: (modelSelection) => {
          void regenerate(modelSelection);
        },
        t
      }
    ),
    assistantText !== "" && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "ct-inlineButton",
        disabled: running || busy,
        "aria-label": t("action.editAssistant"),
        title: t("action.editAssistant"),
        onClick: () => {
          setError(null);
          setEditing(true);
        },
        children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { kind: "edit" })
      }
    ),
    busy && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-inlineStatus", role: "status", children: t("action.working") }),
    !editing && error !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "ct-inlineError", role: "alert", children: error }),
    editing && (editorSeat !== null ? (0, import_react_dom.createPortal)(editor, editorSeat) : editor)
  ] });
}
function ConversationTreeView({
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
  t
}) {
  const running = useSession ? Boolean(useSession((snapshot) => snapshot?.running)) : false;
  const { status, tree, error } = useNavigationSource(navStore, loadNavigation, sessionId, running);
  const effectiveArchivedIds = useArchivedSessionIds(workspaces, archivedSessionIds);
  const [initialPreviewTarget, setInitialPreviewTarget] = (0, import_react2.useState)(
    () => previewRequestStore?.consume?.() ?? null
  );
  (0, import_react2.useEffect)(() => {
    if (typeof previewRequestStore?.subscribe !== "function") return void 0;
    const take = () => {
      const next = previewRequestStore.consume?.() ?? null;
      if (next !== null) setInitialPreviewTarget(next);
    };
    take();
    return previewRequestStore.subscribe(take);
  }, [previewRequestStore]);
  const handleOpenTurn = openTurnFromCanvas ?? ((targetId) => openSession?.(targetId));
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    ConversationTreeCanvas,
    {
      sessionId,
      tree,
      status,
      error,
      archivedSessionIds: effectiveArchivedIds,
      initialPreviewTarget,
      onOpenTurn: handleOpenTurn,
      loadSessionPreview,
      onUnarchiveBranch: unarchiveBranch ?? (async () => {
      }),
      onRenameBranch: renameBranch ?? (async () => {
      }),
      onToggleDetach: toggleDetachBranch ?? (async () => {
      }),
      t
    }
  );
}
function highlightTurnRow(turn) {
  if (typeof document === "undefined" || !Number.isSafeInteger(turn)) return false;
  const target = document.querySelector(`[data-chat-turn="${String(turn)}"]`);
  if (!target) return false;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.setAttribute("data-ct-highlight", "true");
  setTimeout(() => {
    target.removeAttribute("data-ct-highlight");
  }, 900);
  return true;
}
function ChatNavigationGuard({ sessionId, enterChat, consumePendingScroll }) {
  (0, import_react2.useEffect)(() => {
    enterChat();
    const turn = consumePendingScroll(sessionId);
    if (turn === null) return void 0;
    if (highlightTurnRow(turn)) return void 0;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts++;
      if (highlightTurnRow(turn) || attempts >= 12) clearInterval(timer);
    }, 80);
    return () => clearInterval(timer);
  }, [consumePendingScroll, enterChat, sessionId]);
  return null;
}
function installSidebarFamilyMerger(ctx, metadataSignal) {
  const slots = ctx.slots;
  if (typeof slots?.inject !== "function" || typeof slots?.entries !== "function") return () => {
  };
  const controller = new AbortController();
  const branchOwnership = /* @__PURE__ */ new Map();
  const requested = /* @__PURE__ */ new Set();
  const rememberedTargets = /* @__PURE__ */ new Map();
  const metaListeners = /* @__PURE__ */ new Set();
  let detachedMap = {};
  let labelsMap = {};
  let ownershipVersion = 0;
  const bump = () => {
    ownershipVersion++;
    for (const listener of metaListeners) listener();
  };
  const stopMetaSync = metadataSignal.subscribe((nextMeta) => {
    const nextDetached = nextMeta?.detached ?? {};
    const nextLabels = nextMeta?.labels ?? {};
    if (JSON.stringify(nextDetached) !== JSON.stringify(detachedMap) || JSON.stringify(nextLabels) !== JSON.stringify(labelsMap)) {
      detachedMap = nextDetached;
      labelsMap = nextLabels;
      bump();
    }
  });
  const resolveOwnership = () => {
    const sessions = ctx.sessions?.list?.getSnapshot?.();
    if (!sessions) return;
    const current = activeMainSessionId(sessions);
    if (current !== void 0) {
      const { rootId } = familyHintIds(sessions, current);
      rememberedTargets.set(rootId, current);
    }
    const missing = (sessions.ids ?? []).filter((id) => {
      const row = sessions.byId?.[id];
      return row?.parentId !== void 0 && row.origin !== "subagent" && row.projectionValues?.[branchProjectionKey] === void 0 && !requested.has(id);
    });
    for (let offset = 0; offset < missing.length; offset += 64) {
      const sessionIds = missing.slice(offset, offset + 64);
      for (const id of sessionIds) requested.add(id);
      void ctx.connection.rpc.call("/dsh-conversation-tree", "provenance", { sessionIds }, controller.signal).then((result) => {
        if (controller.signal.aborted || !result?.ok) {
          for (const id of sessionIds) requested.delete(id);
          return;
        }
        for (const id of sessionIds) {
          if (typeof result.value?.[id] === "boolean") branchOwnership.set(id, result.value[id]);
          else requested.delete(id);
        }
        if (result.value?.__metadata?.detached) {
          detachedMap = result.value.__metadata.detached;
        }
        if (result.value?.__metadata?.labels) {
          labelsMap = result.value.__metadata.labels;
        }
        bump();
      }).catch(() => {
        for (const id of sessionIds) requested.delete(id);
      });
    }
  };
  const stopSessionsWatch = ctx.sessions?.list?.subscribe?.(resolveOwnership) ?? (() => {
  });
  resolveOwnership();
  const disposeSlot = slots.inject("sidebar.workspaces", () => {
    const entry = slots.entries("sidebar.workspaces").find((item) => item.options?.registrant?.startsWith("@deepseek-ai/")) ?? slots.entries("sidebar.workspaces")[0];
    if (!entry || typeof entry.component !== "function") return () => {
    };
    const Original = entry.component;
    function ConversationTreeSidebar(props) {
      const subscribeMeta = (0, import_react2.useCallback)((listener) => {
        metaListeners.add(listener);
        return () => {
          metaListeners.delete(listener);
        };
      }, []);
      const metaVer = (0, import_react2.useSyncExternalStore)(subscribeMeta, () => ownershipVersion, () => ownershipVersion);
      const rawList = props.useSessions((state) => state);
      const rawWorkspaces = props.useWorkspaces((state) => state);
      const rawStatuses = typeof props.useSessionStatus === "function" ? props.useSessionStatus((s) => s) : null;
      const projected = (0, import_react2.useMemo)(() => {
        void metaVer;
        return projectSidebarFamilies(
          rawList,
          rawWorkspaces?.archivedSessionIds ?? [],
          branchOwnership,
          detachedMap,
          rememberedTargets,
          labelsMap
        );
      }, [rawList, rawWorkspaces?.archivedSessionIds, metaVer]);
      const projectedWorkspaces = (0, import_react2.useMemo)(() => {
        if (projected.hiddenIds.size === 0 || !Array.isArray(rawWorkspaces?.items)) {
          return rawWorkspaces;
        }
        let changed = false;
        const filteredItems = rawWorkspaces.items.map((workspace) => {
          if (!Array.isArray(workspace.sessionIds) || !workspace.sessionIds.some((id) => projected.hiddenIds.has(id))) {
            return workspace;
          }
          changed = true;
          return {
            ...workspace,
            sessionIds: workspace.sessionIds.filter((id) => !projected.hiddenIds.has(id))
          };
        });
        return changed ? { ...rawWorkspaces, items: filteredItems } : rawWorkspaces;
      }, [rawWorkspaces, projected.hiddenIds]);
      const mergedStatuses = (0, import_react2.useMemo)(() => {
        if (typeof rawStatuses?.get !== "function" || projected.hiddenIds.size === 0) return rawStatuses;
        const next = new Map(rawStatuses);
        for (const [rep, pool] of projected.familyMembersByRep) {
          if (pool.length < 2) continue;
          const running = pool.some((id) => (rawStatuses.get(id)?.running ?? rawList.byId?.[id]?.running) === true);
          const completionUnread = pool.some((id) => rawStatuses.get(id)?.completionUnread === true);
          const pendingInteraction = pool.map((id) => rawStatuses.get(id)?.pendingInteraction).find((item) => item !== void 0);
          next.set(rep, {
            ...rawStatuses.get(rep) ?? {},
            running,
            completionUnread,
            ...pendingInteraction !== void 0 ? { pendingInteraction } : {}
          });
        }
        return next;
      }, [rawStatuses, rawList.byId, projected.hiddenIds, projected.familyMembersByRep]);
      const useProjectedSessions = (0, import_react2.useCallback)(
        (selector) => selector(projected.list),
        [projected.list]
      );
      const useProjectedWorkspaces = (0, import_react2.useCallback)(
        (selector) => selector(projectedWorkspaces),
        [projectedWorkspaces]
      );
      const useProjectedStatus = (0, import_react2.useCallback)(
        (selector) => typeof props.useSessionStatus === "function" ? selector(mergedStatuses) : void 0,
        [props.useSessionStatus, mergedStatuses]
      );
      const openMerged = (0, import_react2.useCallback)((sessionId) => {
        const pool = projected.familyMembersByRep.get(sessionId);
        if (!pool || pool.length < 2) {
          props.open(sessionId);
          return;
        }
        const hasMap = typeof rawStatuses?.get === "function";
        const withPending = hasMap ? pool.find((id) => rawStatuses.get(id)?.pendingInteraction !== void 0) : void 0;
        const withUnread = hasMap ? pool.find((id) => rawStatuses.get(id)?.completionUnread === true) : void 0;
        const target = withPending ?? withUnread ?? projected.openTargetByRep.get(sessionId) ?? sessionId;
        rememberedTargets.set(sessionId, target);
        props.open(target);
      }, [props, projected.familyMembersByRep, projected.openTargetByRep, rawStatuses]);
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        Original,
        {
          ...props,
          useSessions: useProjectedSessions,
          useWorkspaces: useProjectedWorkspaces,
          ...typeof props.useSessionStatus === "function" ? { useSessionStatus: useProjectedStatus } : {},
          open: openMerged
        }
      );
    }
    entry.component = ConversationTreeSidebar;
    let refreshDispose;
    const usedPriorities = new Set(slots.entries("sidebar.workspaces").map((item) => item.options?.priority));
    let refreshPriority = Number.MAX_SAFE_INTEGER - 1;
    while (usedPriorities.has(refreshPriority)) refreshPriority--;
    try {
      refreshDispose = slots.register(
        { name: "sidebar.workspaces", priority: refreshPriority, id: `${NS}#refresh-sidebar.workspaces` },
        () => null
      );
    } catch (error) {
      entry.component = Original;
      throw error;
    }
    return () => {
      if (entry.component === ConversationTreeSidebar) entry.component = Original;
      refreshDispose?.();
    };
  });
  return () => {
    controller.abort();
    stopMetaSync();
    stopSessionsWatch();
    metaListeners.clear();
    disposeSlot?.();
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
  "uiWorkspace",
  "locale",
  "connection",
  "uiConversation",
  "modelDirectories"
];
function apply(ctx) {
  const t = ctx.locale.bind(NS);
  let pendingChatSession = null;
  let pendingScroll = null;
  let conversationActionsRef = null;
  const metadataListeners = /* @__PURE__ */ new Set();
  const metadataSignal = {
    publish(meta) {
      if (!meta) return;
      for (const fn of metadataListeners) fn(meta);
    },
    subscribe(fn) {
      metadataListeners.add(fn);
      return () => {
        metadataListeners.delete(fn);
      };
    }
  };
  let pendingPreviewRequest = null;
  const previewRequestListeners = /* @__PURE__ */ new Set();
  const previewRequestStore = {
    request(sessionId, turn) {
      pendingPreviewRequest = {
        sessionId,
        turn: Number.isSafeInteger(turn) ? turn : null,
        nonce: Date.now() + Math.random()
      };
      for (const fn of previewRequestListeners) fn();
    },
    consume() {
      const next = pendingPreviewRequest;
      pendingPreviewRequest = null;
      return next;
    },
    subscribe(fn) {
      previewRequestListeners.add(fn);
      return () => {
        previewRequestListeners.delete(fn);
      };
    }
  };
  const isSessionArchived = (sessionId) => {
    const archived = ctx.workspaces?.list?.getSnapshot?.()?.archivedSessionIds;
    return Array.isArray(archived) && archived.includes(sessionId);
  };
  const navStore = createFamilyStore(ctx, (meta) => metadataSignal.publish(meta));
  ctx.effect(() => installStyles(), "dsh-conversation-tree: styles");
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-conversation-tree: dictionaries");
  ctx.effect(() => installSidebarFamilyMerger(ctx, metadataSignal), "dsh-conversation-tree: sidebar families");
  ctx.effect(() => navStore.watchSessions(), "dsh-conversation-tree: family sync");
  ctx.uiConversation.events.register(interruptedTurnActionsDefinition);
  const openBranch = async (sessionId, options = {}) => {
    if (isSessionArchived(sessionId)) {
      if (typeof conversationActionsRef?.setView === "function") {
        previewRequestStore.request(sessionId, options?.turn);
        conversationActionsRef.setView("branches");
        return;
      }
      throw new Error(t("branch.archivedError"));
    }
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) await ctx.sessions.refresh();
    if (ctx.sessions.list.getSnapshot().byId[sessionId] === void 0) {
      throw new Error(`branch "${sessionId}" is not available in the session list`);
    }
    pendingChatSession = sessionId;
    if (typeof ctx.uiWorkspace?.openSession === "function") {
      await ctx.uiWorkspace.openSession(sessionId);
    } else if (typeof ctx.sessions?.open === "function") {
      await ctx.sessions.open(sessionId);
    } else {
      throw new Error("uiWorkspace.openSession is not available");
    }
  };
  const openTurnFromCanvas = async (targetSessionId, turn) => {
    if (isSessionArchived(targetSessionId)) {
      previewRequestStore.request(targetSessionId, turn);
      return;
    }
    const activeId = activeMainSessionId(ctx.sessions.list.getSnapshot());
    pendingScroll = Number.isSafeInteger(turn) ? { sessionId: targetSessionId, turn } : null;
    if (targetSessionId === activeId) {
      conversationActionsRef?.setView?.("chat");
      if (Number.isSafeInteger(turn)) {
        setTimeout(() => {
          if (pendingScroll?.sessionId === targetSessionId) {
            const targetTurn = pendingScroll.turn;
            pendingScroll = null;
            highlightTurnRow(targetTurn);
          }
        }, 30);
      }
      return;
    }
    await openBranch(targetSessionId, { turn });
  };
  const loadSessionPreview = async (targetSessionId) => ctx.connection.rpc.call(
    "/dsh-conversation-tree",
    "preview",
    { sessionId: targetSessionId }
  );
  const unarchiveBranch = async (targetSessionId) => {
    if (typeof ctx.uiWorkspace?.unarchiveSession === "function") {
      await ctx.uiWorkspace.unarchiveSession(targetSessionId);
    } else if (typeof ctx.workspaces?.unarchiveSession === "function") {
      await ctx.workspaces.unarchiveSession(targetSessionId);
    } else {
      throw new Error("uiWorkspace.unarchiveSession is not available");
    }
    void navStore.revalidate(targetSessionId, true).catch(() => {
    });
  };
  const createBranch = async (payload, signal) => {
    let modelSelection;
    if (payload.modelSelection !== void 0) {
      modelSelection = plainModelSelection(payload.modelSelection);
    } else {
      try {
        modelSelection = await currentModelSelection(ctx, payload.sessionId);
      } catch {
        modelSelection = void 0;
      }
    }
    const result = await ctx.connection.rpc.call(
      "/dsh-conversation-tree",
      "branch",
      {
        ...payload,
        ...modelSelection === void 0 ? {} : { modelSelection }
      },
      signal
    );
    if (result?.ok && typeof result.value?.sessionId === "string") {
      await navStore.revalidate(result.value.sessionId, true);
    }
    return result;
  };
  const renameBranch = async (targetSessionId, label) => {
    const result = await ctx.connection.rpc.call("/dsh-conversation-tree", "metadata", {
      action: "rename",
      sessionId: targetSessionId,
      label
    });
    if (!result?.ok) throw new Error(resultError(result));
    metadataSignal.publish(result.value?.metadata);
    await navStore.revalidate(targetSessionId, true);
  };
  const toggleDetachBranch = async (targetSessionId, detached) => {
    const result = await ctx.connection.rpc.call("/dsh-conversation-tree", "metadata", {
      action: "detach",
      sessionId: targetSessionId,
      detached
    });
    if (!result?.ok) throw new Error(resultError(result));
    metadataSignal.publish(result.value?.metadata);
    await navStore.revalidate(targetSessionId, true);
  };
  const injectBranch = () => ({
    createBranch,
    navStore,
    openBranch,
    workspaces: ctx.workspaces,
    getModelDirectory: (sessionId) => ctx.modelDirectories.directoryFor(sessionId)
  });
  ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "branches",
    order: 20,
    locale: NS,
    label: () => t("view.tree"),
    inject: () => ({
      navStore,
      workspaces: ctx.workspaces,
      previewRequestStore,
      openTurnFromCanvas,
      loadSessionPreview,
      unarchiveBranch,
      renameBranch,
      toggleDetachBranch
    })
  }, ConversationTreeView));
  ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
    name: "conversation.chat.turnTail",
    id: "user-branch-actions",
    order: 20,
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
      locale: NS,
      store,
      inject: (_sessionId, actions) => {
        conversationActionsRef = actions;
        return {
          enterChat: () => {
            if (pendingChatSession !== _sessionId) return;
            pendingChatSession = null;
            actions.setView("chat");
          },
          consumePendingScroll: (currentId) => {
            if (pendingScroll?.sessionId !== currentId) return null;
            const turn = pendingScroll.turn;
            pendingScroll = null;
            return turn;
          }
        };
      }
    }, ChatNavigationGuard);
  });
}
return module.exports;}});
