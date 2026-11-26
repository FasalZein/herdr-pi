// herdr-pi bridge: one Pi extension, loaded in every Pi process (including subagent children), that
// publishes this session's state to the herdr-pi state dir and receives answers from Herdr mods.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { asks } from "./asks.ts";
import type { Feature } from "./feature.ts";
import { openSessionStore, type SessionStore, stateDir, sweepDead } from "./session-store.ts";
import { trackSubagents } from "./subagents.ts";

const FEATURES: Feature[] = [asks];

/**
 * The stops of this process's live bridge instances. Pi makes a new instance on /new, /resume, /fork and /reload (and
 * /reload may load this module again), so one exit listener per process runs them all: kept on globalThis.
 */
const LIVE = Symbol.for("herdr-pi.bridge.live");
function liveStops(): Set<() => void> {
	const g = globalThis as { [LIVE]?: Set<() => void> };
	if (!g[LIVE]) {
		const stops = new Set<() => void>();
		g[LIVE] = stops;
		process.once("exit", () => {
			for (const s of stops) s();
		});
	}
	return g[LIVE];
}

export default function herdrPiBridge(pi: ExtensionAPI) {
	let session: SessionStore | undefined;
	let stops: Array<() => void> = [];
	const rebuildSubagents = trackSubagents(pi, () => session);
	const live = liveStops();
	const stop = () => {
		live.delete(stop);
		for (const s of stops) s();
		stops = [];
		session?.close();
		session = undefined;
	};
	pi.on("session_start", (_event, ctx) => {
		stop();
		live.add(stop);
		const dir = stateDir();
		sweepDead(dir);
		session = openSessionStore(dir, {
			sessionId: ctx.sessionManager.getSessionId(),
			cwd: ctx.sessionManager.getCwd(),
			name: process.env.PI_SUBAGENT_NAME || null,
			parentSession: process.env.PI_SUBAGENT_PARENT_SESSION || null,
			sessionFile: ctx.sessionManager.getSessionFile() ?? null,
			// A headless child (print/json/rpc mode, no TTY) inherits its parent's HC_TERMINAL_ID: it has no terminal of its own.
			terminal: (process.stdout.isTTY && process.env.HC_TERMINAL_ID) || null,
		});
		const ctxForFeatures = { events: pi.events, session };
		stops = FEATURES.map((f) => f.start(ctxForFeatures));
		rebuildSubagents(ctx);
	});
	pi.on("session_shutdown", () => stop());
}
