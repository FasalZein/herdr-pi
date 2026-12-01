# herdr-pi architecture

herdr-pi holds Pi tools inside Herdr (the bridge, the pi-asks card, the "?" on agent rows) and an optional
Herdr look (the arcs layout and its mods). Terms are defined in [GLOSSARY.md](GLOSSARY.md).

## Modules

| Module | Interface | What it hides |
|---|---|---|
| `lib/ask-model.js` (pure, deep) | `parseSession`, `parseAsk`, `parseAnswerFile`, `serializeSession`, `answerFile`, `liveness`, `pendingAsks`, `askTerminal`, `asksByTerminal`, `newestByTerminal`, `terminalNames`, `runCounts`, `runningByTerminal`, `safeName`, `timedOutSends`, `sessionLabel`, draft ops (`emptyDraft`, `toggleOption`, `setOther`, `missing`), `encodeResponse` | the record format and its version, validation that never throws, stale/dead rules, which row shows a subagent's ask, which name a terminal's row takes and how many subagents it runs, and pi-ask's answer rules (single vs multi, Other text, required questions) |
| `bridge/` (Pi extension, one per Pi process) | default export `herdrPiBridge(pi)`; features implement `Feature { name, start(ctx) => stop }` | the state dir layout, atomic writes, the heartbeat, dead-session sweeping, and pi-ask's event channels |
| `bridge/session-store.ts` (adapter) | `openSessionStore(dir, identity) -> { record, answersDir, update, close }`, `sweepDead`, `pidAlive` | file I/O for one session record |
| `lib/coalesce.js` (pure) | `coalesce(run, minMs, now, sleep)`, `onlyTempPaths(paths)` | the mods' session-record watch: at most one load per second per mod copy, a burst merged into one load after it, none lost; watch batches of only `*.tmp` paths ignored |
| `lib/subagent-runs.js` (pure) | `runChanges`, `applyRunChanges`, `entryChanges`, `rebuildRuns`, `runningRuns`, `ENTRY_TYPE` | which pi-subagents events start, ping and end a run, delivery order, duplicates, resumes, and the replay of a session branch |
| `bridge/subagents.ts` | `trackSubagents(pi, session) -> rebuild(ctx)` | Pi's tool_result / message_end / session_tree hooks and the bridge's own session entry for launches |
| `bridge/asks.ts` (feature) | `asks: Feature`, `scanAnswers(dir, sessionId, deliver, now)` | pi-ask:started / completed / submit / submit-result, answer-file intake (see "Answer intake") |
| `mods/pi-asks` (Herdr mod) | the ask card, opened as a popup with `props.terminal` or by `mod.open` (newest ask); command `pi-asks.answer-recommended` for tests | drawing (`ui.js`), state-dir reads and answer writes (`state.js` adapter) |
| `mods/pi-asks/agents-hook.js` | `piAsksWatch(view, cx)`, `piAskBadge(view, t, address)`; command `<host mod>.open-ask` (`spaces-plus.open-ask`, `agents-plus.open-ask`) | the "?" badge and the popup it opens |
| `mods/spaces-plus` (Herdr mod, full folder) | a clone of Herdr's shipped `spaces` sidebar with aurora marks (`DESIGN.md` beside it); with `props.tree` (arcs layout) one tree of spaces and their agent and terminal rows, a Priority view and a rail, agent-row logic ported from the shipped `agents` list; `marks.js`: `renderMark`, `markSvg`, `huesFor`, `seedOf` | the mark shader (port of `tools/gen_marks.py`, differential test `test/spaces-plus-marks.test.js`) and its SVG cache in `<app>/data/spaces-plus/marks` |
| `lib/agent-name.js` (pure) | `agentLabel(terminal, names)`, `clean(title)` | the tree's name rule (spaces-plus DESIGN.md round 5b: subagent name, hc/pane name, cleaned title, template, program); toast-plus uses it, and a differential test holds it equal to spaces-plus's own `subLabel` |
| `mods/toast-plus` (Herdr mod; `DESIGN.md` beside it) | the arcs layout's root `"toast"`; `model.js`: placement on the gridlines, frost mapping, deck and fan-out, dismiss times, swipe and click, `statusOf`, `programFor`, `placeLine` | the hand-off: each Herdr toast overlay (the receiver) adds the toast to shared `toast-plus.items`, closes itself, and makes sure one frameless window overlay (the stack, id in `toast-plus.window`, taken ids in `toast-plus.seen`) draws every toast; how Herdr's own agent toasts look (`test/fixtures/toast-plus/agent-done.json`: "<Program> finished", body "<space> / <tab>", action `agent.focus {terminal}`); Lucide level icons in `icons/`; the space orb read from the spaces-plus mark cache (`marks.js` copied in) and subagent names from the bridge records (`pi-asks/state.js` and `lib/` copied in) |
| `mods/pane-plus`, `mods/workspace-chrome-plus` (Herdr mods, full folders) | clones of Herdr's `pane` header and `workspace-chrome` for the arcs layout (`layouts/arcs.json`) | the glass pane header (no fill, lit top edge, focus edge in copper to ice) and a brand row / rail that read the layout's `traffic_lights`, `padding` and the sidebar's `min` |
| `mods/agents-plus` | `agents-plus.patch` (1 import + 3 one-line hunks) over Herdr's shipped `agents` mod | nothing new: it is the shipped list plus the hook |
| `tools/` | `dev-install.sh`, `dev-check.sh`, `install-config.mjs`, `import-closure.mjs`, `merge-mod-json.mjs` | install-time copying (mods cannot import outside their folder at run time), config merges, drift detection |
| `assets/backgrounds/` | `nebula-4k.png` and `nebula-frost.png`: the arcs wallpaper and its toast frost, generated from a text prompt (`README.md` beside them) | — |

