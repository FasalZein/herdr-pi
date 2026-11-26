// Properties of lib/ask-model.js. The answer encoding is checked differentially against pi-ask's own
// validator (applyRemoteAskResponse in pi-ask/src/remote-ask.ts), the code that receives pi-ask:submit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import {
  CHILD_GRACE_MS, SEND_TIMEOUT_MS, STALE_MS, answerFile, askTerminal, choices, emptyDraft, safeName, timedOutSends, runningByTerminal, terminalNames, encodeResponse, liveness, missing, parseAnswerFile, parseSession,
  pendingAsks, serializeSession, setOther, toggleOption,
} from "../lib/ask-model.js";

// pi-ask is a devDependency pinned to its public v1.2.0 tag (package.json); test/support/pi-ask-ts.js lets Node run its .ts.
import { applyRemoteAskResponse } from "@fasalzein/pi-ask/src/remote-ask.ts";

const ident = gs.sampledFrom(["a", "b", "c", "tool", "x y", "é"]);
const option = gs.composite((tc) => ({ value: tc.draw(ident), label: tc.draw(gs.text({ maxSize: 5 })),
  ...(tc.draw(gs.booleans()) ? { recommended: true } : {}) }));
const question = gs.composite((tc) => {
  const opts = tc.draw(gs.arrays(option, { maxSize: 4 }));
  const seen = new Set();
  return { id: "", label: "", prompt: tc.draw(gs.text({ maxSize: 8 })), type: tc.draw(gs.sampledFrom(["single", "multi"])),
    required: tc.draw(gs.booleans()), options: opts.filter((o) => !seen.has(o.value) && seen.add(o.value)) };
});
const ask = gs.composite((tc) => {
  const qs = tc.draw(gs.arrays(question, { minSize: 1, maxSize: 3 })).map((q, i) => ({ ...q, id: `q${i}`, label: `Q${i}` }));
  return { flowId: `tool:${tc.draw(gs.text({ maxSize: 6 }))}`, questions: qs, createdAt: tc.draw(gs.integers({ minValue: 0, maxValue: 2e12 })) };
});
/** Random clicks and typing on a card. */
function drawDraft(tc, a) {
  let d = emptyDraft(a);
  const steps = tc.draw(gs.integers({ minValue: 0, maxValue: 8 }));
  for (let i = 0; i < steps; i++) {
    const q = tc.draw(gs.sampledFrom(a.questions));
    if (q.options.length && tc.draw(gs.booleans())) d = toggleOption(a, d, q.id, tc.draw(gs.sampledFrom(q.options)).value);
    else d = setOther(a, d, q.id, tc.draw(gs.sampledFrom(["", "  ", "my own", "x"])));
  }
  return d;
}

test("an encoded answer is accepted by pi-ask and carries exactly the picked values and Other text", () => hegel.test((tc) => {
  const a = tc.draw(ask);
  const d = drawDraft(tc, a);
  const enc = encodeResponse(a, d);
  if (!enc.ok) return;
  const out = applyRemoteAskResponse({ questions: a.questions }, enc.response);
  assert.equal(out.ok, true, out.message);
  for (const q of a.questions) {
    const got = out.state.answers[q.id];
    const want = d[q.id];
    if (!got) { assert.ok(!q.required); continue; }
    assert.deepEqual(got.selected.map((s) => s.value), want.values);
    assert.equal(got.customText, want.other.trim() ? want.other : undefined);
  }
}));

test("a draft encodes exactly when every required question has an option or Other text", () => hegel.test((tc) => {
  const a = tc.draw(ask);
  const d = drawDraft(tc, a);
  assert.equal(encodeResponse(a, d).ok, missing(a, d).length === 0);
}));

test("a single-select draft never holds both an option and Other text, nor two options", () => hegel.test((tc) => {
  const a = tc.draw(ask);
  const d = drawDraft(tc, a);
  for (const q of a.questions.filter((x) => x.type === "single")) {
    assert.ok(d[q.id].values.length <= 1);
    assert.ok(!(d[q.id].values.length && d[q.id].other.trim()));
  }
}));

test("an answer file round-trips through parseAnswerFile", () => hegel.test((tc) => {
  const a = tc.draw(ask);
  const enc = encodeResponse(a, drawDraft(tc, a));
  if (!enc.ok) return;
  const sid = tc.draw(gs.text({ maxSize: 6 }));
  const rid = `r${tc.draw(gs.text({ maxSize: 6 }))}`;
  const back = parseAnswerFile(answerFile(sid, a.flowId, rid, enc.response));
  assert.equal(back.ok, true);
  assert.deepEqual(back.answer, { version: 1, sessionId: sid, flowId: a.flowId, requestId: rid, response: enc.response });
}));

