// Pure model shared by the Pi bridge and the pi-asks mod (copied into the mod at install).
// No I/O, never throws on bad input: parse functions return {ok:false, error}.

/** Version of answer files. A reader refuses other versions. */
export const STATE_VERSION = 1;
/** Version of the session records the bridge writes. A reader accepts 1 (no children) and 2. */
export const SESSION_VERSION = 2;
/** The bridge rewrites its session record at least this often while the session lives. */
export const HEARTBEAT_MS = 20_000;
/** A record whose pid is alive but whose heartbeat is older than this is stale. */
export const STALE_MS = 90_000;
/** Submit results kept on a session record, newest last. */
export const MAX_RESULTS = 20;
/**
 * A running run with no record of its own counts this long after its start, then no more (a child killed before it
 * wrote a record, or whose record was swept). A child Pi writes its first record about 0.6-0.7 s after it starts
 * (measured 2026-11-26: 707, 602, 625 ms from spawn, `pi --mode json -p` with the bridge); 30 s leaves room for a
 * loaded machine and pi-subagents' own spawn.
 */
export const CHILD_GRACE_MS = 30_000;
/** A card's "Sent, waiting for Pi…" gives way to an error after this long without a submit result. */
export const SEND_TIMEOUT_MS = 15_000;

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const isStr = (v) => typeof v === "string";
/** @param {unknown} v @returns {v is string | null | undefined} */
const optStr = (v) => v === undefined || v === null || isStr(v);
/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * @typedef {{value: string, label: string, description?: string, recommended?: boolean, freeform?: boolean}} AskOption
 * @typedef {{id: string, label: string, prompt: string, type: "single" | "multi", required: boolean, options: AskOption[]}} AskQuestion
 * @typedef {{flowId: string, title?: string, context?: string, questions: AskQuestion[], createdAt: number}} AskRecord
 * @typedef {{requestId: string, flowId: string, ok: boolean, error?: string, message?: string, at: number}} SubmitResult
 * @typedef {import("./subagent-runs.js").SubagentRun} SubagentRun
 * @typedef {{version: 2, sessionId: string, sessionFile: string | null, pid: number, cwd: string, name: string | null,
 *   parentSession: string | null, terminal: string | null, heartbeatAt: number, asks: AskRecord[], results: SubmitResult[],
 *   children: SubagentRun[]}} SessionRecord
 * @typedef {{values: string[], other: string}} QuestionDraft
 * @typedef {Record<string, QuestionDraft>} Draft
 * @typedef {{values?: string[], customText?: string}} RemoteAnswer
 * @typedef {{kind: "answer", mode: "submit", answers: Record<string, RemoteAnswer>} | {kind: "cancel"}} RemoteResponse
 * @typedef {{version: 1, sessionId: string, flowId: string, requestId: string, response: RemoteResponse}} AnswerFile
 */

/** @param {unknown} o @returns {AskOption | null} */
function parseOption(o) {
  if (!isObj(o) || !isStr(o.value) || !isStr(o.label)) return null;
  if (!optStr(o.description)) return null;
  /** @type {AskOption} */
  const out = { value: o.value, label: o.label };
  if (isStr(o.description)) out.description = o.description;
  if (o.recommended === true) out.recommended = true;
  if (o.freeform === true) out.freeform = true;
  return out;
}

/** @param {unknown} q @returns {AskQuestion | null} */
function parseQuestion(q) {
  if (!isObj(q) || !isStr(q.id) || !isStr(q.prompt) || !Array.isArray(q.options)) return null;
  if (q.type !== "single" && q.type !== "multi") return null;
  const options = q.options.map(parseOption);
  if (options.some((o) => o === null)) return null;
  return { id: q.id, label: isStr(q.label) ? q.label : q.id, prompt: q.prompt, type: q.type, required: q.required !== false,
    options: /** @type {AskOption[]} */ (options) };
}