Leverage: `lib/ask-model.js` is written once and used by the bridge (Node, TypeScript import) and by
both mods (copied in at install). Locality: every rule about what a valid ask, record or answer is
lives there; the adapters only move bytes.

## The bridge seam (the key decision)

Herdr mods cannot open sockets; they can read and write files (`readTextFile`, `writeTextFile`,
`fs/promises`), watch folders (`watchFolder`) and run programs (`exec`). Pi extensions can do
anything Node can. So the seam between a Pi process and Herdr is a **state dir** of files:
`$HERDR_PI_STATE` or `~/.local/state/herdr-pi`.

### Design A (chosen): one JSON snapshot per session + one file per answer

```
~/.local/state/herdr-pi/
  sessions/<safe(sessionId)>.json        written only by that session's bridge
  answers/<safe(sessionId)>/<requestId>.json   written only by Herdr mods, taken and deleted by the bridge
```

`safe(id)` is `safeName` (lib/ask-model.js): `[A-Za-z0-9_-]` stay, every other UTF-16 unit (`.` and `%` included)
becomes `%XXXX` (4 hex digits), so distinct ids give distinct names and no name is `.` or `..`; `""`, `.` and `..`
are refused (throw). Until 2026-11-26 the escape was `%XX` of variable width and kept `.` (not injective). Pi's
session ids are UUIDs (`[0-9a-f-]`), which both forms leave unchanged, so no live path moved. A record or answer folder
written under an old name for any other id: readers list `sessions/` and never build a record's name, so old records still
read, and a bridge rewrites its record under the new name at its next `session_start` (the old file is swept once its pid
is gone). Bridge and mods ship together (one `lib/`, copied in at install): `npm run dev:install` and `/reload` in
running Pi sessions together.

- Session record (version 2): `{version, sessionId, sessionFile, pid, cwd, name, parentSession,
  terminal, heartbeatAt, asks: AskRecord[], results: SubmitResult[], children: SubagentRun[]}`. Version 1
  (written by bridges before 2026-11-26, until their Pi runs /reload) has no `children`; readers accept both and read
  1 as 2 with `children: []`.
