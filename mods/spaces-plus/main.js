// Modified copy of the "spaces" mod that Herdr ships (Herdr is Apache-2.0), changed for herdr-pi. See THIRD_PARTY_NOTICES.md.
// spaces-plus: Herdr's spaces list with aurora marks (DESIGN.md) instead of letter tiles.
// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Click to
// switch, right-click for its menu, drag to reorder.
// props.tree (the arcs layout, DESIGN.md "Round 5"): one tree, each space's agents and terminals
// as rows under it, or (shared "agents.sort" = "priority") agent rows by urgency. Without it the
// list is the spaces list alone and agent state lives in the agents list.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, terminals, focused, setAgentOrder, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, checking, appHome, readTextFile, writeTextFile, props, playSound } from "herdr";
import * as fs from "fs/promises";
import { renderMark, markSvg, huesFor, seedOf, fnv1a, lightness } from "./marks.js";
// Copied in by tools/dev-install.sh (mods cannot import outside their folder at run time): the pi-ask "?".
import { piAsksWatch, piAskBadge } from "./pi-asks/agents-hook.js";

// Marks are written once per (hues, id, frame) outside mods/ (a file saved there reloads the mod;
// image() draws nothing from a hidden folder, measured 2026-11-26), under the app's data/ folder.
const MARKS = "data/spaces-plus/marks";
const markPx = (size) => (size > 14 ? 36 : 28); // 2x of the 18px mark (rail, spaces list) or the 14px orb (tree)
const FLOW = [950, 1500]; // the two upper frames' opacity loops: incommensurate, so the mark never rests (toast/orbs round 1, O2 Strong)

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

// --- Agent rows: ported from Herdr's shipped agents list (mods/agents/main.js; dev:check's sha256 of it is the drift check).
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}
// A sub-agent terminal's label (DESIGN.md "Round 5b"): its bridge record's subagent name, its hc name, its cleaned
// title when it tells more than the program, its template, else the program's name.
function subLabel(k, names) {
  const live = clean(k.title);
  const telling = live && live !== k.address && live !== k.program?.name && live.toLowerCase() !== k.program?.key && !/^[~/]/.test(live);
  return names.get(k.address) || k.name || (telling ? live : "") || k.template || k.program?.name || k.address;
}
// Live sub-agents of `addr`, depth first.
function subAgents(all, addr) {
  return all.filter((k) => k.parent === addr && k.state === "live").flatMap((k) => [k, ...subAgents(all, k.address)]);
}
// The 12px status column: spinner working, filled dot done, ring idle, "!" blocked.
function statusGlyph(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
  if (status === "blocked") return div().size(12).flex_none().rounded(3).bg(t.blocked + "26").text_size(10).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
  if (status === "idle") return div().size(7).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  if (status === "done") return div().size(7).flex_none().rounded(4).bg(t.done ?? t.dim);
  return null;
}
// The parent's count chip: its running subagents from its own bridge list (background ones included; they have no
// row), at least its working sub-agent terminal rows (all depths; a Pi without the new bridge lists none).
const running = (listed, kids) => Math.max(listed ?? 0, kids.filter((k) => k.status === "working").length);
// Herdr's own context menu for a terminal's pane (the shipped menu mod's "pane" items), as the shipped tabs mod opens it.
// Played when subagent runs the tree counted end (piAsksWatch onRunsEnded): one sound per load, however many ended in it.
// Opt-in by convention: only when the person put this file in their Herdr app home.
const SUBAGENT_DONE_SOUND = "sounds/subagent-done.mp3";
async function subagentDone() {
  const file = `${appHome()}/${SUBAGENT_DONE_SOUND}`;
  if (!(await fs.exists(file))) return; // this person has no subagent sound (Herdr's fs/promises has exists, no stat)
  playSound(file);
}

