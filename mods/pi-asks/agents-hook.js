// The pi-ask "?" on every agent row (and sub-agent row) that has a pending pi-ask question: in the
// spaces-plus tree (arcs layout) and in agents-plus (Herdr's agents list + agents-plus.patch, main-copy).
// Clicking it opens the pi-asks card as a popup at the pointer.
// The spaces-plus tree also reads the bridge's session records through it: sub-agent names (DESIGN.md "Round 5b") and
// each agent row's running subagent count (the parent's own list of runs, ARCHITECTURE.md "Subagent runs"), and the
// ends of those runs (runEnds), for its subagent-done sound.
import { div } from "gpui-kit";
import { checking, nextCommand, openOverlay } from "herdr";
import { asksByTerminal, runEnds, runningByTerminal, runningRuns, terminalNames } from "./lib/ask-model.js";
import { loadPending, watchSessions } from "./state.js";

const POLL_MS = 5000;

const openAsk = (address) => openOverlay({ mod: "pi-asks", kind: "popup", width: 420, height: 520, props: { terminal: address } });

/**
 * From the host view's init: keeps view.piAsks (terminal -> pending asks) current. A headless session's asks show on its
 * nearest ancestor's terminal row (askTerminal). With opts.rows (spaces-plus) the view also gets view.piNames
 * (terminal -> subagent name) and view.piRunning (terminal -> running subagent count), and opts.onRunsEnded(keys) gets
 * the runs that ended since the last load (runEnds: never on the first load, each run once).
 * Command "<host mod>.open-ask" ("spaces-plus.open-ask", "agents-plus.open-ask") does what clicking
 * the first row's "?" does (for scripts and tests); any other command goes to opts.onCommand. The host must read no
 * other nextCommand().
 */
export function piAsksWatch(view, cx, opts = {}) {
  const rows = Boolean(opts.rows);
  view.piAsks = new Map();
  view.piNames = new Map();
  view.piRunning = new Map();
  /** @type {import("./lib/ask-model.js").RunWatch | null} */
  let runWatch = null;
  if (checking()) return;
  cx.spawn(async () => {
    for (;;) {
      const c = await nextCommand();
      const first = view.piAsks.keys().next().value;
      if (c === "open-ask") { if (first) openAsk(first); } else opts.onCommand?.(c);
    }
  });
  watchSessions(cx, POLL_MS, async () => {
    const { entries, sessions, now, alive } = await loadPending();
    view.piAsks = asksByTerminal(entries, sessions);
    if (!rows) return;
    const pidAlive = (pid) => alive.has(pid);
    view.piNames = terminalNames(sessions, now, pidAlive);
    view.piRunning = runningByTerminal(sessions, now, pidAlive);
    const step = runEnds(runWatch, runningRuns(sessions, now, pidAlive));
    runWatch = step.watch;
    if (step.ended.length) await opts.onRunsEnded?.(step.ended);
  });
}

/** The row's "?" (with a count when more than one ask waits), or an empty element. */
export function piAskBadge(view, t, address) {
  const n = view.piAsks?.get(address)?.length ?? 0;
  if (!n) return div();
  return div().id(`piask-${address}`).flex_none().h(18).px(5).rounded(5).flex().items_center()
    .bg(t.accent + "26").text_color(t.accent).text_size(11).font_bold().cursor_pointer()
    .hover((s) => s.bg(t.accent + "40")).tooltip("Pi is asking you")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      openAsk(address);
    })
    .child(n > 1 ? `? ${n}` : "?");
}
