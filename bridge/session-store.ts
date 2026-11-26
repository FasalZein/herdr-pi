// Adapter: owns this Pi session's record file in the state dir. One JSON file per session, rewritten
// atomically (write temp, rename) on every change and on a heartbeat; removed on shutdown.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	HEARTBEAT_MS,
	parseSession,
	safeName,
	SESSION_VERSION,
	serializeSession,
	type SessionRecord,
} from "../lib/ask-model.js";

export function stateDir(): string {
	return process.env.HERDR_PI_STATE ?? join(homedir(), ".local", "state", "herdr-pi");
}

export interface SessionStore {
	readonly record: SessionRecord;
	/** Folder whose *.json files are answers addressed to this session. */
	readonly answersDir: string;
	update(change: (r: SessionRecord) => SessionRecord): void;
	close(): void;
}

export function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

const isGone = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

/** The file's text, or null when it is already gone (another process removed it between a listing and this read). */
export function readIfPresent(path: string, read: (path: string) => string = (p) => readFileSync(p, "utf8")): string | null {
	try {
		return read(path);
	} catch (error) {
		if (isGone(error)) return null;
		throw error;
	}
}

/** The names in a folder, or [] when the folder is gone. */
export function listIfPresent(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch (error) {
		if (isGone(error)) return [];
		throw error;
	}
}

/**
 * Removes session records (and their answer folders) whose process is gone. Several Pi processes sweep at once (a
 * subagent batch starting): a record another sweep removed first is skipped. `read` is the file read (tests race it).
 */
export function sweepDead(dir: string, read?: (path: string) => string): void {
	const sessions = join(dir, "sessions");
	for (const name of listIfPresent(sessions).filter((n) => n.endsWith(".json"))) {
		const text = readIfPresent(join(sessions, name), read);
		if (text === null) continue;
		const parsed = parseSession(text);
		if (parsed.ok && pidAlive(parsed.session.pid)) continue;
		rmSync(join(sessions, name), { force: true });
		if (parsed.ok && parsed.session.sessionId !== "" && parsed.session.sessionId !== "." && parsed.session.sessionId !== "..")
			rmSync(join(dir, "answers", safeName(parsed.session.sessionId)), { recursive: true, force: true });
	}
}

export function openSessionStore(
	dir: string,
	identity: Pick<SessionRecord, "sessionId" | "sessionFile" | "cwd" | "name" | "parentSession" | "terminal">,
): SessionStore {
	const file = join(dir, "sessions", `${safeName(identity.sessionId)}.json`);
	const answersDir = join(dir, "answers", safeName(identity.sessionId));
	const makeDirs = () => {
		mkdirSync(join(dir, "sessions"), { recursive: true });
		mkdirSync(answersDir, { recursive: true });
	};
	makeDirs();
	let record: SessionRecord = { version: SESSION_VERSION, pid: process.pid, heartbeatAt: Date.now(), asks: [], results: [], children: [], ...identity };
	let closed = false;
	const write = () => {
		if (closed) return;
		record = { ...record, heartbeatAt: Date.now() };
		const tmp = `${file}.${process.pid}.tmp`;
		const put = () => {
			writeFileSync(tmp, serializeSession(record));
			renameSync(tmp, file);
		};
		try {
			put();
		} catch (error) {
			if (!isGone(error)) throw error;
			// The state dir was removed under a live session: make it again, so Herdr sees this session.
			makeDirs();
			put();
		}
	};
	write();
	// A timer callback that throws takes Pi down: a heartbeat that cannot write logs and tries again next beat.
	const beat = setInterval(() => {
		try {
			write();
		} catch (error) {
			console.error(`herdr-pi: heartbeat could not write ${file}: ${error}`);
		}
	}, HEARTBEAT_MS);
	beat.unref();
	return {
		get record() {
			return record;
		},
		answersDir,
		update(change) {
			record = change(record);
			write();
		},
		close() {
			if (closed) return;
			closed = true;
			clearInterval(beat);
			rmSync(file, { force: true });
			rmSync(answersDir, { recursive: true, force: true });
		},
	};
}