/** @param {unknown} a @returns {AskRecord | null} */
export function parseAsk(a) {
  if (!isObj(a) || !isStr(a.flowId) || !isNum(a.createdAt) || !Array.isArray(a.questions)) return null;
  if (!optStr(a.title) || !optStr(a.context)) return null;
  const questions = a.questions.map(parseQuestion);
  if (questions.length === 0 || questions.some((q) => q === null)) return null;
  /** @type {AskRecord} */
  const out = { flowId: a.flowId, questions: /** @type {AskQuestion[]} */ (questions), createdAt: a.createdAt };
  if (isStr(a.title) && a.title) out.title = a.title;
  if (isStr(a.context) && a.context) out.context = a.context;
  return out;
}

/** @param {unknown} r @returns {SubmitResult | null} */
function parseResult(r) {
  if (!isObj(r) || !isStr(r.requestId) || !isStr(r.flowId) || typeof r.ok !== "boolean" || !isNum(r.at)) return null;
  if (!optStr(r.error) || !optStr(r.message)) return null;
  /** @type {SubmitResult} */
  const out = { requestId: r.requestId, flowId: r.flowId, ok: r.ok, at: r.at };
  if (isStr(r.error)) out.error = r.error;
  if (isStr(r.message)) out.message = r.message;
  return out;
}

/** @param {unknown} r @returns {SubagentRun | null} */
function parseRun(r) {
  if (!isObj(r) || !isStr(r.runId) || !r.runId || !optStr(r.name) || !optStr(r.agent) || !optStr(r.sessionFile)) return null;
  if (r.state !== "running" && r.state !== "pinged") return null;
  if (!(r.mode === undefined || r.mode === null || r.mode === "background" || r.mode === "interactive")) return null;
  if (!(r.startedAt === undefined || r.startedAt === null || isNum(r.startedAt))) return null;
  return { runId: r.runId, name: r.name ?? null, agent: r.agent ?? null, sessionFile: r.sessionFile ?? null, mode: r.mode ?? null,
    startedAt: r.startedAt ?? null, state: r.state };
}

/** Parses a session record file (version 1 reads as version 2 with no children). Never throws.
 * @param {unknown} text @returns {{ok: true, session: SessionRecord} | {ok: false, error: string}} */
export function parseSession(text) {
  /** @type {unknown} */
  let v;
  try { v = JSON.parse(String(text)); } catch { return { ok: false, error: "not JSON" }; }
  if (!isObj(v)) return { ok: false, error: "not an object" };
  if (v.version !== 1 && v.version !== SESSION_VERSION) return { ok: false, error: `version ${String(v.version)} is not 1 or ${SESSION_VERSION}` };
  if (!isStr(v.sessionId) || !v.sessionId) return { ok: false, error: "sessionId missing" };
  if (!Number.isInteger(v.pid) || /** @type {number} */ (v.pid) <= 0) return { ok: false, error: "pid missing" };
  if (!isStr(v.cwd) || !isNum(v.heartbeatAt)) return { ok: false, error: "cwd or heartbeatAt missing" };
  if (!optStr(v.name) || !optStr(v.parentSession) || !optStr(v.terminal) || !optStr(v.sessionFile)) return { ok: false, error: "bad label field" };
  if (!Array.isArray(v.asks) || !Array.isArray(v.results)) return { ok: false, error: "asks or results missing" };
  const asks = v.asks.map(parseAsk);
  const results = v.results.map(parseResult);
  if (asks.some((a) => a === null) || results.some((r) => r === null)) return { ok: false, error: "bad ask or result" };
  if (v.version === SESSION_VERSION && !Array.isArray(v.children)) return { ok: false, error: "children missing" };
  /** @type {(SubagentRun | null)[]} */
  const children = v.version === SESSION_VERSION ? v.children.map(parseRun) : [];
  if (children.some((c) => c === null)) return { ok: false, error: "bad child run" };
  /** @type {SessionRecord} */
  const session = { version: SESSION_VERSION, children: /** @type {SubagentRun[]} */ (children), sessionId: v.sessionId, sessionFile: v.sessionFile ?? null, pid: /** @type {number} */ (v.pid), cwd: v.cwd,
    name: v.name ?? null, parentSession: v.parentSession ?? null, terminal: v.terminal ?? null,
    heartbeatAt: v.heartbeatAt, asks: /** @type {AskRecord[]} */ (asks), results: /** @type {SubmitResult[]} */ (results) };
  return { ok: true, session };
}

