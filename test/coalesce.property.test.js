// Properties of lib/coalesce.js, the session-record watch's load gate in the mods (review 2026-11-26: every bridge
// heartbeat and write made every mod copy read all records and run ps, with no debounce). Virtual clock; the test drives
// triggers, time and the end of each load.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { coalesce, onlyTempPaths } from "../lib/coalesce.js";

const MIN = 1000;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test("loads start at least 1 s apart, and every trigger is followed by a load that starts at or after it", () => hegel.testAsync(async (tc) => {
  let t = 0;
  const sleeps = [];
  const runs = [];
  const starts = [];
  const triggers = [];
  const trigger = coalesce(() => new Promise((resolve) => { starts.push(t); runs.push(resolve); }), MIN, () => t,
    (ms) => new Promise((resolve) => sleeps.push({ due: t + ms, resolve })));
  const wake = () => { for (const s of sleeps.filter((x) => x.due <= t)) { sleeps.splice(sleeps.indexOf(s), 1); s.resolve(); } };
  const ops = tc.draw(gs.arrays(gs.sampledFrom(["trigger", "tick", "finish"]), { maxSize: 25 }));
  for (const op of ops) {
    if (op === "trigger") { triggers.push(t); void trigger(); }
    if (op === "tick") { t += tc.draw(gs.integers({ minValue: 0, maxValue: 1500 })); wake(); }
    if (op === "finish" && runs.length) runs.shift()();
    await flush();
  }
  // Drain: let time pass and loads end until nothing waits.
  for (let i = 0; i < 100 && (sleeps.length || runs.length); i++) {
    if (runs.length) runs.shift()();
    else { t = Math.max(t, ...sleeps.map((s) => s.due)); wake(); }
    await flush();
  }
  assert.equal(sleeps.length + runs.length, 0);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= MIN, `starts ${starts}`);
  for (const at of triggers) assert.ok(starts.some((s) => s >= at), `trigger at ${at}, starts ${starts}`);
  assert.ok(starts.length <= triggers.length);
}));

test("a watch batch of only *.tmp paths is ignored; any other path in it is not", () => hegel.test((tc) => {
  const paths = tc.draw(gs.arrays(gs.sampledFrom(["/s/a.json", "/s/a.json.123.tmp", "/s/b.json.tmp", "/s", "/s/x.tmpl"]), { maxSize: 4 }));
  assert.equal(onlyTempPaths(paths), paths.length > 0 && paths.every((p) => p.endsWith(".tmp")));
}));
