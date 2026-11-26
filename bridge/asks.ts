// Feature: mirrors pending pi-ask flows into the session record and turns answer files into pi-ask:submit.
import { renameSync, rmSync, statSync, watch } from "node:fs";
import { join } from "node:path";
import { type AnswerFile, MAX_RESULTS, parseAnswerFile, parseAsk, type SubmitResult } from "../lib/ask-model.js";
import type { Feature } from "./feature.ts";
import { listIfPresent, readIfPresent } from "./session-store.ts";

const POLL_MS = 2000;
/** An unparseable answer file younger than this may still be being written (a mod older than its .tmp + rename): kept for the next scan. */
export const YOUNG_MS = 5000;

const isGone = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

/**
 * One pass over a session's answers folder: each complete answer file is taken (renamed away, so of two bridges on one
 * sessionId only one gets it), deleted, and handed to `deliver` once. An unparseable file younger than YOUNG_MS stays
 * for the next pass; an older one, or one addressed to another session, is deleted with a log line. A file another
 * process took or removed first is skipped. `read` is the file read (tests race it).
 */
export function scanAnswers(dir: string, sessionId: string, deliver: (answer: AnswerFile) => void, now: number, read?: (path: string) => string): void {
	for (const name of listIfPresent(dir).filter((n) => n.endsWith(".json"))) {
		const path = join(dir, name);
		let mtime: number;
		try {
			mtime = statSync(path).mtimeMs;
		} catch (error) {
			if (isGone(error)) continue;
			throw error;
		}
		const text = readIfPresent(path, read);
		if (text === null) continue;
		const parsed = parseAnswerFile(text);
		if (!parsed.ok && now - mtime < YOUNG_MS) continue;
		const taken = `${path}.${process.pid}.taken`;
		try {
			renameSync(path, taken);
		} catch (error) {
			if (isGone(error)) continue;
			throw error;
		}
		rmSync(taken, { force: true });
		if (!parsed.ok) console.error(`herdr-pi: ignored answer file ${path}: ${parsed.error}`);
		else if (parsed.answer.sessionId !== sessionId) console.error(`herdr-pi: ignored answer file ${path}: for session ${parsed.answer.sessionId}, not ${sessionId}`);
		else deliver(parsed.answer);
	}
}

export const asks: Feature = {
	name: "asks",
	start({ events, session }) {
		const sent = new Set<string>();
		const offStarted = events.on("pi-ask:started", (data) => {
			const ask = parseAsk(data);
			if (!ask) return;
			session.update((r) => ({ ...r, asks: [...r.asks.filter((a) => a.flowId !== ask.flowId), ask] }));
		});
		const offCompleted = events.on("pi-ask:completed", (data) => {
			const flowId = (data as { flowId?: unknown })?.flowId;
			session.update((r) => ({ ...r, asks: r.asks.filter((a) => a.flowId !== flowId) }));
		});
		const offResult = events.on("pi-ask:submit-result", (data) => {
			const e = data as Partial<SubmitResult> & { requestId?: string };
			if (!e?.requestId || !sent.has(e.requestId)) return;
			sent.delete(e.requestId);
			const result: SubmitResult = { requestId: e.requestId, flowId: String(e.flowId), ok: e.ok === true, at: Date.now() };
			if (typeof e.error === "string") result.error = e.error;
			if (typeof e.message === "string") result.message = e.message;
			session.update((r) => ({ ...r, results: [...r.results, result].slice(-MAX_RESULTS) }));
		});

		const deliver = ({ requestId, flowId, response }: AnswerFile) => {
			sent.add(requestId);
			events.emit("pi-ask:submit", { version: 1, requestId, flowId, response });
		};
		// Runs from a watcher and a timer: a failure logs instead of throwing out of the callback (that would end Pi).
		const scan = () => {
			try {
				scanAnswers(session.answersDir, session.record.sessionId, deliver, Date.now());
			} catch (error) {
				console.error(`herdr-pi: answer scan of ${session.answersDir} failed: ${error}`);
			}
		};
		const watcher = watch(session.answersDir, () => scan());
		// The folder removed under a live session: the poll keeps scanning once the heartbeat makes it again.
		watcher.on("error", (error) => console.error(`herdr-pi: watch of ${session.answersDir} stopped: ${error}`));
		const poll = setInterval(scan, POLL_MS);
		poll.unref();
		scan();
		return () => {
			watcher.close();
			clearInterval(poll);
			offStarted();
			offCompleted();
			offResult();
		};
	},
};