/** @param {SessionRecord} s */
export const serializeSession = (s) => JSON.stringify(s);

/**
 * live: the bridge heartbeats; stale: the process is alive but its bridge stopped writing; dead: the pid is gone.
 * @param {SessionRecord} s @param {number} now @param {boolean} pidAlive
 * @returns {"live" | "stale" | "dead"}
 */
export function liveness(s, now, pidAlive) {
  if (!pidAlive) return "dead";
  return now - s.heartbeatAt > STALE_MS ? "stale" : "live";
}

/**
 * Pending asks across sessions that are not dead, newest first.
 * @param {SessionRecord[]} sessions @param {number} now @param {(pid: number) => boolean} pidAlive
 */
export function pendingAsks(sessions, now, pidAlive) {
  const out = [];
  for (const s of sessions) {
    const state = liveness(s, now, pidAlive(s.pid));
    if (state === "dead") continue;
    for (const ask of s.asks) out.push({ session: s, ask, state });
  }
  return out.sort((a, b) => b.ask.createdAt - a.ask.createdAt || (a.ask.flowId < b.ask.flowId ? -1 : 1));
}

/** Questions answered by text only (pi-ask's internal freeform option) show no option rows. @param {AskQuestion} q */
export const choices = (q) => q.options.filter((o) => !o.freeform);

/** @param {AskRecord} ask @returns {Draft} */
export function emptyDraft(ask) {
  return Object.fromEntries(ask.questions.map((q) => [q.id, { values: [], other: "" }]));
}

/**
 * Clicking an option: single-select picks it (and clears Other); multi-select toggles it.
 * @param {AskRecord} ask @param {Draft} draft @param {string} qid @param {string} value @returns {Draft}
 */
export function toggleOption(ask, draft, qid, value) {
  const q = ask.questions.find((x) => x.id === qid);
  if (!q || !choices(q).some((o) => o.value === value)) return draft;
  const cur = draft[qid] ?? { values: [], other: "" };
  const next = q.type === "multi"
    ? { values: cur.values.includes(value) ? cur.values.filter((v) => v !== value) : [...cur.values, value], other: cur.other }
    : { values: cur.values[0] === value ? [] : [value], other: "" };
  return { ...draft, [qid]: next };
}

/**
 * Typing into Other: on a single-select question non-empty text replaces the picked option.
 * @param {AskRecord} ask @param {Draft} draft @param {string} qid @param {string} text @returns {Draft}
 */
export function setOther(ask, draft, qid, text) {
  const q = ask.questions.find((x) => x.id === qid);
  if (!q) return draft;
  const cur = draft[qid] ?? { values: [], other: "" };
  const values = q.type === "single" && text.trim() ? [] : cur.values;
  return { ...draft, [qid]: { values, other: text } };
}

/** @param {QuestionDraft | undefined} d */
const answered = (d) => !!d && (d.values.length > 0 || d.other.trim() !== "");

/** @param {AskRecord} ask @param {Draft} draft */
export const missing = (ask, draft) => ask.questions.filter((q) => q.required && !answered(draft[q.id])).map((q) => q.id);

/**
 * The pi-ask:submit response for a draft, in the shape pi-ask's remote-events.md defines.
 * Refuses until every required question has an answer.
 * @param {AskRecord} ask @param {Draft} draft
 * @returns {{ok: true, response: RemoteResponse} | {ok: false, error: string}}
 */
