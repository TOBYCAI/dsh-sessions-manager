# dsh-sessions-manager

> [中文](./README.md) | English

![GitHub stars](https://img.shields.io/github/stars/TOBYCAI/dsh-sessions-manager?style=flat-square&color=facc15)
![Downloads](https://img.shields.io/github/downloads/TOBYCAI/dsh-sessions-manager/total?style=flat-square&color=14b8a6)
![License](https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square)
![daily compat](https://img.shields.io/github/actions/workflow/status/TOBYCAI/dsh-sessions-manager/compat.yml?branch=main&label=daily-compat&style=flat-square)
![DSH plugin](https://img.shields.io/badge/DSH-plugin-4d6bfe?style=flat-square)

Full session lifecycle management for **DeepSeek Harness (DSH)**.

Out of the box, DSH only lets you archive a session—you cannot delete old conversations, move them to another workspace, inspect subagent and fork lineage, or see which forgotten threads are quietly consuming disk space. **dsh-sessions-manager** fills these gaps through a dedicated Settings panel and sidebar integrations, without forking or patching DSH's core source code.

---

## Quick Start

```sh
dsh plugin --profile desktop add dsh-sessions-manager
```

Restart DSH after installation. You will find the new **Settings → 会话管理 (Session Manager)** panel and four new actions in each sidebar session's `⋯` menu.

### Alternative Installation

```sh
# Track the latest commit on main
dsh plugin --profile desktop add "github:TOBYCAI/dsh-sessions-manager"

# Local development (clone and link)
git clone https://github.com/TOBYCAI/dsh-sessions-manager.git
dsh plugin --profile desktop add link:/path/to/dsh-sessions-manager
```

> If you also use `dsh web`, run the same command with `--profile web`.

### Uninstall

```sh
dsh plugin --profile desktop remove dsh-sessions-manager
```

Uninstalling the plugin never modifies or deletes your session logs. Any sessions previously moved to the recycle bin remain safely in DSH's native **Archived** list and can be restored from there at any time.

---

## Feature Overview

| Location | Additions |
|---|---|
| **Sidebar `⋯` Menu** | Mark unread, Star / Unstar, Move session, Delete session (to recycle bin) |
| **Sidebar Session List** | Drag-and-drop workspace migration, Subagent/side folding badge (`▸ N`), Fork badge (`⑂ 分支`), Manual unread dot (blue) |
| **Settings → Session Manager** | Global search, multi-facet filters, lineage grouping, stars & tags, saved presets, session details & export, batch actions |
| **Settings → Maintenance & Bin** | Disk usage breakdown, auto-archive rules, recycle bin restore & permanent purge |

---

## Sidebar Enhancements

### Session `⋯` Menu

Alongside DSH's built-in actions (Pin, Rename, Fork, Copy Session ID, Archive), four new actions are inserted in order of impact. Each carries a leading icon matching the stroke weight and size of the built-in items, without adding row height:

- **Mark unread** (top): Turns the session's status dot blue. The mark clears automatically when you open the session, or you can click the blue dot directly to dismiss it.
- **Star / Unstar**: Synced with the star toggle in the Settings panel using the same local index (menu state refreshes within 30 seconds).
- **Move session** (below Archive): Opens a submenu listing available workspaces; the current workspace is marked and disabled.
- **Delete session** (bottom, in red): Moves the session to the plugin's recycle bin rather than immediately deleting it from disk.

> **Implementation note**: Starting in DSH `0.2.2`, context menus are rendered inside a host portal, making DOM traversal back to the session row impossible. The plugin registers via the official `ctx.contextMenus.register({ target: 'session' })` API, where the host supplies the session ID directly. On `0.2.0`–`0.2.1`, it automatically falls back to DOM injection.

### Drag-and-Drop Workspace Migration

You can drag any session row directly onto a target workspace header in the sidebar and drop to migrate it:

- Valid targets highlight on hover; dropping onto the current workspace is blocked, and any failure surfaces clear feedback.
- Hovering near the top or bottom edge of the sidebar while dragging triggers smooth auto-scrolling (accelerating closer to the edge and stopping at list boundaries), allowing you to reach off-screen workspaces.

> **Starting with DSH `0.4`**: workspace membership is decoupled from cwd, so moving a session only changes its membership (sidebar grouping). The log directory is not relocated and the session's cwd is left untouched — that is the official `attachSession` semantic. On `0.3` and earlier the log is still physically relocated with frame0's cwd rewritten.

### Subagent/Side Folding & Fork Lineage

DSH's native sidebar hides subagent and side-conversation rows by design. Using official header metadata (`origin: 'subagent' | 'side'`, `parentSession`, `delegationDepth`), the plugin surfaces this hierarchy in place:

- **Bound-child folding**: Selecting or hovering a parent session reveals a `▸ N` badge (`N` = subagent + side-conversation count). Clicking expands indented child rows underneath; clicking a child opens it via DSH's official API. Deleting a child updates the count automatically. Inline tags only appear on hover or keyboard focus, so the row stays as plain as a native session at rest.
- **Side conversations (0.3.0+)**: Side conversations forked from a source session fold beneath it with a `⑂ 旁支` badge on the child row; delete/restore cascades with the parent. Rewind sessions (`origin: 'rewind'`) are treated as ordinary sessions per upstream semantics and never folded.
- **Fork badges**: Forked sessions display a green `⑂ 分支` badge; hover to inspect the source session.
- **Cold-start title loading**: On `0.2.2+`, titles are read from the host's persisted projection cache (header-only, zero log I/O). Cache misses are warmed in batches in the background using skeleton placeholders until resolved. Genuinely untitled sessions display as `未命名 · <short id>`, with the full ID shown on hover.

> To stay in sync with the host's React tree, the sidebar only badges existing rows and injects bound children (subagents and side conversations) in place without reordering top-level items. For a full tree view, use the Settings panel.

### Status Dots

The plugin preserves DSH's four native status indicators (`StateDot` for running, waiting, finished-unread, and error) and adds one missing state:

| Dot | State | Behavior |
|---|---|---|
| 🔵 Blue | Manually marked unread | Set from the `⋯` menu; clears automatically on open or by clicking the dot |

---

## Settings Panel

### Views, Search & Filtering

- **Views**: **All**, **Active**, and **Archived** stay pinned at the top; **Starred**, **Empty**, and **Recycle Bin** tuck behind an expandable toggle at the end of the bar (staying expanded when selected).
- **Search & Filters**: The search box takes the whole first row (titles, IDs, and workspace names, with `Esc` to clear), and the four dropdowns below it split the width evenly: **Workspace**, **Tag**, **Sort**, and **Grouping**. Beyond real workspaces, the workspace filter includes two virtual groups: **未分组 (Ungrouped)** for sessions without a workspace, and **工作区已删 (Deleted Workspace)** for sessions whose directory no longer exists.
- **Summary Line**: Displays the exact count of visible sessions and folded subagents at the top of the list, with a one-click **Reset filters** link whenever a filter is active and a lightweight **Select all** link while nothing is selected.

### Lineage Grouping vs. Flat View

The **Grouping** selector at the end of the filter row supports two modes:

- **Lineage** (default): Nests subagents and side conversations beneath their parent sessions and groups forks from the same origin under a `▸ N 分支` header.
  - Branch groups sort chronologically (oldest first), while the source parent remains in place.
  - If a parent session is filtered out, archived, or deleted, the group header degrades gracefully to `来源：<short id>` so no branch is lost.
  - Bound children do not inflate top-level view counts or select-all selections. Orphaned children whose parents are absent from the current list are collected into a collapsed card at the bottom (auto-expanding on search hits).
- **Flat**: Mirrors DSH's native list, displaying all sessions and bound children inline for individual selection.

### Session Details & Export

Expanding any session reveals a detailed audit view:

- Disk usage
- Turn, step, user/assistant message, tool call, and image attachment counts
- Tool-usage distribution
- Web search and fetch records
- Files modified via `write` / `edit` (filtered to paths that still exist on disk)
- Lineage links (parent, fork children, subagents, side conversations); rewind sessions (`origin: 'rewind'`) are annotated next to the parent as standalone sessions

Two export options are available at the bottom:
- **Download raw log (ZIP)**: Calls DSH's official `session.export` endpoint, bundling subsessions and attachments (automatically hidden if unsupported by the backend).
- **Export Markdown**: Renders a clean, human-readable transcript with YAML front matter, per-turn sections, tool-call summaries, and deduplicated streaming deltas.

### Batch Operations

Selecting one or more sessions (hold `Shift` and click to select a range) expands a sticky action bar at the top of the panel for **Archive**, **Restore**, **Delete (to Recycle Bin)**, and **Move**.

- **Select all** only targets visible, individually checkable top-level rows—never hidden subagents or virtual group headers.
- **Batch delete** cascades to child subagents by default and reports the exact cascade count in the confirmation dialog.
- **Batch move** reuses the move sheet (supporting existing workspaces, new directories, or the native folder picker). Individual failures do not abort the rest of the batch and are reported per session.

### Stars, Tags & Saved Presets

- **Stars**: Toggle directly from the left side of any row with optimistic UI updates and automatic rollback on write failure. The **Starred** view is orthogonal to active/archived status.
- **Custom Tags**: Supports up to 200 global tags and 10 tags per session, with create, rename, merge, and delete operations. Deleting a tag only removes its definition and assignments—never the sessions themselves.
- **Filter Presets**: Save combinations of view, workspace, sort order, and tag filter (up to 20 presets) for one-click switching.

> Stars, tags, and presets are stored locally in plugin-owned indexes under your DSH data directory and do not sync across machines. Purging a session automatically cleans up its star and tag associations.

### Maintenance: Storage Usage, Tag Manager & Auto-Archive

A continuous segmented control in the top-right of the header holds the maintenance tools. Only one expands at a time, and all start collapsed so they never slow down initial rendering:

- **Storage Usage**: Aggregates log disk usage by workspace with proportional bars and session counts, plus a ranked list of the top 10 largest sessions.
- **Tag Manager**: Creates, renames, merges, and deletes custom tags in one place.
- **Auto-Archive**: Automatically archives sessions inactive for 30, 60, or 90 days (disabled by default). The currently active session and starred sessions are protected by default (star protection can be toggled off). Runs lazily at most once per day when opening the panel, with a manual **Check now** trigger.

---

## Recycle Bin

Deleting a session performs a **soft delete**: the log file stays in its original workspace directory while the recycle bin index tracks it for cleanup.

At the same time, the plugin marks the session in **DSH's native archive**. This guarantees that even if you disable or uninstall the plugin, deleted sessions will not reappear in your active list—they remain tucked away in DSH's Archived view. Restoring from the bin symmetrically reverses this state.

### Recycle Bin Actions

- **Restore**: Returns the session to its original workspace and pre-delete state.
- **Permanently Delete**: Physically removes the log directory (including any older coexisting log generations) and writes a tombstone so stale host indexes cannot resurrect it.
- **Remove Record Only** (ghost entry): when the log was deleted or moved outside the plugin and neither restore nor permanent delete can succeed, this clears just the recycle-bin record and writes a tombstone. It deletes **no files**—if the log is still on disk or the backend can still read the session, the request is refused so this never becomes a shortcut around permanent delete.
- **Subagent Cascading**: Deleting a parent session includes its entire subagent subtree by default (you can uncheck this in the confirmation dialog). Restoring and purging cascade the same way, while individually deleted subagents are never re-adopted by their parent.
- **Empty & Retention Policy**: Purge all items at once, configure automatic retention (Forever by default, or 7 / 30 / 90 days), and verify on-disk log integrity.

> **Integrity checks**: Both restore and permanent delete verify the actual file and generation path on disk first. If the target is missing or fails post-unlink verification, an explicit error is returned and the index entry is preserved—never reporting a false success.

---

## Screenshots

<details>
<summary>Expand for the 8 screenshots (sidebar menu / settings panel / starred / session details / batch move / auto-archive / storage usage / recycle bin)</summary>

![Sidebar ⋯ menu: mark unread, move session, delete session](assets/screenshot-session-submenu.png)

![Settings panel "Session Manager" (search and filters, lineage grouping, and the segmented maintenance toolbar)](assets/screenshot-session-settings.png)

![Starred (favorites) view](assets/screenshot-session-starred.png)

![Session details: disk usage / stats / tool usage and export](assets/screenshot-session-details.png)

![Batch move sheet and the sticky batch action bar](assets/screenshot-session-multimove.png)

![Auto-archive panel (segmented control expanded in the header)](assets/screenshot-session-autoarch.png)

![Storage usage analysis (segmented control expanded in the header)](assets/screenshot-session-storage.png)

![Recycle bin (restore and purge)](assets/screenshot-session-trash.png)

</details>

---

## How Key Edge Cases Work

### 1. Moving an Open Session (Queued Moves)

DSH enforces a single-writer lock on every session log. As soon as a session is opened or selected, the agent loop holds its write handle until the **DSH process exits**—switching to another session or waiting does not release it. Moving a locked file mid-write would corrupt the state or leave a ghost directory behind.

To handle this safely, locked sessions are **queued asynchronously**:
1. The move request is persisted to `~/.dsh/sessions-manager/pending-moves.json`, and the UI honestly reports the move as **queued**.
2. On the next DSH startup, the plugin retries aggressively (`0s, 1s, 3s, 6s, 12s, 30s`) to complete the move before the browser re-opens those sessions, then falls back to a 2-minute interval and session-release hooks.
3. The queue holds up to 50 entries. Items failing 5 consecutive times for **non-lock** reasons are dropped and logged (failures within the first 30 seconds of startup are ignored to avoid startup races).
4. Whenever the queue is non-empty, a **Pending Moves** section appears in the panel for cancellation. Completed or abandoned moves generate persistent notifications (up to 20 items, retained for 7 days) shown on your next visit.

> **Tip**: To move a currently open session, trigger the move to queue it, restart DSH, and **avoid opening that session immediately**—the migration will finish within seconds of startup.

### 2. How Empty Sessions Are Detected

Because newly created sessions always write header and lifecycle metadata frames, file size alone cannot identify empty sessions. Instead, the plugin inspects decoded event types:

- A session is marked empty only if it contains no substantive content events beyond the header.
- **Plugin-injected context is ignored**: `agent/inbox/spliced` events that only insert `plugin:*` sources or `form: 'instructions'` messages (without removing messages) still count as empty. Genuine user messages or unrecognized payloads count as non-empty.
- **Conservative by design**: Any session that fails decoding is treated as non-empty. Empty-session inspection, details, export, and physical migration verify JSONL/zstd integrity, so even a silent partial read fails explicitly instead of producing a false empty verdict or truncated export.
- Evaluation runs in a background queue and persists results by file fingerprint across restarts without blocking sidebar rendering. In the sidebar, empty rows are hidden—except for the **currently active session**, which always remains visible.

---

## Known Limitations

- **Open sessions require a restart to move**: Upstream write locks are held until process exit, so active sessions must wait in the move queue.
- **Runtime rollbacks can break newer logs**: DSH log migrations are one-way and keep older files alongside newer generations (the plugin reads the highest generation on disk). Back up `~/.dsh/sessions` before downgrading DSH.
- **Corrupted logs cannot be repaired**: Unknown events or damaged logs produce explicit errors and are protected from empty-session classification; the plugin does not attempt repairs.
- **Stars, tags, and presets are machine-local**: Stored in your local DSH data directory and not synced across devices.

---

## Compatibility

Supports **DSH `0.2.0` and later** (verified through `0.4.0-rc.1`), with client bundles compatible with both React 18 and React 19 runtimes, on both DSH Desktop and `dsh web` across macOS, Windows, and Linux.

| Runtime | Support Level | Notes |
|---|---|---|
| `0.4.x` | Full | Workspace ownership is recorded by `sessionIds`, with directories resolved via `environments.mainDirectory`; cross-workspace moves only change group membership and no longer relocate logs or rewrite frame0; permanent deletion goes through the official `reserveDeletion` reservation and returns 409 when the session is busy instead of detaching first |
| `0.3.x` | Full | React 19 client runtime; projection-cache reads via `sessionProjections.getProjectionsFromCache`; side conversations (`origin: 'side'`) folded and cascaded as bound children, rewind sessions (`origin: 'rewind'`) treated as ordinary sessions |
| `0.2.2 – 0.2.x` | Full | Uses official `contextMenus` registration, `settings.section.icon` slot, and `sessionProjectionCache` for zero-I/O cold titles |
| `0.2.0 – 0.2.1` | Basic | Falls back to DOM menu injection and log-based title correction; remaining actions are gated by capability probing |

> On unverified future runtimes, the plugin probes capabilities via `/archived-sessions/capabilities` and safely disables any operation whose underlying storage contracts cannot be verified.
>
> `0.1.x` is no longer supported. Side conversations are new in DSH 0.3.0: forked from a source session and bound to its lifecycle. The plugin gives them a dedicated badge, folding, cascade delete/restore, and lineage detail; rewind sessions are listed as ordinary sessions per upstream semantics and are never misclassified as branches or subagents. Hovering the version badge in the panel header reveals the active projection read face (`0.2` / `0.3`) for quick runtime-generation verification.

---

## Development & Architecture

`lib/` is prebuilt, so a fresh clone can be linked and used immediately without `esbuild`. To modify the source:

```sh
npm i -D esbuild
npm run build       # Rebuild lib/
npm run check:dist  # Verify reproducible build matches committed lib/ (run in CI)
npm test            # Run unit test suite
```

> Always run `npm run build` after bumping `package.json` so the embedded build stamp (`vX.Y.Z+hash`) stays in sync.

<details>
<summary>Expand for source layout and Host API routes</summary>

### Source Layout

```
package.json               npm metadata + dsh.bundle.patch + dsh.client registration
cordis.patch.yml           Injects plugin entry into the profile bundle
build.mjs                  esbuild script (emits lib/ with reproducible build stamp)
lib/index.js               Prebuilt host bundle (ESM)
lib/client.js              Prebuilt client bundle (ModuleLoader CJS handshake)

src/index.js               Host entry: /archived-sessions/* routes & orchestration
src/compat/capabilities.js Capability matrix per persistence generation
src/compat/persistence.js  Persistence adapter (prefers locate() verification, guarded fallback)
src/handle-era-ops.js      SessionHandle-era archive, move, and purge implementations
src/handle-era-paths.js    Three-tier guarded path derivation (root → layout → ID ownership → latest gen)
src/path-guard.js          Pure log-path ownership checks
src/active-session.js      Active-session heartbeat store (per-clientId buckets, 45s TTL)
src/pending-moves.js       Restart-persistent move queue & retry scheduler
src/move-notices.js        Queued-move outcome notice persistence & acknowledgement
src/auto-archive.js        Auto-archive settings (schema v4) & pure candidate evaluation
src/storage-stats.js       Disk usage aggregation (pure)
src/lineage.js             Lineage classification & event-type empty detection
src/projection-hints.js    Zero-I/O cold reader for the official projection cache
src/empty-scan-index.js    Disk cache for empty verdicts (fingerprint + TTL gated)
src/star-index.js          Star index (schema v3)
src/tag-index.js           Tag index (schema v4)
src/saved-filters.js       Saved filter presets (schema v1)
src/title-persist-index.js Persistent title & metadata index
src/session-meta-cache.js  In-memory metadata cache validated by content fingerprint
src/markdown.js            Session-to-Markdown transcript renderer
src/zstd-frame.js          Multi-frame zstd scanner & frame-0 cwd rewriter
src/state-temp-sweep.js    Cleanup for stale atomic-write temp files

src/client/index.jsx       Client entry: Settings UI, sidebar enhancements & slot registrations
src/client/logic.js        Unit-tested pure UI logic (folding, counts, filtering, drag scroll, etc.)
```

### Host Routes

| Method | Path | Description |
|---|---|---|
| `POST` | `/archived-sessions/capabilities` | Returns persistence generation, capability flags, and client self-diagnostics (`clientMenu` / `clientUi`) |
| `POST` | `/archived-sessions/active-session` | Reports the active session ID currently open in the client |
| `POST` | `/archived-sessions/sessions` | Lists all sessions and metadata for the Settings panel |
| `POST` | `/archived-sessions/archive` / `archive-many` | Archives one or multiple sessions |
| `POST` | `/archived-sessions/restore` / `restore-many` | Unarchives one or multiple sessions |
| `POST` | `/archived-sessions/delete` / `delete-many` | Soft-deletes into the recycle bin and native archive; cascades subagents by default (`cascadeSubagents: false` to opt out) |
| `POST` | `/archived-sessions/trash/list` | Lists sessions currently in the recycle bin |
| `POST` | `/archived-sessions/trash/restore` | Restores a trashed session along with any cascaded subagents |
| `POST` | `/archived-sessions/trash/purge` / `purge-many` | Permanently deletes one or all recycle-bin sessions (cascading by parent) |
| `POST` | `/archived-sessions/trash/settings` | Reads or updates auto-purge retention `{ retentionDays }` (`0 / 7 / 30 / 90`) |
| `POST` | `/archived-sessions/trash/verify` | Verifies on-disk log integrity for recycle-bin entries |
| `POST` | `/archived-sessions/workspaces` | Lists candidate target workspaces |
| `POST` | `/archived-sessions/move` / `move-many` | Moves sessions across workspaces; returns `{ queued: true }` if locked by DSH |
| `POST` | `/archived-sessions/pending-moves` | Inspects the pending-move queue |
| `POST` | `/archived-sessions/pending-moves/cancel` | Cancels queued moves `{ sessionIds }` |
| `POST` | `/archived-sessions/pending-moves/notices/ack` | Acknowledges and clears queued-move outcome notices |
| `POST` | `/archived-sessions/details` | Returns full session details (disk, turns, tools, fetches, modified files, lineage) |
| `POST` | `/archived-sessions/sidebar-state` | Returns authoritative titles, trash IDs, tombstones, lineage flags, background queue status, and move notices |
| `POST` | `/archived-sessions/lineage-tree` | Returns the recursive subagent tree |
| `POST` | `/archived-sessions/star/set` | Sets or clears stars `{ sessionId / sessionIds, starred }` |
| `POST` | `/archived-sessions/tags/list` / `create` / `rename` / `merge` / `delete` / `set` | Manages custom tags and session tag assignments |
| `POST` | `/archived-sessions/filters/list` / `save` / `delete` | Manages saved filter presets (up to 20) |
| `GET` | `/archived-sessions/export-md?sessionId=` | Exports a single session as human-readable Markdown |
| `POST` | `/archived-sessions/storage` | Aggregates disk usage per workspace and returns the top N largest sessions |
| `POST` | `/archived-sessions/auto-archive/settings` / `run` | Reads/updates auto-archive rules or triggers an immediate check |

</details>

---

## License

[MIT](./LICENSE) © TOBYCAI