- Subagent run (`children`, see "Subagent runs" below): `{runId, name, agent, sessionFile, mode:
  background|interactive|null, startedAt: ms|null, state: running|pinged}`, the runs this session launched that have
  not ended. `sessionFile` is the child's session file (the `sessionFile` of its own record, when it writes one). `name` is
  `PI_SUBAGENT_NAME` (subagent children), `parentSession` is `PI_SUBAGENT_PARENT_SESSION` (the
  parent's session file), `terminal` is `HC_TERMINAL_ID` only when stdout is a TTY (a headless
  child inherits its parent's id and has no terminal of its own).
- Ask record: pi-ask's started event, normalised: `{flowId, title?, context?, createdAt,
  questions: [{id, label, prompt, type: single|multi, required, options: [{value, label,
  description?, recommended?, freeform?}]}]}`.
- Answer file (version 1): `{version, sessionId, flowId, requestId, response}` where `response` is
  exactly pi-ask's `pi-ask:submit` response (remote-events.md):
  `{kind: "answer", mode: "submit", answers: {qid: {values?, customText?}}}` or `{kind: "cancel"}`.
- Atomic writes: the bridge writes `<file>.<pid>.tmp` and renames; mods write `<requestId>.json.tmp` with
  `writeTextFile(path, text, null)` (Herdr promises atomic replacement only for existing files, not creation) and rename
  it with `exec("mv", …)` (Herdr's `fs/promises` has no rename; `mv` within one folder is `rename(2)`).
- Answer intake (`scanAnswers`, on the folder watch and every 2 s): a file that fails to parse and is younger than 5 s
  stays for the next scan (a mod older than the `.tmp` + rename may still be writing it); every other file is taken by
  renaming it to `<file>.<pid>.taken` (of two bridges on one sessionId, e.g. a session resumed twice, only one gets
  it), deleted, and submitted only when it parses and names this session (else a log line). A file another process
  took or removed first is skipped.
- Races between Pi processes: a record or answer file that disappears between a listing and its read (another Pi's sweep
  or scan) counts as already gone. The heartbeat remakes the state dir when it was removed and never throws out of its
  timer; the answer watcher's errors are logged and the 2 s poll goes on.
- The card's "Sent, waiting for Pi…" turns into an error after `SEND_TIMEOUT_MS` (15 s) without a submit result.
- Mods load the records at most once per second per copy (`lib/coalesce.js`), on watch batches that hold more than
  `*.tmp` paths and on their poll timers.
- Single writer per file: no locks needed.
- Liveness: the bridge rewrites its record every `HEARTBEAT_MS` (20 s). A reader calls a record
  **dead** when its pid is gone (dropped), **stale** when the pid lives but the heartbeat is older
  than `STALE_MS` (90 s; still shown, marked "not responding"), else **live**.
- Cleanup: on `session_shutdown` and process exit the bridge deletes its record and answer folder (one exit listener per
  process, on `globalThis`, runs every live instance's stop: Pi makes an instance per /new, /resume, /fork and /reload);
  on every `session_start` it sweeps records whose pid is dead (crashes, kill -9).
- Acknowledgement: the bridge emits `pi-ask:submit` with the file's `requestId`, records
  `pi-ask:submit-result` on its record (`results`, last 20), and pi-ask's `pi-ask:completed`
  removes the ask. The card shows "Sent, waiting for Pi…" until a result for its requestId arrives;
  a refusal (`invalid_answer`, `flow_not_found`) shows as an error on the card; the ask
  disappearing closes the popup.

### Design B (rejected): append-only event log + shared inbox

One `events.jsonl` all bridges append to (started / completed / heartbeat), and one `inbox.jsonl`
mods append answers to, each bridge tailing it and filtering by session.

| | A: snapshot per session | B: event log |
|---|---|---|
| Reader cost | read N small files | replay the whole log (or keep offsets) |
| Concurrent writers | one per file | many processes append one file; needs O_APPEND discipline mods don't have (`writeTextFile` replaces whole files) |
| Crash cleanup | delete one file by pid | compaction pass rewriting the log |
| Answer idempotence | file per requestId; deleted after delivery | inbox offsets per bridge, or duplicates |
| History (later: session search) | none | free |

A wins on every point this slice needs; B's one advantage (history) belongs to the later session
index, which reads Pi's own JSONL instead.

## Where asks show: the spaces-plus tree and agents-plus

On the arcs layout the "?" sits on the agent rows of the spaces-plus tree; `dev-install.sh` copies
the same hook closure into spaces-plus. Those rows port their logic from the shipped agents list
(`<app>/mods/agents/main.js`) by hand, so the sha256 that `dev-check.sh` compares for that file is
the drift check for both: when it fails, redo the agents-plus patch and re-check the spaces-plus port.
On main-copy the "?" sits in agents-plus.

There is no panel. Herdr's shipped agents list is cloned as `agents-plus`: `dev-install.sh` copies the shipped mod, applies `agents-plus.patch` with no
fuzz, merges `mod.add.json` into its `mod.json`, records the shipped `main.js` sha256, and copies
in only the import closure of `pi-asks/agents-hook.js`. `dev-check.sh` reports drift when Herdr
ships a new agents list. The layout's `agents` block points at `agents-plus`
(`install-config.mjs`, backup first).

A row's "?" counts the asks whose `askTerminal` is that row's address: the asking session's own
terminal, else the nearest ancestor session's (matched by `parentSession` = parent's
`sessionFile`) for headless children. Sub-agent rows get their own "?". Clicking opens the pi-asks
card as a popup at the pointer (on the row). `cmd-shift-a` and the palette entry run
`mod.open:pi-asks`, which shows the newest pending ask. That is agents-plus (main-copy): it draws no
row for a headless child, so the child's asks count on its ancestor's row.

The spaces-plus tree (`piAsksWatch(view, cx, { rows: true })`) also reads the session records through the hook's
poll and folder watch, no second poller:
- Sub-agent rows are only the sub-agents that have a terminal (Herdr can focus or peek them). Background (headless)
  subagents get no row (owner, 2026-11-26: Herdr cannot open them); their asks show on the nearest ancestor's
  terminal row (`asksByTerminal`), as in agents-plus. This replaced round 5b's headless rows (`headlessByTerminal`,
  `askRow`, `asksByRow`, pi-asks `props.row`).
- `terminalNames`: a terminal's subagent name (record `name`, from `PI_SUBAGENT_NAME`; the newest
  heartbeat of its not-dead records) labels its sub-agent row, before the terminal's cleaned title
  and the program name. A subagent whose Pi does not load the bridge has no record, so its row falls back to the title.
- `runningByTerminal`: a parent agent row's count chip is the number of running runs its own record lists
  (`children`, see "Subagent runs"; background ones included) that still run by their child's records (`runCounts`),
  at least its working sub-agent terminal rows (all depths; a Pi still on a version 1 bridge lists none). A child record
  never adds to a count, so a child whose parent is gone counts nowhere, and a run its parent saw end counts no more.
  A child's records are the ones on the run's `sessionFile` (for a launch call in flight, which has none yet: the ones
  whose `parentSession` is the parent's session file and whose `name` is the run's). A run counts while one of them is
  not dead; it stops when all are dead (killed, crashed); with none it counts for `CHILD_GRACE_MS` (30 s) after
  `startedAt`, then no more. The grace: a child Pi writes its first record 0.6-0.7 s after it starts (measured
  2026-11-26, three runs of `pi --mode json -p` with the bridge: 707, 602, 625 ms). So a child whose Pi does not load
  the bridge counts only for those 30 s. When several not-dead records share a terminal, the newest heartbeat wins, ties
  to the greater sessionId (`newestByTerminal`, also behind `terminalNames`).
- Subagent-done sound: the tree plays `<app home>/sounds/subagent-done.mp3`, when that file exists, on a load where a run it
  counted (`runningRuns`) no longer counts (`runEnds`): once per load, never on its first load, each run once; a launch
  call in flight swapped for its started run (same parent, name and agent) is no end.
- Right-click on an agent or sub-agent row that has a pane opens Herdr's own menu for that pane (the shipped `menu`
  mod, `props: { tab: "pane", target: { pane, terminal } }`, as the shipped tabs mod opens it). Command
  `spaces-plus.agent-menu` opens it for the focused pane (scripts and tests).

### Subagent runs

The parent's bridge is the one that knows its children: a child whose Pi does not load the bridge (started before
the bridge joined its agent definition, or with a `PI_SUBAGENT_EXTENSIONS` list without it) writes no record. The
bridge reads only pi-subagents' documented surfaces, as a child-ledger Pi extension does: the
`subagent` / `subagent_resume` tool results with `details.status` "started" (one run, or a batch's
`details.children`), and the `subagent_result` (one run, or the fork's grouped `details.results`) and
`subagent_ping` custom messages. A launch inside codemode fires `tool_result` but is not stored in the branch, so
the bridge also appends its changes as a custom entry `herdr-pi-subagents` (never sent to the model). On every
`session_start` and `session_tree` it replays the branch (its own entries, child-ledger's `child-ledger` entries
for older sessions, tool results and messages) and rewrites `children`.

Rules (`applyRunChanges`, property tests in `test/subagent-runs.property.test.js`): run ids are unique per launch (a
resume reserves a new id on the same session file); a result ends a run for good, also when it arrives before the
launch event; a ping makes it `pinged` (not counted); a launch on a pinged run's session file (a resume) retires it;
duplicate events change nothing.

A blocking launch (every launch inside codemode, where pi-subagents forces sync, and agents with `async: false`)
returns no "started" result until its children end. So the bridge also counts a launch call in flight: on
`tool_execution_start` of `subagent` / `subagent_resume` (Pi emits it for codemode's nested calls too) its children
(from the call's args) run as `<toolCallId>#<i>`, named from the args, until `tool_execution_end` or the call's
"started" result. These are not stored in the branch: a restarted process has no call in flight. A child killed without a result message
stays `running` in the parent's `children` (a rebuild after `pi --resume` replays its launch with no end), but readers
stop counting it once its record is dead or, with no record, 30 s after its start (`runCounts`, "Where asks show").