export function encodeResponse(ask, draft) {
  const gaps = missing(ask, draft);
  if (gaps.length) return { ok: false, error: `unanswered: ${gaps.join(", ")}` };
  /** @type {Record<string, RemoteAnswer>} */
  const answers = {};
  for (const q of ask.questions) {
    const d = draft[q.id];
    if (!answered(d)) continue;
    const valid = new Set(choices(q).map((o) => o.value));
    const values = [...new Set(d.values)].filter((v) => valid.has(v));
    const text = d.other.trim() ? d.other : "";
    if (q.type === "single" && values.length && text) return { ok: false, error: `${q.id}: pick an option or write Other, not both` };
    if (q.type === "single" && values.length > 1) return { ok: false, error: `${q.id}: one option only` };
    /** @type {RemoteAnswer} */
    const a = {};
    if (values.length) a.values = values;
    if (text) a.customText = text;
    if (!a.values && !a.customText) { if (q.required) return { ok: false, error: `unanswered: ${q.id}` }; continue; }
    answers[q.id] = a;
  }
  return { ok: true, response: { kind: "answer", mode: "submit", answers } };
}

/** @param {string} sessionId @param {string} flowId @param {string} requestId @param {RemoteResponse} response */
export function answerFile(sessionId, flowId, requestId, response) {
  return JSON.stringify({ version: STATE_VERSION, sessionId, flowId, requestId, response });
}

/** Parses an answer file. Never throws. @param {unknown} text @returns {{ok: true, answer: AnswerFile} | {ok: false, error: string}} */
export function parseAnswerFile(text) {
  /** @type {unknown} */
  let v;
  try { v = JSON.parse(String(text)); } catch { return { ok: false, error: "not JSON" }; }
  if (!isObj(v) || v.version !== STATE_VERSION) return { ok: false, error: "not a version 1 answer" };
  if (!isStr(v.sessionId) || !isStr(v.flowId) || !isStr(v.requestId) || !v.requestId) return { ok: false, error: "ids missing" };
  const r = v.response;
  if (!isObj(r)) return { ok: false, error: "response missing" };
  if (r.kind === "cancel") return { ok: true, answer: { version: STATE_VERSION, sessionId: v.sessionId, flowId: v.flowId, requestId: v.requestId, response: { kind: "cancel" } } };
  if (r.kind !== "answer" || !isObj(r.answers)) return { ok: false, error: "response kind" };
  /** @type {Record<string, RemoteAnswer>} */
  const answers = {};
  for (const [qid, a] of Object.entries(r.answers)) {
    if (!isObj(a)) return { ok: false, error: `answer ${qid}` };
    if (a.values !== undefined && !(Array.isArray(a.values) && a.values.every(isStr))) return { ok: false, error: `values ${qid}` };
    if (a.customText !== undefined && !isStr(a.customText)) return { ok: false, error: `customText ${qid}` };
    /** @type {RemoteAnswer} */
    const out = {};
    if (a.values) out.values = /** @type {string[]} */ (a.values);
    if (isStr(a.customText)) out.customText = a.customText;
    answers[qid] = out;
  }
  return { ok: true, answer: { version: STATE_VERSION, sessionId: v.sessionId, flowId: v.flowId, requestId: v.requestId, response: { kind: "answer", mode: "submit", answers } } };
}

/**
 * File-name-safe form of an id: one path segment of [A-Za-z0-9_-%]. Every other UTF-16 unit ("." and "%" included)
 * becomes %XXXX (4 hex digits), so distinct ids give distinct names. Throws on "", "." and "..", which are no id.
 * @param {string} id
 */
