// The subagent runs this session launched, published as the session record's `children` (ARCHITECTURE.md
// "Subagent runs"). Pi handlers are registered once per process; each session_start rebuilds the runs from the
// session branch, as a child-ledger Pi extension does.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	applyRunChanges,
	callChanges,
	callEndChanges,
	type BranchEntry,
	EMPTY,
	ENTRY_TYPE,
	rebuildRuns,
	type RunChange,
	runChanges,
	type RunsState,
} from "../lib/subagent-runs.js";
import type { SessionStore } from "./session-store.ts";

/** Registers the handlers; `session()` is the current session's store (none between sessions). Returns the rebuild for session_start. */
export function trackSubagents(pi: ExtensionAPI, session: () => SessionStore | undefined): (ctx: ExtensionContext) => void {
	let state: RunsState = EMPTY;
	const publish = () => session()?.update((r) => ({ ...r, children: state.runs }));
	const apply = (changes: RunChange[]) => {
		if (changes.length === 0) return;
		state = applyRunChanges(state, changes);
		publish();
	};
	const rebuild = (ctx: ExtensionContext) => {
		state = rebuildRuns(ctx.sessionManager.getBranch() as BranchEntry[]);
		publish();
	};
	pi.on("session_tree", (_event, ctx) => rebuild(ctx));
	pi.on("tool_execution_start", (event) => apply(callChanges(event.toolCallId, event.toolName, event.args, Date.now())));
	pi.on("tool_execution_end", (event) => apply(callEndChanges(event.toolCallId)));
	pi.on("tool_result", (event) => {
		const changes = runChanges({ kind: "tool_result", toolName: event.toolName, details: event.details, at: Date.now() });
		// A launch inside another tool (codemode) is not in the branch: keep it as an entry the model never sees.
		if (changes.length) pi.appendEntry(ENTRY_TYPE, { changes });
		// The call's provisional runs give way to the runs it started (or, for a blocking launch, its finished result).
		apply(changes.length ? [...changes, ...callEndChanges(event.toolCallId)] : []);
	});
	pi.on("message_end", (event) => {
		const m = event.message as { role: string; customType?: string; details?: unknown };
		if (m.role !== "custom") return;
		apply(runChanges({ kind: "message", customType: m.customType, details: m.details, at: Date.now() }));
	});
	return rebuild;
}