const anyJson = gs.recursive(
  gs.oneOf(gs.none(), gs.booleans(), gs.integers(), gs.floats({ allowNan: true, allowInfinity: true }), gs.text({ maxSize: 6 })),
  (inner) => gs.oneOf(gs.arrays(inner, { maxSize: 4 }), gs.maps(gs.sampledFrom(["version", "sessionId", "pid", "cwd", "heartbeatAt", "asks", "results", "flowId", "questions", "createdAt", "options", "type", "id", "prompt", "response", "kind", "answers", "values", "requestId"]), inner, { maxSize: 6 }).map((m) => Object.fromEntries(m))),
  { maxLeaves: 30 },
);

test("parsing never throws on malformed session or answer files", () => hegel.test((tc) => {
  const text = tc.draw(gs.oneOf(gs.text({ maxSize: 40 }), anyJson.map((v) => JSON.stringify(v) ?? "")));
  for (const r of [parseSession(text), parseAnswerFile(text)]) assert.equal(typeof r.ok, "boolean");
}));

const run = gs.composite((tc) => ({
  runId: `r${tc.draw(gs.integers({ minValue: 0, maxValue: 5 }))}`, name: tc.draw(gs.oneOf(gs.none(), gs.sampledFrom(["a", "b"]))),
  agent: tc.draw(gs.oneOf(gs.none(), gs.just("scout"))), sessionFile: tc.draw(gs.oneOf(gs.none(), gs.sampledFrom(["/f1", "/f2", "/f3", "/c9"]))),
  mode: tc.draw(gs.sampledFrom([null, "background", "interactive"])), startedAt: tc.draw(gs.oneOf(gs.none(), gs.integers({ minValue: 0, maxValue: 1e6 }))),
  state: tc.draw(gs.sampledFrom(["running", "pinged"])),
}));
const session = gs.composite((tc) => ({
  version: 2, children: tc.draw(gs.arrays(run, { maxSize: 3 })), sessionId: `s${tc.draw(gs.integers({ minValue: 0, maxValue: 99 }))}`,
  sessionFile: tc.draw(gs.oneOf(gs.none(), gs.sampledFrom(["/f1", "/f2", "/f3"]))), pid: tc.draw(gs.integers({ minValue: 1, maxValue: 9 })),
  cwd: "/w/" + tc.draw(gs.text({ maxSize: 4 })), name: tc.draw(gs.oneOf(gs.none(), gs.text({ maxSize: 4 }))),
  parentSession: tc.draw(gs.oneOf(gs.none(), gs.sampledFrom(["/f1", "/f2", "/f3", "/gone"]))), terminal: tc.draw(gs.oneOf(gs.none(), gs.sampledFrom(["t1", "t2"]))),
  heartbeatAt: tc.draw(gs.integers({ minValue: 0, maxValue: 1e6 })), asks: tc.draw(gs.arrays(ask, { maxSize: 3 })),
  results: tc.draw(gs.arrays(gs.composite((t) => ({ requestId: "r", flowId: "f", ok: t.draw(gs.booleans()), at: 1 })), { maxSize: 2 })),
}));

test("a session record round-trips through serializeSession and parseSession", () => hegel.test((tc) => {
  const s = tc.draw(session);
  const back = parseSession(serializeSession(s));
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(back.session, s);
}));

test("a version 1 record (before children) still reads, as version 2 with no children", () => hegel.test((tc) => {
  const { version: _v, children: _c, ...v1 } = tc.draw(session);
  const back = parseSession(JSON.stringify({ ...v1, version: 1 }));
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(back.session, { ...v1, version: 2, children: [] });
}));

test("liveness: dead iff the pid is gone, stale iff alive and the heartbeat is older than STALE_MS", () => hegel.test((tc) => {
  const s = tc.draw(session);
  const now = tc.draw(gs.integers({ minValue: 0, maxValue: 2e6 }));
  const alive = tc.draw(gs.booleans());
  const want = !alive ? "dead" : now - s.heartbeatAt > STALE_MS ? "stale" : "live";
  assert.equal(liveness(s, now, alive), want);
}));

