// Pure model of the subagent runs a Pi session launched (the parent's side of the subagent tree).
// Used by the bridge (bridge/subagents.ts), which feeds it pi-subagents' documented surfaces and publishes the
// result as the session record's `children`. No I/O, never throws.
//
// Surfaces (pi-subagents v2.9.x and a fork of it): the subagent and subagent_resume tool results with
// details.status "started" (one run in details, or a batch's runs in details.children); the subagent_result custom
// message (one run in details, or the fork's grouped run ends in details.results); the subagent_ping custom message.
// Run ids are unique per launch: a resume reserves a new run id for the same session file.

/** customType of the bridge's own session entry that holds observed launch changes (launches inside codemode). */
export const ENTRY_TYPE = "herdr-pi-subagents";
/** customType of a child-ledger Pi extension's entry (not in this repo): same open changes, read when replaying older branches. */
export const LEDGER_ENTRY_TYPE = "child-ledger";

const LAUNCH_TOOLS = new Set(["subagent", "subagent_resume"]);

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** @param {unknown} v @returns {string | null} */
const str = (v) => (typeof v === "string" && v ? v : null);

/**
 * @typedef {"running" | "pinged"} RunState  pinged: the child called caller_ping and closed; a resume starts a new run.
 * @typedef {{runId: string, name: string | null, agent: string | null, sessionFile: string | null,
 *   mode: "background" | "interactive" | null, startedAt: number | null, state: RunState}} SubagentRun
 * @typedef {{op: "open", runId: string, name: string | null, agent: string | null, sessionFile: string | null,
 *   mode: "background" | "interactive" | null, at: number}
 *   | {op: "ping", runId: string, name: string | null, agent: string | null}
 *   | {op: "end", runId: string, name: string | null, agent: string | null}
 *   | {op: "call", callId: string, children: {name: string | null, agent: string | null}[], at: number}
 *   | {op: "callEnd", callId: string}} RunChange
 * call / callEnd: a launch tool call in flight (tool_execution_start .. _end). A blocking launch (every launch inside
 * codemode, a sync agent) reports no "started" result until its children end, so the call's children count as
 * running runs `<callId>#<i>` while it runs. Only the live process sees these; they are never stored or replayed.
 * @typedef {{runs: SubagentRun[], ended: string[]}} RunsState  ended: ids whose result arrived (kept so a late launch event cannot reopen them)
 * @typedef {{kind: "tool_result", toolName: string, details: unknown, at: number}
 *   | {kind: "message", customType: string | undefined, details: unknown, at: number}} RunEvent
 */

/** @type {RunsState} */
export const EMPTY = { runs: [], ended: [] };

/** @param {unknown} v @returns {"background" | "interactive" | null} */
const modeOf = (v) => (v === "background" || v === "interactive" ? v : null);

/** A launch call's args: one child, or a batch's children. @param {string} callId @param {string} toolName @param {unknown} args @param {number} at @returns {RunChange[]} */
export function callChanges(callId, toolName, args, at) {
  if (!LAUNCH_TOOLS.has(toolName) || !isObj(args)) return [];
  const kids = Array.isArray(args.children) ? args.children.filter(isObj) : [args];
  return [{ op: "call", callId, children: kids.map((c) => ({ name: str(c.name), agent: str(c.agent) })), at }];
}

/** @param {string} callId @returns {RunChange[]} */
export const callEndChanges = (callId) => [{ op: "callEnd", callId }];

const callKey = (/** @type {string} */ callId) => `call:${callId}`;

/** @param {Record<string, any>} d */
const ref = (d) => ({ runId: /** @type {string} */ (d.id), name: str(d.name), agent: str(d.agent) });

/** Which run changes one event makes. Unknown or malformed events make none. @param {RunEvent} event @returns {RunChange[]} */
export function runChanges(event) {
  const d = event.details;
  if (!isObj(d)) return [];
  if (event.kind === "tool_result") {
    if (!LAUNCH_TOOLS.has(event.toolName) || d.status !== "started") return [];
    const runs = Array.isArray(d.children) ? d.children : [d];
    return runs.filter((c) => isObj(c) && str(c.id)).map((c) => ({ op: "open", ...ref(c), sessionFile: str(c.sessionFile), mode: modeOf(c.mode), at: event.at }));
  }
  if (event.customType === "subagent_result" && Array.isArray(d.results))
    return d.results.flatMap((end) => isObj(end) ? runChanges({ kind: "message", customType: end.customType ?? "subagent_result", details: end.details, at: event.at }) : []);
  if (!str(d.id)) return [];
  if (event.customType === "subagent_ping") return [{ op: "ping", ...ref(d) }];
  if (event.customType === "subagent_result") return [{ op: "end", ...ref(d) }];
  return [];
}

/**
 * Applies changes without mutating the state. A run ends for good: a launch event seen after its result (replay order,
 * duplicates) does not reopen it. A launch for the session file of a pinged run (a resume) retires that run.
 * @param {RunsState} state @param {RunChange[]} changes @returns {RunsState}
 */