export function safeName(id) {
  if (id === "" || id === "." || id === "..") throw new Error(`safeName: ${JSON.stringify(id)} is not an id`);
  return id.replace(/[^A-Za-z0-9_-]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * The request ids a card sent more than SEND_TIMEOUT_MS ago that have no submit result yet.
 * @param {Map<string, {requestId: string, at: number}>} sent flowId -> the send @param {number} now @returns {string[]} flow ids
 */
export const timedOutSends = (sent, now) => [...sent].filter(([, s]) => now - s.at > SEND_TIMEOUT_MS).map(([flowId]) => flowId);

/** Label for a card: the subagent name, else the session's folder name. @param {SessionRecord} s */
export function sessionLabel(s) {
  if (s.name) return s.name;
  const base = s.cwd.split("/").filter(Boolean).at(-1);
  return base ?? s.sessionId.slice(0, 8);
}

/**
 * The terminal whose agent row shows a session's asks: its own terminal, else the nearest ancestor's
 * (a headless subagent child's parentSession is its parent's session file). null when no ancestor has one.
 * @param {SessionRecord} session @param {SessionRecord[]} sessions @returns {string | null}
 */
export function askTerminal(session, sessions) {
  const byFile = new Map(sessions.filter((s) => s.sessionFile).map((s) => [s.sessionFile, s]));
  const seen = new Set();
  /** @type {SessionRecord | undefined} */
  let s = session;
  while (s && !s.terminal) {
    if (seen.has(s.sessionId)) return null;
    seen.add(s.sessionId);
    s = s.parentSession ? byFile.get(s.parentSession) : undefined;
  }
  return s?.terminal ?? null;
}

/**
 * Pending asks grouped by the terminal whose row shows them, each group newest first.
 * @param {ReturnType<typeof pendingAsks>} entries @param {SessionRecord[]} sessions
 */
export function asksByTerminal(entries, sessions) {
  /** @type {Map<string, ReturnType<typeof pendingAsks>>} */
  const out = new Map();
  for (const e of entries) {
    const term = askTerminal(e.session, sessions);
    if (!term) continue;
    out.set(term, [...(out.get(term) ?? []), e]);
  }
  return out;
}


/**
 * The newest-heartbeat not-dead record of each terminal (several on one terminal: a Pi restarted there; a live record's
 * heartbeat is newer than a stale one's). Equal heartbeats: the greater sessionId, so the pick does not depend on read order.
 * @param {SessionRecord[]} sessions @param {number} now @param {(pid: number) => boolean} pidAlive
 * @returns {Map<string, SessionRecord>}
 */
export function newestByTerminal(sessions, now, pidAlive) {
  /** @type {Map<string, SessionRecord>} */
  const best = new Map();
  for (const s of sessions) {
    if (!s.terminal || liveness(s, now, pidAlive(s.pid)) === "dead") continue;
    const cur = best.get(s.terminal);
    if (!cur || s.heartbeatAt > cur.heartbeatAt || (s.heartbeatAt === cur.heartbeatAt && s.sessionId > cur.sessionId)) best.set(s.terminal, s);
  }
  return best;
}

/**
 * The subagent name of each terminal's session (bridge record `name`, from PI_SUBAGENT_NAME), from newestByTerminal.
 * @param {SessionRecord[]} sessions @param {number} now @param {(pid: number) => boolean} pidAlive
 * @returns {Map<string, string>}
 */
export function terminalNames(sessions, now, pidAlive) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const [t, s] of newestByTerminal(sessions, now, pidAlive)) if (s.name) out.set(t, s.name);
  return out;
}

/**
 * Whether a parent's running run still runs, by the child's own records: a run whose child has a not-dead record counts;
 * one whose child records are all dead does not (killed, crashed); one with no record counts for CHILD_GRACE_MS after
 * its start. A child record is the one on the run's session file, or, for a launch call in flight (no session file
 * yet), the one whose parentSession is the parent's session file and whose name is the run's.
 * @param {SubagentRun} run @param {SessionRecord} parent @param {SessionRecord[]} sessions @param {number} now
 * @param {(pid: number) => boolean} pidAlive
 */