## Install

`npm run dev:install` (= `tools/dev-install.sh [core] [look] [key] [all]`, default all) installs into
`$HERDR_APP_HOME` (default `~/.config/herdr-app`) and `$PI_AGENT_DIR` (default `~/.pi/agent`), in parts:

- core: pi-asks and agents-plus (with the pi-ask hook's import closure copied in) into `mods/`; `install-config.mjs`
  switches agents -> agents-plus in every layout of the person's own that has an agents block (not arcs.json, and
  never Herdr's shipped layouts: `main`, `terminals`, `win98` and any `layout:<name>` in `installed.json`).
  Herdr replaces its shipped layouts whole on every start and moves an edited one aside as `<name>-edited` (Herdr's
  guide, "Layouts"), so with no own layout that has an agents block, main is cloned to `layouts/main-copy.json`
  (`cloned_from: {name: "main", version}` as `layout.clone` writes it; the version from `update-notes.json`
  `last_run`) and the clone is switched. It also merges the Pi agent dir's `settings.json` `packages` (this repo
  as a local package; its package.json `pi.extensions` names the bridge; a missing settings.json is created; a
  missing Pi agent dir is refused).
- look: spaces-plus, pane-plus, workspace-chrome-plus, toast-plus (with spaces-plus's `marks.js`, pi-asks's
  `state.js` and `lib/` copied in), `layouts/arcs.json` (no `preview` yet: Herdr's settings then show a plain frame), and the wallpaper and its frost as
  `backgrounds/herdr-pi-arcs.png` / `herdr-pi-frost.png` (the source files are named once, at the top of
  dev-install.sh). No config file is edited. The layout uses only these mods and Herdr's shipped `tabs`, `files`,
  `changes` and `workspace-status`.
- key: keys.json `cmd-shift-a` -> `mod.open:pi-asks` (refuses if bound to something else).

Order: every part is staged in a temp dir first (the patch applied, the shipped files hashed, the closures copied),
then `install-config.mjs --check` computes every config change and its refusals (key clash, missing Pi agent dir),
and only then are the mods copied and the configs written. A failed stage or check leaves both homes as they were.
Refusals print one line naming the fix. Each config file is backed up once per day as `<file>.bak-herdr-pi-<date>`
before its first change; each changed file is replaced by a temp file and a rename (Herdr live-reloads these files).

Drift: core records the sha256 of the shipped agents `main.js` (agents-plus); look records, in
`<app>/data/herdr-pi/shipped.sha256`, the shipped `spaces`, `workspace-chrome` and `pane` `main.js` that spaces-plus,
workspace-chrome-plus and pane-plus were cloned from, and the agents `main.js` that spaces-plus's agent rows are
ported from (so a look-only install still sees a change to it). `npm run dev:check` checks the records present and fails when
a file changed: port the change into the clone, then install again.

Tests: the differential tests import pi-ask's own validator (`src/remote-ask.ts`) from the devDependency
`@fasalzein/pi-ask`, pinned to the tarball of its public v1.2.0 tag. Node strips TypeScript types only outside
`node_modules`, so `test/support/pi-ask-ts.js` (loaded by `node --import`) strips that package's `.ts` files.

## Later slices (seams only)

- **Live agents list** (model, thinking, context %, current tool, elapsed): a new bridge `Feature`
  adding a `status` field to the session record (bump to version 2, readers accept 1 and 2); the
  row reads it through the same hook.
- **Subagent tree with jump-to-pane and inline asks**: `parentSession`/`sessionFile` already form
  the tree; `askTerminal` is its first user.
- **Session search/resume**: not through the state dir. A separate indexer (sqlite3 FTS5 over
  `~/.pi/agent/sessions/**/*.jsonl`, re-indexing a file only when its size+mtime changed) run by a mod via
  `exec`.