test("pending asks list every ask of non-dead sessions once, newest first", () => hegel.test((tc) => {
  const ss = tc.draw(gs.arrays(session, { maxSize: 4 }));
  const dead = new Set(tc.draw(gs.arrays(gs.integers({ minValue: 1, maxValue: 9 }), { maxSize: 4 })));
  const out = pendingAsks(ss, 1e6, (pid) => !dead.has(pid));
  const want = ss.filter((s) => !dead.has(s.pid)).reduce((n, s) => n + s.asks.length, 0);
  assert.equal(out.length, want);
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1].ask.createdAt >= out[i].ask.createdAt);
  assert.ok(out.every((e) => e.state !== "dead"));
}));

test("example: a recommended single-select pick and a multi-select Other reach pi-ask unchanged", () => {
  const a = { flowId: "tool:1", createdAt: 1, questions: [
    { id: "color", label: "Color", prompt: "Pick", type: "single", required: true, options: [{ value: "red", label: "Red", recommended: true }, { value: "blue", label: "Blue" }] },
    { id: "extras", label: "Extras", prompt: "Any", type: "multi", required: false, options: [{ value: "x", label: "X" }] },
  ] };
  let d = toggleOption(a, emptyDraft(a), "color", "red");
  d = setOther(a, toggleOption(a, d, "extras", "x"), "extras", "and y");
  const enc = encodeResponse(a, d);
  assert.deepEqual(enc, { ok: true, response: { kind: "answer", mode: "submit", answers: { color: { values: ["red"] }, extras: { values: ["x"], customText: "and y" } } } });
  assert.equal(applyRemoteAskResponse({ questions: a.questions }, enc.response).ok, true);
});

test("an ask shows on its own terminal's row, else on the nearest ancestor session's terminal, else nowhere", () => hegel.test((tc) => {
  const ss = tc.draw(gs.arrays(session, { minSize: 1, maxSize: 5 }));
  const s = tc.draw(gs.sampledFrom(ss));
  const got = askTerminal(s, ss);
  if (s.terminal) { assert.equal(got, s.terminal); return; }
  // Walk the chain independently. The bridge writes one record per session file; with duplicates the last listed wins.
  const owner = (file) => ss.findLast((x) => x.sessionFile === file);
  let cur = s; const seen = new Set(); let want = null;
  while (cur && !seen.has(cur)) { seen.add(cur); if (cur.terminal) { want = cur.terminal; break; } cur = cur.parentSession ? owner(cur.parentSession) : undefined; }
  assert.equal(got, want);
}));

test("boundary: a heartbeat exactly STALE_MS old is live, one ms older is stale", () => {
  const s = { heartbeatAt: 1000 };
  assert.equal(liveness(s, 1000 + STALE_MS, true), "live");
  assert.equal(liveness(s, 1001 + STALE_MS, true), "stale");
  assert.equal(liveness(s, 1000, false), "dead");
});

// Headless sub-agent rows (DESIGN.md "Round 5b"): records as the bridge writes them, one file per sessionId.
const sessionsWithIds = gs.arrays(session, { minSize: 1, maxSize: 6 }).map((ss) => ss.map((s, i) => ({ ...s, sessionId: `s${i}` })));
const drawWorld = (tc) => {
  const ss = tc.draw(sessionsWithIds);
  const dead = new Set(tc.draw(gs.arrays(gs.integers({ minValue: 1, maxValue: 9 }), { maxSize: 4 })));
  const now = tc.draw(gs.integers({ minValue: 0, maxValue: 2e6 }));
  return { ss, now, alive: (/** @type {number} */ pid) => !dead.has(pid) };
};

// Equal heartbeats pick the greater sessionId (review 2026-11-26: the pick depended on readdir order).
const newest = (ss, t, now, alive) => ss.filter((s) => s.terminal === t && liveness(s, now, alive(s.pid)) !== "dead")
  .reduce((b, s) => (!b || s.heartbeatAt > b.heartbeatAt || (s.heartbeatAt === b.heartbeatAt && s.sessionId > b.sessionId) ? s : b), null);

test("terminal names: a terminal's name comes from its not-dead record with the newest heartbeat (ties: greater sessionId)", () => hegel.test((tc) => {
  const { ss, now, alive } = drawWorld(tc);
  const got = terminalNames(ss, now, alive);
  for (const t of ["t1", "t2"]) assert.equal(got.get(t), newest(ss, t, now, alive)?.name || undefined);
  assert.ok([...got.keys()].every((t) => t === "t1" || t === "t2"));
}));

