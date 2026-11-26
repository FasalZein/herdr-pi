// Properties of the bridge's state-dir file handling under races between Pi processes (review 2026-11-26, P1):
// several Pi processes start together (a subagent batch) and sweep dead records at once; two bridges on one sessionId
// (a session resumed twice) scan one answers folder. Real files in a temp dir; the file read is the injected race point.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { scanAnswers } from "../bridge/asks.ts";
import { sweepDead } from "../bridge/session-store.ts";
import { answerFile, serializeSession } from "../lib/ask-model.js";

// macOS pids stay below 100000: this one is never a running process.
const DEAD_PID = 999_999;
const realRead = (p) => readFileSync(p, "utf8");
const record = (sessionId, pid) => serializeSession({ version: 2, sessionId, sessionFile: null, pid, cwd: "/w", name: null, parentSession: null,
  terminal: null, heartbeatAt: Date.now(), asks: [], results: [], children: [] });

test("sweeps never throw when records vanish between the listing and the read, also with a second sweep racing; dead and corrupt records go, live ones stay", () => hegel.test((tc) => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-sweep-"));
  try {
    const recs = tc.draw(gs.arrays(gs.composite((t) => ({ kind: t.draw(gs.sampledFrom(["live", "dead", "corrupt"])), vanish: t.draw(gs.booleans()) })), { maxSize: 6 }));
    mkdirSync(join(dir, "sessions"), { recursive: true });
    recs.forEach((r, i) => {
      writeFileSync(join(dir, "sessions", `s${i}.json`), r.kind === "corrupt" ? "{\"version\": 2, \"sessi" : record(`s${i}`, r.kind === "live" ? process.pid : DEAD_PID));
      mkdirSync(join(dir, "answers", `s${i}`), { recursive: true });
    });
    const raceAt = tc.draw(gs.integers({ minValue: -1, maxValue: recs.length - 1 }));
    let raced = false;
    const read = (path) => {
      const i = Number(/s(\d+)\.json$/.exec(path)?.[1]);
      // Another Pi's sweep runs whole while this one is between its listing and this read.
      if (i === raceAt && !raced) { raced = true; sweepDead(dir); }
      // Another Pi removed this record first.
      if (recs[i]?.vanish && recs[i].kind !== "live") rmSync(path, { force: true });
      return realRead(path);
    };
    sweepDead(dir, read);
    const left = readdirSync(join(dir, "sessions")).sort();
    assert.deepEqual(left, recs.flatMap((r, i) => (r.kind === "live" ? [`s${i}.json`] : [])).sort());
    recs.forEach((r, i) => { if (r.kind === "dead" && !r.vanish) assert.equal(existsSync(join(dir, "answers", `s${i}`)), false); });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}));

test("two scans over one answers folder hand each complete answer to exactly one of them, keep young unparseable files, drop old ones and foreign ones", () => hegel.test((tc) => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-scan-"));
  try {
    const kinds = tc.draw(gs.arrays(gs.sampledFrom(["valid", "young-partial", "old-partial", "other-session"]), { maxSize: 6 }));
    const now = Date.now();
    kinds.forEach((k, i) => {
      const path = join(dir, `r${i}.json`);
      const full = answerFile(k === "other-session" ? "other" : "s1", "tool:x", `r${i}`, { kind: "cancel" });
      writeFileSync(path, k.endsWith("partial") ? full.slice(0, 20) : full);
      if (k === "old-partial") utimesSync(path, new Date(now - 60_000), new Date(now - 60_000));
    });
    const got = [];
    const raceAt = tc.draw(gs.integers({ minValue: -1, maxValue: kinds.length - 1 }));
    const when = tc.draw(gs.sampledFrom(["before", "after"]));
    let raced = false;
    const read = (path) => {
      const race = Number(/r(\d+)\.json$/.exec(path)?.[1]) === raceAt && !raced;
      if (race) raced = true;
      // The other bridge scans the folder whole before this read, or after it (both read the file, then both try to take it).
      if (race && when === "before") scanAnswers(dir, "s1", (a) => got.push(["B", a.requestId]), now);
      const text = realRead(path);
      if (race && when === "after") scanAnswers(dir, "s1", (a) => got.push(["B", a.requestId]), now);
      return text;
    };
    scanAnswers(dir, "s1", (a) => got.push(["A", a.requestId]), now, read);
    scanAnswers(dir, "s1", (a) => got.push(["A", a.requestId]), now);
    assert.deepEqual(got.map(([, id]) => id).sort(), kinds.flatMap((k, i) => (k === "valid" ? [`r${i}`] : [])).sort());
    assert.deepEqual(readdirSync(dir).sort(), kinds.flatMap((k, i) => (k === "young-partial" ? [`r${i}.json`] : [])).sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}));
