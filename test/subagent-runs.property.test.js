// Properties of lib/subagent-runs.js: the runs a parent session launched, from pi-subagents' launch tool results and
// result/ping messages, in any delivery order, with batches, grouped results, duplicates and resumes.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { applyRunChanges, callChanges, callEndChanges, EMPTY, ENTRY_TYPE, LEDGER_ENTRY_TYPE, rebuildRuns, runChanges, runningRuns } from "../lib/subagent-runs.js";
import { trackSubagents } from "../bridge/subagents.ts";

// A world of runs r0..r5. A resume is a new run id on an earlier run's session file (pi-subagents reserves a new id).
const world = gs.composite((tc) => {
  const n = tc.draw(gs.integers({ minValue: 1, maxValue: 6 }));
  return Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `n${i}`, agent: "scout",
    sessionFile: i > 0 && tc.draw(gs.booleans()) ? `/s${tc.draw(gs.integers({ minValue: 0, maxValue: i - 1 }))}` : `/s${i}`,
    resume: false })).map((r, i) => ({ ...r, resume: r.sessionFile !== `/s${i}` }));
});
const child = (r) => ({ id: r.id, name: r.name, agent: r.agent, sessionFile: r.sessionFile, mode: "background", status: "started" });
/** One delivered event: a launch (single or batch), a result (single or the fork's grouped message) or a ping. */
const eventFor = (tc, runs) => {
  const kind = tc.draw(gs.sampledFrom(["launch", "batch", "result", "grouped", "ping", "call", "callEnd"]));
  const some = () => tc.draw(gs.arrays(gs.sampledFrom(runs), { minSize: 1, maxSize: 3 }));
  // A launch tool call in flight (tool_execution_start / _end), e.g. a blocking batch inside codemode.
  if (kind === "call") return { kind: "call", callId: tc.draw(gs.sampledFrom(["k0", "k1", "k2"])), toolName: "subagent",
    args: { children: some().map((r) => ({ agent: r.agent, name: r.name, task: "t" })) } };
  if (kind === "callEnd") return { kind: "callEnd", callId: tc.draw(gs.sampledFrom(["k0", "k1", "k2"])) };
  if (kind === "launch") {
    const r = tc.draw(gs.sampledFrom(runs));
    return { kind: "tool_result", toolName: r.resume ? "subagent_resume" : "subagent", details: child(r) };
  }
  if (kind === "batch") return { kind: "tool_result", toolName: "subagent", details: { status: "started", children: some().map(child) } };
  if (kind === "result") {
    const r = tc.draw(gs.sampledFrom(runs));
    return { kind: "message", customType: "subagent_result", details: { id: r.id, name: r.name, status: "completed" } };
  }
  if (kind === "grouped") return { kind: "message", customType: "subagent_result", details: { results: some().map((r) => ({ customType: "subagent_result", details: { id: r.id, status: "completed" } })) } };
  const r = tc.draw(gs.sampledFrom(runs));
  return { kind: "message", customType: "subagent_ping", details: { id: r.id, name: r.name } };
};
const drawEvents = (tc, runs) => tc.draw(gs.arrays(gs.just(0), { maxSize: 12 })).map((_, i) => ({ ...eventFor(tc, runs), at: 1000 + i }));
const changesOf = (e) => (e.kind === "call" ? callChanges(e.callId, e.toolName, e.args, e.at) : e.kind === "callEnd" ? callEndChanges(e.callId) : runChanges(e));
const replay = (events) => applyRunChanges(EMPTY, events.flatMap(changesOf));
/** Ids each kind of event names, from the events themselves. */
const named = (events, pick) => new Set(events.flatMap(pick));
const launchedIds = (es) => named(es, (e) => (e.kind === "tool_result" ? (e.details.children ?? [e.details]).map((c) => c.id) : []));
const endedIds = (es) => named(es, (e) => (e.customType === "subagent_result" ? (e.details.results?.map((x) => x.details.id) ?? [e.details.id]) : []));
const pingedIds = (es) => named(es, (e) => (e.customType === "subagent_ping" ? [e.details.id] : []));

test("running = launched and neither ended nor pinged, plus the children of launch calls in flight, whatever the delivery order (a result before its launch ends the run)", () => hegel.test((tc) => {
  const events = drawEvents(tc, tc.draw(world));
  const ended = endedIds(events), pinged = pingedIds(events);
  const callEnded = new Set(events.filter((e) => e.kind === "callEnd").map((e) => e.callId));
  // An open call's children: its last start's, until its end (a start after the end changes nothing).
  const calls = new Map(events.filter((e) => e.kind === "call" && !callEnded.has(e.callId)).map((e) => [e.callId, e.args.children.length]));
  const want = [...launchedIds(events)].filter((id) => !ended.has(id) && !pinged.has(id))
    .concat([...calls].flatMap(([k, n]) => Array.from({ length: n }, (_, i) => `${k}#${i}`))).sort();
  assert.deepEqual(runningRuns(replay(events)).map((r) => r.runId).sort(), want);
}));