test("names and counts do not depend on the order the records were read in", () => hegel.test((tc) => {
  const { ss, now, alive } = drawWorld(tc);
  const shuffled = tc.draw(gs.permutations(ss));
  assert.deepEqual([...terminalNames(shuffled, now, alive)].sort(), [...terminalNames(ss, now, alive)].sort());
  assert.deepEqual([...runningByTerminal(shuffled, now, alive)].sort(), [...runningByTerminal(ss, now, alive)].sort());
}));

// The count chip (owner bug 2026-11-26: it showed 1 of 3 running subagents, as it counted child records and only
// children whose Pi loads the bridge write one): a terminal's count is its own session's list of running runs, less the
// runs whose child is gone (review 2026-11-26: a killed child counted forever): all its records dead, or no record
// CHILD_GRACE_MS after its start.
test("running counts: the running runs of a terminal's newest not-dead record whose child has a not-dead record, or none yet within the grace", () => hegel.test((tc) => {
  const { ss, now, alive } = drawWorld(tc);
  const got = runningByTerminal(ss, now, alive);
  for (const t of ["t1", "t2"]) {
    const top = newest(ss, t, now, alive);
    const counts = (r) => {
      if (r.state !== "running") return false;
      const own = ss.filter((x) => x !== top && (r.sessionFile ? x.sessionFile === r.sessionFile
        : r.name !== null && top.sessionFile !== null && x.parentSession === top.sessionFile && x.name === r.name));
      if (own.length) return own.some((x) => alive(x.pid));
      return r.startedAt !== null && now - r.startedAt <= CHILD_GRACE_MS;
    };
    const n = top ? top.children.filter(counts).length : 0;
    assert.equal(got.get(t), n || undefined);
  }
  assert.ok([...got.keys()].every((t) => t === "t1" || t === "t2"));
}));

test("a run whose child's records are all dead never counts, however recent its start", () => hegel.test((tc) => {
  const runs = tc.draw(gs.arrays(run, { minSize: 1, maxSize: 4 })).map((r, i) => ({ ...r, runId: `r${i}`, sessionFile: `/c${i}`, state: "running" }));
  const now = tc.draw(gs.integers({ minValue: 0, maxValue: 2e6 }));
  const parent = { ...tc.draw(session), pid: 1, terminal: "t1", heartbeatAt: now, children: runs };
  const kids = runs.map((r, i) => ({ ...tc.draw(session), sessionId: `k${i}`, sessionFile: r.sessionFile, pid: 9, terminal: null }));
  assert.equal(runningByTerminal([parent, ...kids], now, (pid) => pid !== 9).get("t1"), undefined);
}));

test("boundary: a run with no record counts CHILD_GRACE_MS after its start, and not 1 ms later", () => {
  const base = { version: 2, cwd: "/w", asks: [], results: [], name: null, parentSession: null, sessionFile: "/p", pid: 1, terminal: "t1", sessionId: "p" };
  const r = { runId: "r", name: "a", agent: null, sessionFile: "/c", mode: "background", startedAt: 1000, state: "running" };
  const at = (now) => runningByTerminal([{ ...base, heartbeatAt: now, children: [r] }], now, () => true).get("t1");
  assert.equal(at(1000 + CHILD_GRACE_MS), 1);
  assert.equal(at(1001 + CHILD_GRACE_MS), undefined);
});

// Review 2026-11-26: "\u0101" and "\u0010"+"1" had one name, and ".." passed (close() would rm -rf the state dir).
const idText = gs.oneOf(gs.text({ maxSize: 6 }),
  gs.arrays(gs.sampledFrom([".", "%", "1", "a", "/", "_", "-", "\u0010", "\u0101", "é", "\ud83d"]), { maxSize: 6 }).map((cs) => cs.join("")));
test("safeName is injective and gives one path segment of [A-Za-z0-9_%-], never '.' or '..'", () => hegel.test((tc) => {
  const a = tc.draw(idText);
  const b = tc.draw(idText);
  if (a === "" || a === "." || a === ".." || b === "" || b === "." || b === "..") return;
  assert.match(safeName(a), /^[A-Za-z0-9_%-]+$/);
  assert.equal(safeName(a) === safeName(b), a === b);
}));

test("safeName refuses '', '.' and '..'", () => {
  for (const id of ["", ".", ".."]) assert.throws(() => safeName(id), /not an id/);
});