export function runCounts(run, parent, sessions, now, pidAlive) {
  if (run.state !== "running") return false;
  const own = sessions.filter((s) => s !== parent && (run.sessionFile
    ? s.sessionFile === run.sessionFile
    : run.name !== null && parent.sessionFile !== null && s.parentSession === parent.sessionFile && s.name === run.name));
  if (own.some((s) => liveness(s, now, pidAlive(s.pid)) !== "dead")) return true;
  if (own.length) return false;
  return run.startedAt !== null && now - run.startedAt <= CHILD_GRACE_MS;
}

/**
 * The running subagent count of each terminal's session (newestByTerminal), from that session's own list of runs (record
 * `children`; background children included, as they have no row of their own), each checked by runCounts. A version 1
 * record lists none.
 * @param {SessionRecord[]} sessions @param {number} now @param {(pid: number) => boolean} pidAlive
 * @returns {Map<string, number>}
 */
export function runningByTerminal(sessions, now, pidAlive) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const r of runningRuns(sessions, now, pidAlive)) out.set(r.terminal, (out.get(r.terminal) ?? 0) + 1);
  return out;
}

/**
 * One run runningByTerminal counts. key: parent sessionId + NUL + runId. inFlight: a launch call in flight
 * (`<toolCallId>#<i>`, no session file yet; lib/subagent-runs.js "call").
 * @typedef {{key: string, parent: string, runId: string, terminal: string, name: string | null, agent: string | null,
 *   inFlight: boolean}} RunningRun
 */

/**
 * The runs runningByTerminal counts, one by one.
 * @param {SessionRecord[]} sessions @param {number} now @param {(pid: number) => boolean} pidAlive
 * @returns {RunningRun[]}
 */
export function runningRuns(sessions, now, pidAlive) {
  /** @type {RunningRun[]} */
  const out = [];
  for (const [t, s] of newestByTerminal(sessions, now, pidAlive))
    for (const r of s.children) if (runCounts(r, s, sessions, now, pidAlive))
      out.push({ key: `${s.sessionId}\0${r.runId}`, parent: s.sessionId, runId: r.runId, terminal: t, name: r.name, agent: r.agent,
        inFlight: r.sessionFile === null && /#\d+$/.test(r.runId) });
  return out;
}

/** @typedef {{runs: RunningRun[], ended: string[]}} RunWatch  ended: every key reported so far (each is reported once) */

/**
 * Which runs ended between two loads of runningRuns: the ones running on the last load that run no more. The first load
 * (watch null: a mod start or reload) only seeds. A run is reported at most once. A launch call in flight that is gone
 * while a new started run of the same parent, name and agent appeared was handed over to it (an async launch: the
 * bridge swaps them in one write), one such run per call; it did not end.
 * @param {RunWatch | null} watch @param {RunningRun[]} loaded @returns {{watch: RunWatch, ended: string[]}}
 */
export function runEnds(watch, loaded) {
  // Two records can share a sessionId (one session resumed in two terminals): one run, one key.
  const next = [...new Map(loaded.map((r) => [r.key, r])).values()];
  if (!watch) return { watch: { runs: next, ended: [] }, ended: [] };
  const done = new Set(watch.ended);
  const now = new Set(next.map((r) => r.key));
  const before = new Set(watch.runs.map((r) => r.key));
  const group = (/** @type {RunningRun} */ r) => `${r.parent}\0${r.name}\0${r.agent}`;
  /** @type {Map<string, number>} */
  const fresh = new Map();
  for (const r of next) if (!r.inFlight && !before.has(r.key)) fresh.set(group(r), (fresh.get(group(r)) ?? 0) + 1);
  /** @type {string[]} */
  const ended = [];
  for (const r of watch.runs) {
    if (now.has(r.key) || done.has(r.key)) continue;
    const left = fresh.get(group(r)) ?? 0;
    if (r.inFlight && left > 0) { fresh.set(group(r), left - 1); continue; }
    ended.push(r.key);
  }
  return { watch: { runs: next, ended: [...watch.ended, ...ended] }, ended };
}
