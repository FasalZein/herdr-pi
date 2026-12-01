// Properties of the subagent-done sound's model in lib/ask-model.js: runEnds (which runs ended since the last load) over
// runningRuns (the runs the tree's count chip counts, one by one; test/ask-model.property.test.js pins them through
// runningByTerminal). Contract: spaces-plus plays the sound for a run it saw running that no longer runs; never on its first load, never for a run it never saw running, at most once per run.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { runEnds, runningRuns } from "../lib/ask-model.js";

const groupKey = (r) => `${r.parent}\0${r.name}\0${r.agent}`;

// A load's running runs: (parent, runId) pairs from a small pool, so keys recur across loads. "c1#0" is a launch
// call in flight (the bridge's <toolCallId>#<i>), the others are started runs.
const snapshot = gs.composite((tc) => {
  const picks = tc.draw(gs.arrays(gs.composite((t) => ({ parent: t.draw(gs.sampledFrom(["p1", "p2"])),
    runId: t.draw(gs.sampledFrom(["c1#0", "c1#1", "r1", "r2", "r3"])) })), { maxSize: 6 }));
  // Keys may repeat within a load: two records can share a sessionId (one session resumed in two terminals).
  return picks.map((p) => ({
    key: `${p.parent}\0${p.runId}`, parent: p.parent, runId: p.runId, terminal: p.parent === "p1" ? "t1" : "t2",
    name: tc.draw(gs.sampledFrom([null, "a", "b"])), agent: tc.draw(gs.sampledFrom([null, "scout"])), inFlight: p.runId.includes("#"),
  }));
});

/** Folds runEnds over the loads, from the mod's start; returns each load's ended keys with the load before it. */
function replay(loads) {
  let watch = null;
  return loads.map((next) => {
    const prev = watch;
    const out = runEnds(watch, next);
    watch = out.watch;
    return { prev, next, ended: out.ended };
  });
}

test("the first load after a (re)start only seeds: nothing ends on it", () => hegel.test((tc) => {
  assert.deepEqual(runEnds(null, tc.draw(snapshot)).ended, []);
}));

test("only a run seen running on the previous load and not running now ends", () => hegel.test((tc) => {
  for (const { prev, next, ended } of replay(tc.draw(gs.arrays(snapshot, { minSize: 1, maxSize: 6 })))) {
    const before = new Set(prev?.runs.map((r) => r.key) ?? []);
    const now = new Set(next.map((r) => r.key));
    for (const k of ended) assert.ok(before.has(k) && !now.has(k), `ended ${k} was not running before or still runs`);
  }
}));

test("a run ends at most once, however often it reappears and goes", () => hegel.test((tc) => {
  const all = replay(tc.draw(gs.arrays(snapshot, { minSize: 1, maxSize: 8 }))).flatMap((s) => s.ended);
  assert.equal(new Set(all).size, all.length);
}));

test("a started run that was running and is gone ends (unless it ended before)", () => hegel.test((tc) => {
  const done = new Set();
  for (const { prev, next, ended } of replay(tc.draw(gs.arrays(snapshot, { minSize: 1, maxSize: 6 })))) {
    const now = new Set(next.map((r) => r.key));
    for (const r of prev?.runs ?? []) if (!r.inFlight && !now.has(r.key) && !done.has(r.key)) assert.ok(ended.includes(r.key), `${r.key} vanished silently`);
    for (const k of ended) done.add(k);
  }
}));

// An async launch: the bridge swaps the call's in-flight run <callId>#<i> for the started run in one record write. That
// is the same subagent going on, not an end. Each new started run of the same parent, name and agent takes over one.
test("gone launch calls in flight end, less the ones a new started run of the same parent, name and agent took over", () => hegel.test((tc) => {
  const done = new Set();
  for (const { prev, next, ended } of replay(tc.draw(gs.arrays(snapshot, { minSize: 1, maxSize: 6 })))) {
    const before = new Set(prev?.runs.map((r) => r.key) ?? []);
    const now = new Set(next.map((r) => r.key));
    const uniq = (rs) => [...new Map(rs.map((r) => [r.key, r])).values()];
    const gone = uniq(prev?.runs ?? []).filter((r) => r.inFlight && !now.has(r.key) && !done.has(r.key));
    const fresh = uniq(next).filter((r) => !r.inFlight && !before.has(r.key));
    for (const g of new Set(gone.map(groupKey))) {
      const n = gone.filter((r) => groupKey(r) === g).length;
      const taken = Math.min(n, fresh.filter((r) => groupKey(r) === g).length);
      assert.equal(gone.filter((r) => groupKey(r) === g && ended.includes(r.key)).length, n - taken, `group ${JSON.stringify(g)}`);
    }
    for (const k of ended) done.add(k);
  }
}));

const base = { version: 2, cwd: "/w", asks: [], results: [], name: null, parentSession: null, heartbeatAt: 0 };

test("example: an async launch's call hands over to its started run silently; the run's end and a dead parent each end their runs", () => {
  const rec = (children, pid = 1) => ({ ...base, sessionId: "p", sessionFile: "/p", pid, terminal: "t1", heartbeatAt: 1000, children });
  const call = { runId: "call_1#0", name: "scout-a", agent: "scout", sessionFile: null, mode: null, startedAt: 900, state: "running" };
  const started = { ...call, runId: "run-7", sessionFile: "/c7", mode: "background" };
  const other = { ...call, runId: "run-8", name: "scout-b", sessionFile: "/c8" };
  const kid = (sessionFile, pid) => ({ ...base, sessionId: sessionFile, sessionFile, pid, parentSession: "/p", terminal: null, heartbeatAt: 1000 });
  const load = (sessions, dead = []) => runningRuns(sessions, 1000, (pid) => !dead.includes(pid));
  const steps = replay([
    load([rec([call, other]), kid("/c8", 8)]),
    load([rec([started, other]), kid("/c7", 7), kid("/c8", 8)]),
    load([rec([other]), kid("/c8", 8)]),
    load([rec([other]), kid("/c8", 8)], [1]),
  ]);
  assert.deepEqual(steps.map((s) => s.ended), [[], [], ["p\0run-7"], ["p\0run-8"]]);
});
