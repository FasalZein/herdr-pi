import type { SessionStore } from "./session-store.ts";

/** What a feature module gets: Pi's event bus and this session's record. */
export interface FeatureContext {
	events: {
		emit(channel: string, data: unknown): void;
		on(channel: string, handler: (data: unknown) => void): () => void;
	};
	session: SessionStore;
}

/** One bridge feature (asks today; agents list, subagent tree later). start returns its stop. */
export interface Feature {
	name: string;
	start(ctx: FeatureContext): () => void;
}
