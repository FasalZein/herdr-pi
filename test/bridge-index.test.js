// The bridge entry (bridge/index.ts) with Pi faked at the ExtensionAPI surface it uses. Review 2026-11-26: every
// extension instance (Pi makes one per /new, /resume, /fork, /reload) added a process exit listener, past Node's limit of 10.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import herdrPiBridge from "../bridge/index.ts";

test("twelve bridge instances, each started and shut down, add at most one exit listener", () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-pi-"));
  process.env.HERDR_PI_STATE = dir;
  const before = process.listenerCount("exit");
  try {
    for (let i = 0; i < 12; i++) {
      const handlers = new Map();
      const pi = { on: (name, fn) => handlers.set(name, fn), appendEntry: () => {}, events: createEventBus() };
      herdrPiBridge(pi);
      const sessionManager = { getSessionId: () => `s${i}`, getCwd: () => "/w", getSessionFile: () => null, getBranch: () => [] };
      handlers.get("session_start")({}, { sessionManager });
      handlers.get("session_shutdown")({}, {});
    }
    assert.ok(process.listenerCount("exit") - before <= 1, `exit listeners grew by ${process.listenerCount("exit") - before}`);
  } finally {
    delete process.env.HERDR_PI_STATE;
    rmSync(dir, { recursive: true, force: true });
  }
});