export function applyRunChanges(state, changes) {
  let runs = state.runs;
  const ended = new Set(state.ended);
  for (const c of changes) {
    if (c.op === "call" || c.op === "callEnd") {
      if (ended.has(callKey(c.callId))) continue;
      const prefix = `${c.callId}#`;
      runs = runs.filter((r) => !r.runId.startsWith(prefix));
      if (c.op === "callEnd") ended.add(callKey(c.callId));
      else runs = [...runs, ...c.children.map((k, i) => /** @type {SubagentRun} */ ({ runId: `${prefix}${i}`, name: k.name, agent: k.agent,
        sessionFile: null, mode: null, startedAt: c.at, state: "running" }))];
      continue;
    }
    if (ended.has(c.runId)) continue;
    const cur = runs.find((r) => r.runId === c.runId);
    if (c.op === "end") {
      ended.add(c.runId);
      runs = runs.filter((r) => r.runId !== c.runId);
      continue;
    }
    if (c.op === "open") {
      /** @type {SubagentRun} */
      const next = cur
        ? { ...cur, name: cur.name ?? c.name, agent: cur.agent ?? c.agent, sessionFile: cur.sessionFile ?? c.sessionFile, mode: cur.mode ?? c.mode, startedAt: cur.startedAt ?? c.at }
        : { runId: c.runId, name: c.name, agent: c.agent, sessionFile: c.sessionFile, mode: c.mode, startedAt: c.at, state: "running" };
      runs = retireResumed(cur ? runs.map((r) => (r.runId === c.runId ? next : r)) : [...runs, next], ended);
      continue;
    }
    /** @type {SubagentRun} */
    const pinged = cur ? { ...cur, name: cur.name ?? c.name, agent: cur.agent ?? c.agent, state: "pinged" }
      : { runId: c.runId, name: c.name, agent: c.agent, sessionFile: null, mode: null, startedAt: null, state: "pinged" };
    runs = retireResumed(cur ? runs.map((r) => (r.runId === c.runId ? pinged : r)) : [...runs, pinged], ended);
  }
  return { runs, ended: [...ended] };
}

/**
 * A pinged run whose session file another run is running on was resumed: it is done for good, as an ended one (a late
 * or repeated event about it changes nothing). Applied after every change, so the delivery order does not matter.
 * @param {SubagentRun[]} runs @param {Set<string>} ended
 */
function retireResumed(runs, ended) {
  const live = new Set(runs.filter((r) => r.state === "running" && r.sessionFile).map((r) => `${r.sessionFile}\0${r.runId}`));
  const resumed = (/** @type {SubagentRun} */ p) => [...live].some((k) => k.startsWith(`${p.sessionFile}\0`) && k !== `${p.sessionFile}\0${p.runId}`);
  const retired = runs.filter((r) => r.state === "pinged" && r.sessionFile && resumed(r));
  for (const r of retired) ended.add(r.runId);
  return retired.length ? runs.filter((r) => !retired.includes(r)) : runs;
}

/**
 * @typedef {{type: string, timestamp?: string, customType?: string, data?: unknown, details?: unknown,
 *   message?: {role?: string, toolName?: string, details?: unknown}}} BranchEntry
 */

/** @param {BranchEntry} e */
const atOf = (e) => { const t = Date.parse(e.timestamp ?? ""); return Number.isFinite(t) ? t : 0; };

/** The changes one session branch entry holds: launch tool results, result and ping messages, and stored launch changes. @param {BranchEntry} e @returns {RunChange[]} */
export function entryChanges(e) {
  if (e.type === "custom" && (e.customType === ENTRY_TYPE || e.customType === LEDGER_ENTRY_TYPE)) {
    const changes = isObj(e.data) && Array.isArray(e.data.changes) ? e.data.changes : [];
    // Only launches are stored this way; child-ledger's entries have ISO `at` strings and no sessionFile.
    return changes.filter((c) => isObj(c) && c.op === "open" && str(c.id ?? c.runId)).map((c) => ({ op: "open", runId: str(c.runId ?? c.id) ?? "",
      name: str(c.name), agent: str(c.agent), sessionFile: str(c.sessionFile), mode: modeOf(c.mode),
      at: typeof c.at === "number" ? c.at : Date.parse(String(c.at)) || atOf(e) }));
  }
  if (e.type === "message" && e.message?.role === "toolResult" && e.message.toolName)
    return runChanges({ kind: "tool_result", toolName: e.message.toolName, details: e.message.details, at: atOf(e) });
  if (e.type === "custom_message") return runChanges({ kind: "message", customType: e.customType, details: e.details, at: atOf(e) });
  return [];
}

/** The runs state of a session branch, replayed in order. @param {BranchEntry[]} entries */
export const rebuildRuns = (entries) => applyRunChanges(EMPTY, entries.flatMap(entryChanges));

/** The runs still running. @param {RunsState} state */
export const runningRuns = (state) => state.runs.filter((r) => r.state === "running");