const paneMenu = (pane, terminal) => openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "pane", target: { pane, terminal } } });
// The count chip of a parent agent row (DESIGN.md "Round 5b", "Running count chip"), or nothing at 0: a solid
// copper rounded square (the layout palette's ansi3, else the theme's working colour) with the background's dark ink.
function runningChip(t, address, n) {
  if (!n) return null;
  return div().id(`running-${address}`).flex_none().h(16).min_w(16).px(3).rounded(4).flex().items_center().justify_center()
    .bg(props()?.palette?.ansi3 ?? t.working).text_color(t.background).text_size(11).font_bold()
    .tooltip(n === 1 ? "1 sub-agent running" : `${n} sub-agents running`)
    .child(String(n));
}
// Tree rows (DESIGN.md "Round 5 metrics"): the list's padding puts a row's box at x 14..266 of the window.
const ROW = 22, LIST_PAD = 7, TRAIL_PAD = 7;
const treeOn = () => Boolean(props()?.tree);
const prioritySort = () => shared("agents.sort") === "priority";

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.hovered = null; // the space whose row (or rail cell) the pointer is on: its mark shifts a frame
    this.marks = new Set(); // mark files known to exist
    this.writing = new Set(); // mark files queued, being looked for or written
    this.queue = []; // marks to look for and write (writeMarks)
    this.lastMark = {}; // "<id>:<frame>" -> the last mark file ready: shown until a new theme's is written
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Each agent's last state and when it changed (ms), for the tree's elapsed time (as the agents list keeps it).
    // ("changed", the first build's key, stamped every agent at first sight: dropped.)
    localStorage.removeItem("changed");
    try { this.changed = JSON.parse(localStorage.getItem("agents.changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    // The agents lists may know when an agent last changed from before the tree first saw it:
    // take that (the main-copy layout's agents-plus first, then the main layout's agents).
    if (!checking()) cx.spawn(async (cx) => {
      let took = false;
      for (const list of ["agents-plus", "agents"]) {
        let theirs;
        try { theirs = JSON.parse(JSON.parse(await readTextFile(`${appHome()}/data/${list}/store.json`)).changed ?? "{}"); }
        catch { continue; } // that list never ran here, or its store is unreadable: nothing to take
        took = this.takeChanged(theirs) || took;
      }
      if (!took) return;
      localStorage.setItem("agents.changed", JSON.stringify(this.changed));
      cx.notify();
    });
    // The pi-ask "?" on agent rows; command "spaces-plus.open-ask" opens the first one waiting.
    // Command "spaces-plus.agent-menu" opens the focused agent row's menu, as a right-click on it does (scripts, tests).
    piAsksWatch(this, cx, { rows: true, onRunsEnded: subagentDone, onCommand: (c) => {
      const f = focused();
      if (c === "agent-menu" && f?.pane) paneMenu(f.pane, f.terminal ?? null);
    } });
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // The tree's elapsed times move by the minute.
    cx.timer.every(30000, (cx) => { if (treeOn()) cx.notify(); });
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    this.writeMarks(cx);
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    // Spaces with an agent working in any of their panes: their marks flow.
    const working = new Set();
    const ps = panes();
    for (const s of spaces()) {
      const tabs = new Set((s.tabs ?? []).map((c) => c.id));
      if (ps.some((p) => tabs.has(p.tab) && p.status === "working")) working.add(s.id);
    }
    // props.flow "always" (a layout's choice): every mark flows, not only where an agent works.
    const flows = (id) => props()?.flow === "always" || working.has(id);
    const ctx = treeOn() && !collapsed ? this.treeContext(flows) : null;
    if (ctx?.priority) return this.priority(rows, t, ctx);
    const draw = (r) => (collapsed ? this.compact(r, t, flows(r.w.id)) : ctx ? this.group(r, t, flows(r.w.id), ctx) : this.row(r, t, flows(r.w.id)));
    if (ctx) setAgentOrder(rows.flatMap((r) => this.leaves(r.w, ctx).filter((l) => l.agent).map((l) => l.address)));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          if (folded) this.folded.delete(m); else this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Priority view: agent rows (sub-agents under their parent) by urgency, as the agents list sorts them
  // (a helper's done doesn't pull its parent up), each led by its space's orb; spaces without agents don't show.
  priority(rows, t, ctx) {
    this.activeAt = -1;
    const all = rows.flatMap((r) => this.leaves(r.w, ctx));
    const tops = [];
    for (const l of all) if (!l.sub) tops.push({ l, kids: [] }); else tops.at(-1)?.kids.push(l);
    const urgency = (e) => Math.max(e.l.rank, ...e.kids.map((k) => (k.status === "done" ? RANK.idle : k.rank)));
    tops.sort((x, y) => Number(Boolean(y.l.agent?.pinned)) - Number(Boolean(x.l.agent?.pinned)) || urgency(y) - urgency(x) || y.l.since - x.l.since || y.l.seq - x.l.seq);
    setAgentOrder(tops.map((e) => e.l.address));
    return tops.flatMap((e) => [e.l, ...e.kids]).map((l) => this.leaf(l, t, ctx));
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t, slim = false) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(slim ? 11 : 11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).when(slim, (el) => el.max_w(70)).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  // The mark file for a space and frame, or the last one ready while it is written (null: none yet).
  markPath(w, t, frame, px) {
    const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
    // A layout can give the marks its own hues: props.palette maps the palette's names
    // (ansi1..ansi6) to "#rrggbb"; names it leaves out come from the theme.
    const hues = huesFor(w.id, color, { ...t, ...props()?.palette });
    const light = lightness(t.background) > 0.5;
    const name = `${fnv1a(JSON.stringify(["v6", hues, light, w.id, px])).toString(16)}-f${frame}.svg`;
    const rel = `${MARKS}/${name}`, slot = `${w.id}:${frame}:${px}`;
    if (this.marks.has(name)) return (this.lastMark[slot] = rel);
    // Written from the timer's task (writeMarks): a task started in render doesn't outlive the next render.
    if (!this.writing.has(name) && !checking()) {
      this.writing.add(name);
      this.queue.push({ name, rel, id: w.id, hues, light, frame, px });
    }
    return this.lastMark[slot] ?? null;
  }

  // Missing marks, one task at a time, each written only if no file has it yet.
  writeMarks(cx) {
    if (this.flushing || !this.queue.length) return;
    this.flushing = true;
    cx.spawn(async (cx) => {
      while (this.queue.length) {
        const m = this.queue.shift();
        const abs = `${appHome()}/${m.rel}`;
        try {
          if ((await readTextFile(abs)) === null) {
            // writeTextFile makes no folders: the cache folder, once per copy
            this.folder ??= exec("mkdir", ["-p", `${appHome()}/${MARKS}`]);
            await this.folder;
            await writeTextFile(abs, markSvg(renderMark(m.px, seedOf(m.id), m.hues, m.light, m.frame / 3), m.px), null);
          }
          this.marks.add(m.name);
          } catch (e) {
          console.log(`spaces-plus: couldn't write mark ${abs}: ${e?.message ?? e}`);
        }
        this.writing.delete(m.name);
        cx.notify();
      }
      this.flushing = false;
    });
  }

  // 18px: the aurora mark (base frame, the hover frame, and while working the flowing frames),
  // or a leading emoji as it is, on no fill.
  mark(w, t, working, size = 18, key = "") {
    const emoji = EMOJI.exec(w.name)?.[0];
    if (emoji) return h_flex().size(size).flex_none().items_center().justify_center().text_size(size * 0.58).child(emoji);
    const px = markPx(size);
    const layer = (frame) => {
      const path = this.markPath(w, t, frame, px);
      return div().absolute().top(0).left(0).size(size).when(Boolean(path), (el) => el.child(image(path).size(size)));
    };
    const hovered = this.hovered === w.id;
    return div().relative().size(size).flex_none()
      .child(layer(0))
      .child(layer(1).id(`mark1-${w.id}${key}`)
        .when(working, (el) => el.loop("opacity", { from: 0, to: 1, period: FLOW[0], easing: "linear" }))
        .when(!working, (el) => el.opacity(hovered ? 1 : 0).transition("opacity", { duration: 240, easing: "ease-out" })))
      .child(layer(2).id(`mark2-${w.id}${key}`)
        .when(working, (el) => el.loop("opacity", { from: 0, to: 1, period: FLOW[1], easing: "linear" }))
        .when(!working, (el) => el.opacity(0).transition("opacity", { duration: 400, easing: "ease-out" })));
  }

  hover(w) {
    return (hovered, cx) => {
      const next = hovered ? w.id : this.hovered === w.id ? null : this.hovered;
      if (next !== this.hovered) { this.hovered = next; cx.notify(); }
    };
  }

  // A space's row: drag to reorder, right-click for its menu, click to switch, hover shifts its mark.
  spaceRow(w, i, t, h) {
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .h(h)
      .flex_none()
      .justify_center()
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .on_hover(this.hover(w));
  }

  row({ w, i, g, tree }, t, working) {
    const on = w.active;
    return this.spaceRow(w, i, t, rowHeight({ tree }))
      .px(8)
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .child(
        h_flex()
          // 7: the space names start on the agents list's label line (gridlines, 2026-11-26)
          .gap(7)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(this.mark(w, t, working)))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  // The tree's group: the space's 22px row (14px orb at x 23, name at x 44, branch and git tail ending at x 259),
  // its agents and terminals under it, then a 6px gap. One child of the list, so scrolling to it keeps working.
  group({ w, i, g, tree }, t, working, ctx) {
    const leaves = this.leaves(w, ctx);
    const focusedHere = leaves.some((l) => l.on);
    const on = w.active && !focusedHere;
    const head = this.spaceRow(w, i, t, ROW)
      .pl(9)
      .pr(TRAIL_PAD)
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .child(h_flex().gap(7).items_center()
        .child(tree ? h_flex().size(14).flex_none().items_center().justify_center()
          .child(svg("mods/workspace-chrome/branch.svg").size(12).text_color(t.dim)) : this.mark(w, t, working, 14))
        .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(w.name))
        .child(g ? this.gitTail(g, tree, w.name, t, true) : div().flex_1()));
    return v_flex().id(`group-${w.id}`).flex_none().pb(6)
      .child(head)
      .children(leaves.map((l) => this.leaf(l, t, ctx)));
  }

  // Agent, sub-agent and plain-terminal rows of a space, in tab and pane order.
  leaves(w, ctx) {
    const order = new Map((w.tabs ?? []).map((tab, n) => [tab.id, n]));
    const tabs = new Map((w.tabs ?? []).map((tab) => [tab.id, tab]));
    const mine = ctx.ps.filter((p) => p.terminal && order.has(p.tab)).sort((x, y) => order.get(x.tab) - order.get(y.tab));
    const perTab = new Map();
    for (const p of mine) perTab.set(p.tab, (perTab.get(p.tab) ?? 0) + 1);
    const nested = new Set(mine.flatMap((p) => ctx.byPane.has(p.pane) ? subAgents(ctx.all, p.terminal).map((k) => k.address) : []));
    const out = [];
    for (const p of mine) {
      if (nested.has(p.terminal)) continue;
      const a = ctx.byPane.get(p.pane);
      if (ctx.priority && !a) continue;
      const tab = tabs.get(p.tab);
      const named = p.name || title(perTab.get(p.tab) > 1 ? { ...tab, named: false } : tab, p);
      const shown = /^\d+$/.test(named) ? p.program?.name || named : named;
      // A Pi started as a subagent in a pane of its own: its subagent name rather than the bare program name.
      const label = shown === p.program?.name ? ctx.names.get(p.terminal) || shown : shown;
      const kids = a ? this.kids(w, a.address, ctx) : [];
      out.push({ ...this.leafOf(w, p.terminal, p.program, label, a?.status ?? null, a, ctx, () => run("pane.focus", { pane: p.pane })),
        pane: p.pane, running: running(ctx.running.get(p.terminal), kids) }, ...kids);
    }
    return out;
  }

  // Sub-agent rows under `address`, depth first: its live sub-agent terminals, each followed by its own. Background
  // (headless) subagents get no row: Herdr cannot open them; the parent's count chip counts them.
  kids(w, address, ctx) {
    const out = [];
    for (const k of ctx.all.filter((k) => k.parent === address && k.state === "live")) {
      const listed = ctx.listed.has(k.address);
      const under = this.kids(w, k.address, ctx);
      out.push({ ...this.leafOf(w, k.address, k.program, subLabel(k, ctx.names), kidStatus(k, ctx.listed), null, ctx,
        () => (listed ? run("pane.focus", { terminal: k.address }) : run("terminal.peek", { terminal: k.address }))), sub: true,
        pane: ctx.ps.find((q) => q.terminal === k.address)?.pane ?? null, running: running(ctx.running.get(k.address), under) }, ...under);
    }
    return out;
  }

  leafOf(w, address, program, label, status, agent, ctx, click) {
    const when = agent ? this.changed[agent.address]?.at ?? 0 : 0;
    return { w, address, program, label, status, click, on: ctx.focus === address, elapsed: when ? duration(ctx.now - when) : null, rank: RANK[status] ?? 0, since: when, seq: agent?.seq ?? 0, agent };
  }

  // One 22px row: program icon at x 44 (sub-agent x 60, behind an elbow at x 49), title at x 62 (78),
  // elapsed, the pi-ask "?", and the status glyph in a 12px column centred at x 253.
  // In the priority view it is led by its space's 12px orb, centred in the orb column at x 23.
  leaf(l, t, ctx) {
    const pic = programIcon(l.program, 12, l.on ? t.foreground : t.muted);
    const glyph = l.status ? statusGlyph(t, l.status) : null;
    return h_flex()
      .id(`leaf-${l.address}`)
      .relative()
      .h(ROW)
      .flex_none()
      .rounded(7)
      .items_center()
      .pl(ctx.priority ? 9 : l.sub ? 46 : 30)
      .pr(TRAIL_PAD)
      .when(l.on, (el) => el.bg(t.selected))
      .when(!l.on && Boolean(l.click), (el) => el.hover((s) => s.bg(t.hover)).cursor_pointer().on_click(l.click))
      // Right-click: Herdr's menu for the row's pane (a sub-agent without a pane has none to act on).
      .when(Boolean(l.pane), (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); paneMenu(l.pane, l.address); }))
      .when(Boolean(l.sub) && !ctx.priority, (el) => el.child(div().absolute().left(35).top(2).w(7).h(9).border_l(1).border_b(1).border_color("#ffffff30").rounded_bl(3)))
      .when(ctx.priority, (el) => el.child(h_flex().w(14).mr(7).flex_none().justify_center().child(this.mark(l.w, t, ctx.flows(l.w.id), 12, `-${l.address}`)))
        .when(Boolean(l.sub), (el) => el.pl(16)))
      .child(h_flex().size(12).mr(6).flex_none().items_center().justify_center().when(Boolean(pic), (el) => el.child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(l.on ? t.foreground : t.muted).child(l.label))
      .when(Boolean(l.elapsed), (el) => el.child(div().flex_none().ml(6).text_size(11).text_color(t.dim).child(l.elapsed)))
      .when(Boolean(l.running), (el) => el.child(div().ml(6).child(runningChip(t, l.address, l.running))))
      .when(Boolean(l.status), (el) => el.child(div().ml(6).child(piAskBadge(this, t, l.address))))
      .child(h_flex().w(12).ml(6).flex_none().items_center().justify_center().when(Boolean(glyph), (el) => el.child(glyph)));
  }

  // Takes another store's stamp only where ours is a first sight (`first`: no change seen yet) of the
  // same state, or missing; a change the tree saw itself stays, as another store may have been asleep.
  takeChanged(theirs) {
    if (!theirs || typeof theirs !== "object" || Array.isArray(theirs)) return false;
    let took = false;
    for (const [k, c] of Object.entries(theirs)) {
      if (typeof c?.s !== "string" || !Number.isFinite(c?.at)) continue;
      const mine = this.changed[k];
      if (mine && (!mine.first || mine.s !== c.s || mine.at <= c.at)) continue;
      this.changed[k] = { s: c.s, at: c.at };
      took = true;
    }
    return took;
  }

  // Stamps agents whose state changed (as the agents list does). Done and idle count as one.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      const was = this.changed[a.address];
      if (was?.s === s) continue;
      this.changed[a.address] = was ? { s, at: now } : { s, at: now, first: true };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("agents.changed", JSON.stringify(this.changed));
  }

  // What the tree's rows read, once per render.
  treeContext(flows) {
    const list = agents();
    const now = Date.now();
    if (!checking()) this.track(list, now);
    return {
      list,
      listed: new Map(list.map((a) => [a.address, a.status])),
      byPane: new Map(list.map((a) => [a.pane, a])),
      all: terminals(),
      ps: panes(),
      focus: focused()?.terminal ?? null,
      now,
      flows,
      priority: prioritySort(),
      names: this.piNames ?? new Map(), // terminal -> subagent name (bridge records)
      running: this.piRunning ?? new Map(), // terminal -> running subagents its Pi lists (bridge records)
    };
  }

  compact({ w }, t, working) {
    if (treeOn()) {
      // R1: an 18px orb centred at x 49 in a 30px cell, the space's most urgent status just outside it.
      const glyph = statusGlyph(t, w.status);
      return railCell(div()
        .id(`space-${w.id}`)
        .relative()
        .w(60)
        .h(30)
        .rounded(7)
        .when(w.active, (el) => el.bg(t.selected))
        .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => run("space.select", { id: w.id }))
        .on_mouse_down("right", () => this.menu(w))
        .on_hover(this.hover(w))
        .child(div().absolute().left(21).top(6).child(this.mark(w, t, working)))
        .when(Boolean(glyph), (el) => el.child(div().absolute().left(w.status === "working" ? 42 : 44).top(w.status === "working" ? 9 : 11.5).child(glyph))));
    }
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_hover(this.hover(w))
      .child(this.mark(w, t, working))
      // The status glyph sits just outside the mark (a letter tile left room inside it; a mark doesn't).
      .child(div().absolute().right(-4).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    const tree = treeOn();
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      // The tree has no header: + new space sits in the top row (workspace-chrome-plus).
      .when(!tree, el => el.child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : tree ? LIST_PAD : 8).when(tree, el => el.pt(5)).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list)
        // The rail's way back to the full sidebar (on macOS its top row holds only the traffic lights).
        .when(tree && collapsed, el => el.child(railCell(div().id("sidebar-expand").w(60).h(30).flex().items_center().justify_center().rounded(7)
          .text_size(13).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Show the sidebar")
          .on_click(() => { setShared("sidebar.collapsed", false); run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 268 }); })
          .child("»")))));
  }
}
