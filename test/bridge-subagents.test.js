// The bridge publishes its running subagent runs on its session record (ARCHITECTURE.md "Subagent runs"), driven
// through the Pi hooks it registers: a blocking launch call in flight, an async batch's "started" result, a run end.
// Pi is faked at the ExtensionAPI surface the bridge uses (on, appendEntry); the session store is the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trackSubagents } from "../bridge/subagents.ts";
import { openSessionStore } from "../bridge/session-store.ts";
import { parseSession } from "../lib/ask-model.js";

test("the record lists a launch call's children while it runs, the started runs after, and drops ended runs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-"));
  const handlers = new Map();
  const entries = [];
  const pi = { on: (name, fn) => handlers.set(name, fn), appendEntry: (customType, data) => entries.push({ type: "custom", customType, data }) };
  const store = openSessionStore(dir, { sessionId: "p1", sessionFile: "/p1.jsonl", cwd: "/w", name: null, parentSession: null, terminal: "t1" });
  const rebuild = trackSubagents(pi, () => store);
  rebuild({ sessionManager: { getBranch: () => [] } });
  const runs = () => parseSession(readFileSync(join(dir, "sessions", "p1.json"), "utf8")).session.children.map((r) => [r.runId, r.name, r.state]);
  const fire = (name, event) => handlers.get(name)(event, {});

  fire("tool_execution_start", { toolCallId: "c1/1", toolName: "subagent", args: { children: [{ agent: "scout", name: "a" }, { agent: "scout", name: "b" }] } });
  assert.deepEqual(runs(), [["c1/1#0", "a", "running"], ["c1/1#1", "b", "running"]]);
  fire("tool_result", { toolCallId: "c1/1", toolName: "subagent", details: { status: "started", children: [{ id: "ra", name: "a" }, { id: "rb", name: "b" }] } });
  assert.deepEqual(runs(), [["ra", "a", "running"], ["rb", "b", "running"]]);
  fire("tool_execution_end", { toolCallId: "c1/1", toolName: "subagent" });
  fire("message_end", { message: { role: "custom", customType: "subagent_result", details: { id: "ra", status: "completed" } } });
  assert.deepEqual(runs(), [["rb", "b", "running"]]);
  // A restart replays the branch: the launch is there only as the bridge's own entry (it was made inside codemode).
  rebuild({ sessionManager: { getBranch: () => [...entries, { type: "custom_message", timestamp: new Date().toISOString(), customType: "subagent_result", details: { id: "ra" } }] } });
  assert.deepEqual(runs(), [["rb", "b", "running"]]);
  store.close();
});