test("a send without a submit result times out exactly when older than SEND_TIMEOUT_MS", () => hegel.test((tc) => {
  const sends = tc.draw(gs.arrays(gs.integers({ minValue: 0, maxValue: 1e5 }), { maxSize: 5 }));
  const now = tc.draw(gs.integers({ minValue: 0, maxValue: 2e5 }));
  const sent = new Map(sends.map((at, i) => [`f${i}`, { requestId: `r${i}`, at }]));
  assert.deepEqual(timedOutSends(sent, now), sends.flatMap((at, i) => (now - at > SEND_TIMEOUT_MS ? [`f${i}`] : [])));
}));

test("askTerminal ends on a parent cycle (self-parents included) with no terminal, giving null", () => hegel.test((tc) => {
  const n = tc.draw(gs.integers({ minValue: 1, maxValue: 5 }));
  const ss = Array.from({ length: n }, (_, i) => ({ ...tc.draw(session), sessionId: `c${i}`, sessionFile: `/c${i}`, parentSession: `/c${(i + 1) % n}`, terminal: null }));
  assert.equal(askTerminal(tc.draw(gs.sampledFrom(ss)), ss), null);
}));

test("a cancel answer file round-trips through parseAnswerFile", () => hegel.test((tc) => {
  const sid = tc.draw(gs.text({ maxSize: 6 }));
  const back = parseAnswerFile(answerFile(sid, "tool:x", "r1", { kind: "cancel" }));
  assert.deepEqual(back, { ok: true, answer: { version: 1, sessionId: sid, flowId: "tool:x", requestId: "r1", response: { kind: "cancel" } } });
}));

// Input classes the review listed: option values with "%" or "", a freeform-only question (no choices).
const oddOption = gs.composite((tc) => ({ value: tc.draw(gs.sampledFrom(["%", "", "a%2f", "b"])), label: "L",
  ...(tc.draw(gs.booleans()) ? { freeform: true } : {}) }));
const oddAsk = gs.composite((tc) => {
  const qs = tc.draw(gs.arrays(gs.composite((t) => {
    const seen = new Set();
    const opts = t.draw(gs.arrays(oddOption, { maxSize: 3 })).filter((o) => !seen.has(o.value) && seen.add(o.value));
    return { id: "", label: "", prompt: "p", type: t.draw(gs.sampledFrom(["single", "multi"])), required: t.draw(gs.booleans()), options: opts };
  }), { minSize: 1, maxSize: 3 })).map((q, i) => ({ ...q, id: `q${i}`, label: `Q${i}` }));
  return { flowId: "tool:odd", questions: qs, createdAt: 0 };
});
test("odd option values and freeform-only questions: an encoded answer is accepted by pi-ask", () => hegel.test((tc) => {
  const a = tc.draw(oddAsk);
  let d = emptyDraft(a);
  for (const q of a.questions) {
    const opts = choices(q);
    if (opts.length && tc.draw(gs.booleans())) d = toggleOption(a, d, q.id, tc.draw(gs.sampledFrom(opts)).value);
    else d = setOther(a, d, q.id, tc.draw(gs.sampledFrom(["", "mine"])));
  }
  const enc = encodeResponse(a, d);
  if (!enc.ok) return;
  const out = applyRemoteAskResponse({ questions: a.questions }, enc.response);
  assert.equal(out.ok, true, out.message);
}));

test("example: three background scouts, one with a record of its own and one pinged, count 2 on the parent's terminal; a dead parent counts none", () => {
  const base = { version: 2, cwd: "/w/app", heartbeatAt: 1000, asks: [], results: [], children: [], name: null, parentSession: null, terminal: null };
  const run = (runId, state = "running") => ({ runId, name: runId, agent: "scout", sessionFile: `/c-${runId}.jsonl`, mode: "background", startedAt: 1, state });
  const sessions = [
    { ...base, sessionId: "p", sessionFile: "/p.jsonl", pid: 1, terminal: "t1", children: [run("a"), run("b"), run("c", "pinged")] },
    { ...base, sessionId: "kb", sessionFile: "/c-b.jsonl", pid: 2, name: "b", parentSession: "/p.jsonl" },
    { ...base, sessionId: "g", sessionFile: "/g.jsonl", pid: 4, terminal: "t2", children: [run("x")] },
  ];
  assert.deepEqual([...runningByTerminal(sessions, 1000, (pid) => pid !== 4)], [["t1", 2]]);
});
