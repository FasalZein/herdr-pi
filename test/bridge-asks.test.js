// The ask/answer handshake through the bridge, with pi-ask's real remote runtime and Pi's real event bus:
// a started flow appears in the session file, an answer file reaches pi-ask as pi-ask:submit, the
// submit-result lands on the record, and completion removes the ask.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { asks } from "../bridge/asks.ts";
import { openSessionStore } from "../bridge/session-store.ts";
import { answerFile, emptyDraft, encodeResponse, parseSession, toggleOption } from "../lib/ask-model.js";

// pi-ask is a devDependency pinned to its public v1.2.0 tag (package.json); test/support/pi-ask-ts.js lets Node run its .ts.
import { createRemoteAskRuntime, applyRemoteAskResponse } from "@fasalzein/pi-ask/src/remote-ask.ts";

const until = async (cond, what) => {
  for (let i = 0; i < 100; i++) { if (cond()) return; await new Promise((r) => setTimeout(r, 30)); }
  assert.fail(`timed out waiting for ${what}`);
};

test("an answer file written for a pending ask is submitted to pi-ask, acknowledged, and the ask clears", async () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-"));
  const events = createEventBus();
  const store = openSessionStore(dir, { sessionId: "s/1", sessionFile: "/s1.jsonl", cwd: "/w/app", name: "worker", parentSession: "/p.jsonl", terminal: "t9" });
  const stop = asks.start({ events, session: store });
  const runtime = createRemoteAskRuntime(events);
  const questions = [{ id: "color", label: "Color", prompt: "Pick", type: "single", required: true,
    options: [{ value: "red", label: "Red", recommended: true }, { value: "blue", label: "Blue" }] }];
  let received;
  const flow = runtime.startFlow({ source: "tool", toolCallId: "call1", title: "Paint", questions, onSubmit: (response) => {
    const out = applyRemoteAskResponse({ questions }, response);
    if (out.ok) { received = response; queueMicrotask(() => flow.complete({ cancelled: false })); }
    return out.ok ? { ok: true } : { ok: false, error: out.error, message: out.message };
  } });
  const file = join(dir, "sessions", "s%002f1.json");
  const read = () => parseSession(readFileSync(file, "utf8"));
  await until(() => read().ok && read().session.asks.length === 1, "the ask in the session file");
  const ask = read().session.asks[0];
  assert.equal(ask.flowId, "tool:call1");
  assert.equal(ask.questions[0].options[0].recommended, true);
  assert.deepEqual([read().session.name, read().session.terminal, read().session.parentSession], ["worker", "t9", "/p.jsonl"]);

  // A bad answer first: pi-ask refuses it and the refusal is recorded.
  writeFileSync(join(store.answersDir, "bad.json"), answerFile("s/1", ask.flowId, "req-bad", { kind: "answer", mode: "submit", answers: { color: { values: ["green"] } } }));
  await until(() => read().session.results.some((r) => r.requestId === "req-bad"), "the refusal");
  const bad = read().session.results.find((r) => r.requestId === "req-bad");
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "invalid_answer");
  assert.equal(read().session.asks.length, 1);

  const enc = encodeResponse(ask, toggleOption(ask, emptyDraft(ask), "color", "blue"));
  writeFileSync(join(store.answersDir, "good.json"), answerFile("s/1", ask.flowId, "req-good", enc.response));
  await until(() => read().session.asks.length === 0, "the ask to clear");
  assert.deepEqual(received, enc.response);
  assert.equal(read().session.results.find((r) => r.requestId === "req-good")?.ok, true);
  assert.equal(existsSync(join(store.answersDir, "good.json")), false);
  stop();
  runtime.disposeAll();
  store.close();
  assert.equal(existsSync(file), false);
});

// Review 2026-11-26 (P1): once the state dir was removed, every heartbeat threw out of its timer (that ends Pi).
test("a write with the state dir gone makes the dirs again and rewrites the record instead of throwing", () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-"));
  const store = openSessionStore(dir, { sessionId: "s2", sessionFile: null, cwd: "/w", name: null, parentSession: null, terminal: null });
  rmSync(dir, { recursive: true, force: true });
  store.update((r) => ({ ...r, name: "after" }));
  assert.equal(parseSession(readFileSync(join(dir, "sessions", "s2.json"), "utf8")).session.name, "after");
  assert.equal(existsSync(store.answersDir), true);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