test("a duplicated event changes nothing: every event delivered twice gives the same runs as once", () => hegel.test((tc) => {
  const events = drawEvents(tc, tc.draw(world));
  assert.deepEqual(replay(events.flatMap((e) => [e, e])).runs, replay(events).runs);
}));

test("a run's startedAt is its first launch's time, and no run is listed twice", () => hegel.test((tc) => {
  const events = drawEvents(tc, tc.draw(world));
  const runs = replay(events).runs;
  assert.equal(new Set(runs.map((r) => r.runId)).size, runs.length);
  for (const r of runs.filter((x) => !x.runId.includes("#"))) {
    const first = events.find((e) => e.kind === "tool_result" && (e.details.children ?? [e.details]).some((c) => c.id === r.runId));
    assert.equal(r.startedAt, first ? first.at : null);
  }
}));

test("a resume (a new run on a pinged run's session file) retires the pinged run", () => hegel.test((tc) => {
  const runs = tc.draw(world);
  const events = drawEvents(tc, runs);
  const r = runs[tc.draw(gs.integers({ minValue: 0, maxValue: runs.length - 1 }))];
  const resumed = { ...r, id: "r-resumed" };
  const out = replay([...events, { kind: "message", customType: "subagent_ping", details: { id: r.id }, at: 1 },
    { kind: "tool_result", toolName: "subagent_resume", details: child(resumed), at: 2 }]);
  assert.ok(!out.runs.some((x) => x.state === "pinged" && x.sessionFile === r.sessionFile), JSON.stringify(out.runs));
  assert.ok(runningRuns(out).some((x) => x.runId === "r-resumed"));
}));

test("rebuilding from the session branch gives the runs the live events gave (codemode launches kept as bridge entries)", () => hegel.test((tc) => {
  // Calls in flight are not stored: a rebuild happens at session start, when no call of this process runs.
  const events = drawEvents(tc, tc.draw(world)).filter((e) => e.kind !== "call" && e.kind !== "callEnd");
  const iso = (at) => new Date(at).toISOString();
  const entries = events.map((e) => {
    if (e.kind === "message") return { type: "custom_message", timestamp: iso(e.at), customType: e.customType, details: e.details };
    // A launch inside codemode: the branch holds only the outer tool result, plus the bridge's own entry.
    if (tc.draw(gs.booleans())) return { type: "custom", timestamp: iso(e.at), customType: ENTRY_TYPE, data: { changes: runChanges(e) } };
    return { type: "message", timestamp: iso(e.at), message: { role: "toolResult", toolName: e.toolName, details: e.details } };
  });
  assert.deepEqual(rebuildRuns(entries), replay(events));
}));

// Review 2026-11-26 property list, items 4-7 and 9.
test("a ping that arrives before its launch still lets a later resume on the run's session file retire it", () => hegel.test((tc) => {
  const runs = tc.draw(world);
  const r = runs[tc.draw(gs.integers({ minValue: 0, maxValue: runs.length - 1 }))];
  const out = replay([{ kind: "message", customType: "subagent_ping", details: { id: r.id }, at: 1 },
    { kind: "tool_result", toolName: "subagent", details: child(r), at: 2 },
    { kind: "tool_result", toolName: "subagent_resume", details: child({ ...r, id: "r-resumed" }), at: 3 }]);
  assert.deepEqual(out.runs.map((x) => [x.runId, x.state]), [["r-resumed", "running"]]);
}));

test("a rebuild from child-ledger entries (ISO times, id) and from a launch stored twice (tool result and bridge entry) gives the live runs", () => hegel.test((tc) => {
  // child-ledger entries carry no session file, so the resumes they hold cannot retire a pinged run: worlds without resumes.
  const noResumes = tc.draw(world).map((r, i) => ({ ...r, sessionFile: `/s${i}`, resume: false }));
  const events = drawEvents(tc, noResumes).filter((e) => e.kind !== "call" && e.kind !== "callEnd");
  const iso = (at) => new Date(at).toISOString();
  const entries = events.flatMap((e) => {
    if (e.kind === "message") return [{ type: "custom_message", timestamp: iso(e.at), customType: e.customType, details: e.details }];
    const how = tc.draw(gs.sampledFrom(["ledger", "twice"]));
    if (how === "twice") return [{ type: "message", timestamp: iso(e.at), message: { role: "toolResult", toolName: e.toolName, details: e.details } },
      { type: "custom", timestamp: iso(e.at), customType: ENTRY_TYPE, data: { changes: runChanges(e) } }];
    // child-ledger's own entry: { op: "open", id, name, agent, at: ISO } and no session file.
    return [{ type: "custom", timestamp: iso(e.at), customType: LEDGER_ENTRY_TYPE,
      data: { changes: runChanges(e).map((c) => ({ op: "open", id: c.runId, name: c.name, agent: c.agent, at: iso(c.at) })) } }];
  });
  const strip = (st) => st.runs.map((r) => [r.runId, r.state, r.startedAt]);
  assert.deepEqual(strip(rebuildRuns(entries)), strip(replay(events)));
}));

