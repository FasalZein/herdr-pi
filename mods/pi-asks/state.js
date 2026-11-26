// Adapter: reads the herdr-pi state dir (session records), checks pids, writes answer files.
import { exec, home, readTextFile, watchFolder, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { answerFile, parseSession, pendingAsks, safeName } from "./lib/ask-model.js";
import { coalesce, onlyTempPaths } from "./lib/coalesce.js";

/** Loads of the session records at most this often per mod copy (every bridge heartbeat and write is a watch event). */
const LOAD_MIN_MS = 1000;

export const stateDir = () => `${home()}/.local/state/herdr-pi`;
export const sessionsDir = () => `${stateDir()}/sessions`;

/** Every readable session record; unreadable or malformed files are skipped (the bridge rewrites them). */
export async function readSessions() {
  let names;
  try { names = await fs.readdir(sessionsDir()); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    const text = await readTextFile(`${sessionsDir()}/${name}`).catch(() => null);
    const parsed = text == null ? null : parseSession(text);
    if (parsed?.ok) out.push(parsed.session);
  }
  return out;
}

/** The subset of pids that are running. */
export async function alivePids(pids) {
  if (pids.length === 0) return new Set();
  const r = await exec("ps", ["-o", "pid=", "-p", pids.join(",")]).catch(() => null);
  if (!r) return new Set(pids);
  return new Set(r.stdout.split("\n").map((l) => Number(l.trim())).filter((n) => n > 0));
}

/** Every pending ask of a non-dead session (newest first), the sessions read, the moment and their running pids. */
export async function loadPending() {
  const sessions = await readSessions();
  const alive = await alivePids(sessions.map((s) => s.pid));
  const now = Date.now();
  return { sessions, now, alive, entries: pendingAsks(sessions, now, (pid) => alive.has(pid)) };
}

/**
 * Calls load now, on changes under the sessions folder (temp files ignored), and every pollMs (the folder may not exist
 * yet); at most once per LOAD_MIN_MS, a burst of changes giving one load after it.
 */
export function watchSessions(cx, pollMs, load) {
  const sleep = (ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
  const reload = coalesce(load, LOAD_MIN_MS, () => Date.now(), sleep);
  cx.spawn(async (cx) => {
    await reload();
    cx.notify();
    for (;;) {
      let paths;
      try { paths = await watchFolder(sessionsDir()); } catch { return; }
      if (onlyTempPaths(paths)) continue;
      await reload();
      cx.notify();
    }
  });
  cx.timer.every(pollMs, (cx) => cx.spawn(async (cx) => { await reload(); cx.notify(); }));
}

/**
 * Hands a response to the session's bridge: writes <requestId>.json.tmp, then renames it to <requestId>.json (mv in
 * one folder is rename(2)), so the bridge never reads a half-written answer. Resolves with the request id.
 */
export async function sendAnswer(session, flowId, response) {
  const requestId = `herdr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${stateDir()}/answers/${safeName(session.sessionId)}/${requestId}.json`;
  await writeTextFile(`${path}.tmp`, answerFile(session.sessionId, flowId, requestId, response), null);
  const mv = await exec("mv", ["-f", `${path}.tmp`, path]);
  if (mv.code !== 0) throw new Error(`mv ${path}.tmp ${path}: ${mv.stderr.trim()}`);
  return requestId;
}
