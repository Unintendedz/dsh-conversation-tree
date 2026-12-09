# dsh-conversation-tree

English | [中文](./README.zh.md)

Immutable conversation branching, model-aware regeneration, AI reply editing, and a compact Turn Canvas for DeepSeek Harness:

- **Edit a prompt**: click **Edit prompt** below a user message to open a compact inline editor in place of the original bubble—no modal. Non-text attachments and later steering messages in that turn stay intact, and you can pick a model and reasoning effort for the new branch. Stopped turns remain editable even when an interrupted step has no `turn/end` event.
- **Regenerate & compare models**: use the split `↻ | ▾` control in the assistant action row. Click `↻` to immediately rerun all human messages of that turn with the current session model, or click `▾` to rerun the exact same turn with another model for side-by-side comparison. Hidden runtime context is excluded.
- **Edit a reply**: click **Edit reply** in the assistant action row to edit the finalized reply inline. Saving creates a new child branch that preserves the exact inherited prefix before the reply, writes the edited text with stale reasoning blocks stripped, closes the turn without calling a model, and lets you continue the conversation from the revised answer.
- **Instant inline switching**: messages with multiple versions show `‹ 2 / 4 ›` alongside a branch label, `Edited` tag, or short model badge when sibling branches use different models. Inline switchers stay scoped to plugin edits and regenerations without mixing in standalone native forks. A client family SWR cache and a revision-guarded host digest cache keep version switches instantaneous without full-tree reload flashes.
- **Compact Turn Canvas (including native DSH forks & archived read-only preview)**: the **Tree** tab draws the entire `parentSession` conversation family on a pan-and-zoom canvas with one summary card per turn—including DSH's native **Branch into a new conversation** and **Fork session** branches. Newly forked sessions appear immediately as clickable placeholder cards (`New fork`) before any follow-up message is sent and transition into full turn cards (`Fork`) once continued, with live updates as concurrent sessions progress. Runs of 3 or more unbranched non-terminal intermediate turns fold automatically into a single stack card and expand on click. Each card's `⋯` menu lets you **name a branch** (and for plugin-created branches, **promote to a standalone sidebar session** or fold back anytime). Clicking an active card opens that branch in Chat—including parent turns marked `Session end` when another active session terminates there. Archived branches are marked `Archived` (and archived parent endpoints `Archived end`): clicking an archived branch—or switching to an archived sibling from the inline `‹ ›` switcher—opens a **read-only preview drawer** scrolled to that turn without leaving the active chat or mutating archive state, with a one-click **Unarchive** button (which transitions to **Open in Chat** once restored).
- **Non-invasive sidebar folding**: plugin-created branches fold into a single sidebar row per family in the `sidebar.workspaces` view layer—aggregating recency, running state, unread completions, and pending approvals—without modifying host `archivedSessionIds`. DSH's native forked sessions and manually promoted branches remain independent sidebar entries for running parallel conversations while still appearing in the shared Turn Canvas. Both workspace-attached and projectless conversations are supported.

Every edit or regeneration creates an immutable physical child session (`parentSession`) so source history is never overwritten. Branch model selections wrap `agentDefaultModel.saveSelection` in an async-local scope so selecting a model for a branch never overwrites your host-wide default model, while ordinary model switches keep their normal behavior. Mutable branch labels and standalone promotion flags are stored atomically under `<DSH_HOME>/storages/dsh-conversation-tree/metadata.json`.

## Requirements

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0-0` (verified on `0.2.2-rc.5`, V4 session format)
- Web or Desktop profile (`web` shown below)

## Install

```sh
dsh plugin --profile web add github:Unintendedz/dsh-conversation-tree#v1.2.0
```

Restart the running DSH Web service (or reload the Desktop app) after installation.

## Update

Install the new release tag, then restart the service:

```sh
dsh plugin --profile web add github:Unintendedz/dsh-conversation-tree#v1.2.0
```

## Uninstall

```sh
dsh plugin --profile web remove dsh-conversation-tree
```

## Development

```sh
npm install
npm run build
npm test
```

Set `DSH_NATIVE_ROOT` to an installed DSH package root containing its `node_modules` to include native V4 Session, zstd JSONL persistence, Session Controller model-isolation, and Cordis integration tests. Always run integration and browser checks against a fresh temporary `DSH_HOME` with synthetic data rather than an existing user profile.

Host modules live in `lib/index.js`, `lib/branch-core.js`, `lib/navigation.js`, `lib/metadata-store.js`, and `lib/session-model-selection.js`. Browser sources live in `src/client.jsx`, `src/canvas.jsx`, and `src/tree.js`, bundled into `lib/client.js` with pinned `esbuild`.