test("a launch result whose status is not 'started' opens nothing; a batch's non-object or id-less children are skipped", () => hegel.test((tc) => {
  const status = tc.draw(gs.sampledFrom(["completed", "error", "", undefined, "Started"]));
  assert.deepEqual(runChanges({ kind: "tool_result", toolName: "subagent", details: { id: "r1", status }, at: 1 }), []);
  const junk = tc.draw(gs.arrays(gs.sampledFrom([null, 3, "r9", [], {}, { id: "" }, { id: 5 }]), { maxSize: 4 }));
  const good = tc.draw(gs.arrays(gs.sampledFrom(["a", "b", "c"]), { maxSize: 3 })).map((id) => ({ id }));
  const kids = tc.draw(gs.permutations([...junk, ...good]));
  const out = runChanges({ kind: "tool_result", toolName: "subagent", details: { status: "started", children: kids }, at: 1 });
  assert.deepEqual(out.map((c) => c.runId), kids.filter((k) => good.includes(k)).map((k) => k.id));
}));

test("ended only grows, and an ended run id never shows again whatever comes later", () => hegel.test((tc) => {
  const events = drawEvents(tc, tc.draw(world));
  let st = EMPTY;
  const everEnded = new Set();
  for (const e of events) {
    const next = applyRunChanges(st, changesOf(e));
    for (const id of st.ended) assert.ok(next.ended.includes(id));
    for (const id of next.ended) everEnded.add(id);
    assert.ok(!next.runs.some((r) => everEnded.has(r.runId)));
    st = next;
  }
}));

test("bridge glue: a launch call's end before or after its 'started' result (parallel tool mode) gives the same runs", () => hegel.test((tc) => {
  const n = tc.draw(gs.integers({ minValue: 1, maxValue: 3 }));
  const kids = Array.from({ length: n }, (_, i) => ({ agent: "scout", name: `n${i}` }));
  const started = { status: "started", children: kids.map((k, i) => ({ id: `r${i}`, ...k })) };
  const runsAfter = (endFirst) => {
    const handlers = new Map();
    let record = { children: [] };
    const store = { update: (f) => { record = f(record); } };
    const pi = { on: (name, fn) => handlers.set(name, fn), appendEntry: () => {} };
    trackSubagents(pi, () => store)({ sessionManager: { getBranch: () => [] } });
    handlers.get("tool_execution_start")({ toolCallId: "c1", toolName: "subagent", args: { children: kids } });
    const end = () => handlers.get("tool_execution_end")({ toolCallId: "c1", toolName: "subagent" });
    if (endFirst) end();
    handlers.get("tool_result")({ toolCallId: "c1", toolName: "subagent", details: started });
    if (!endFirst) end();
    return record.children.map((r) => [r.runId, r.state]);
  };
  assert.deepEqual(runsAfter(true), runsAfter(false));
  assert.deepEqual(runsAfter(true), kids.map((_, i) => [`r${i}`, "running"]));
}));

test("example: a batch of three launches runs three; the grouped result of two leaves one; its result leaves none", () => {
  const ids = ["a", "b", "c"];
  let s = applyRunChanges(EMPTY, runChanges({ kind: "tool_result", toolName: "subagent", at: 1,
    details: { status: "started", children: ids.map((id) => ({ id, name: `scout-${id}`, status: "started" })) } }));
  assert.deepEqual(runningRuns(s).map((r) => r.name), ["scout-a", "scout-b", "scout-c"]);
  s = applyRunChanges(s, runChanges({ kind: "message", customType: "subagent_result", at: 2,
    details: { results: ["a", "c"].map((id) => ({ customType: "subagent_result", details: { id, status: "completed" } })) } }));
  assert.deepEqual(runningRuns(s).map((r) => r.runId), ["b"]);
  s = applyRunChanges(s, runChanges({ kind: "message", customType: "subagent_result", at: 3, details: { id: "b", status: "failed" } }));
  assert.deepEqual(s.runs, []);
});
