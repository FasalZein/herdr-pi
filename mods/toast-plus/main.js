// toast-plus: the arcs layout's notifications (DESIGN.md): frosted copper/ice cards at the top right, on the frame's
// gridlines, as a deck that fans out on hover. Herdr opens this mod in its own toast overlay (bottom right) for every
// notification; that copy (the receiver) adds the toast to shared state, closes its overlay at once, and makes sure one
// frameless window overlay of this mod (the stack) is open at the top right. The stack draws every toast.

import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, run, theme, shared, setShared, agents, spaces, layout, readTextFile, appHome, checking, knownAgents, settings } from "herdr";
// Copied in from spaces-plus by tools/dev-install.sh (mods cannot import outside their folder at run time): the
// space orb is the spaces-plus mark, frame 0, read from its cache.
import { huesFor, fnv1a, lightness } from "./marks.js";
// Copied in from pi-asks and lib/ by tools/dev-install.sh: the tree's name rule and the bridge's subagent names.
import { agentLabel } from "./pi-asks/lib/agent-name.js";
import { terminalNames } from "./pi-asks/lib/ask-model.js";
import { loadPending, watchSessions } from "./pi-asks/state.js";
import {
  CARD_W, PAD, WIN_W, windowAt, frostRect, scriptViewport, layoutStack, dismissAfter, releaseOf, dragOffset, dragOpacity, scrollStep, age,
  SWIPE_OUT, statusOf, titleBesideChip, blockedOver, programFor, placeLine, isPlace,
} from "./model.js";

const ITEMS = "toast-plus.items"; // shared: the toasts, oldest first
const WIN = "toast-plus.window"; // shared: overlay id of the open stack window (cleared when it closes)
const SEEN = "toast-plus.seen"; // shared: ids the stack window has taken, so a receiver knows WIN is not stale: { id, at } of the open stack window, refreshed every second
const FROST = "backgrounds/herdr-pi-frost.png"; // the arcs wallpaper's frost (tools/frost_bg.py), installed by tools/dev-install.sh
const MARKS = "data/spaces-plus/marks";
const MARK_KEY = "v6"; // spaces-plus's mark cache key; test/toast-plus.property.test.js fails when the two differ
const COPPER = "#e09a6e", ICE = "#a9d0f2";
const ICONS = "mods/toast-plus/icons"; // Lucide, as Herdr's own set (24 viewBox, stroke 2, round caps)
// Level icon and its theme color: error circle-x, warning triangle-alert, success circle-check, info info.
const LEVEL = { error: ["circle-x", "blocked"], warning: ["triangle-alert", "working"], success: ["circle-check", "ansi2"], info: ["info", "accent"] };
const LOGIN = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/;
const viewport = () => globalThis.window.viewport_size(); // window px
// Window px per script px (model.js "Units"): viewport, event positions and on_size_change sizes are window px.
const zoom = () => settings().zoom;
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const fill = (angle, from, to) => window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().top(0).left(0).size_full();
// The 1px ring: a stroke along the card's rounded rect, 0.5px in.
function ring(w, h) {
  const o = 0.5, r = 9.5;
  const path = PathBuilder.stroke(1).move_to(o + r, o).line_to(w - o - r, o).arc_to(r, r, 0, false, true, w - o, o + r)
    .line_to(w - o, h - o - r).arc_to(r, r, 0, false, true, w - o - r, h - o).line_to(o + r, h - o)
    .arc_to(r, r, 0, false, true, o, h - o - r).line_to(o, o + r).arc_to(r, r, 0, false, true, o + r, o).close().build();
  return window.paint_path(path, Background.linear_gradient(135, COPPER, ICE)).absolute().top(0).left(0).size_full();
}

// The agent a toast is about: Herdr's agent toasts run agent.focus { terminal } (captured live 2026-11-26,
// test/fixtures/toast-plus/agent-done.json); pane.focus { pane } is matched too.
function agentOf(p) {
  const a = p.action?.args ?? {};
  if (!a.pane && !a.terminal && !a.agent) return null;
  return agents().find((g) => g.pane === a.pane || g.address === a.terminal || g.address === a.agent) ?? null;
}
// The tree's name rule (spaces-plus DESIGN.md round 5b, lib/agent-name.js): subagent name, else pane name, else
// the cleaned title, else the program's name.
const agentName = (g, names) => agentLabel({ address: g.address, title: g.title, name: g.pane_name, program: g.program }, names);
// The palette the arcs layout gives spaces-plus (its marks' hues), from the layout tree.
function marksPalette(node) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.mod === "spaces-plus") return node.content.props?.palette ?? {};
  for (const c of node.children ?? []) { const p = marksPalette(c); if (p) return p; }
  return null;
}
function orbFile(spaceId, t) {
  const color = (shared("space.colors") ?? {})[spaceId] ?? "ansi6";
  const hues = huesFor(spaceId, color, { ...t, ...marksPalette(layout()) });
  const light = lightness(t.background) > 0.5;
  return `${MARKS}/${fnv1a(JSON.stringify([MARK_KEY, hues, light, spaceId, 28])).toString(16)}-f0.svg`;
}

function openStack() {
  const id = openOverlay({ mod: "toast-plus", kind: "window", frame: "none", width: WIN_W, at: windowAt(viewport(), zoom()), props: { stack: true } });
  setShared(WIN, id);
  return id;
}

export default class ToastPlus extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.stack) return this.initStack(p, cx);
    if (!p.overlay || checking()) return;
    // The receiver: hand the toast to the stack and close Herdr's overlay.
    const g = agentOf(p);
    const tab = g ? spaces().find((x) => x.id === g.space)?.tabs.find((x) => x.id === g.tab) : null;
    const item = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(),
      title: p.title ?? "", body: p.body ?? "", level: p.level ?? "info", icon: p.icon ?? null, action: p.action ?? null,
      timeout: p.timeout ?? null, agent: g?.address ?? null, status: statusOf(p.title, g?.status),
      // Kept so row 3 outlives the agent; runMs: its run so far when Herdr reports one (the tab's working_since).
      space: g?.space ?? null, spaceName: g?.space_name ?? null,
      runMs: tab?.working_since ? Math.max(0, Date.now() - tab.working_since) : null,
    };
    setShared(ITEMS, [...(shared(ITEMS) ?? []), item].slice(-20));
    if (!shared(WIN)) { openStack(); closeOverlay(p.overlay); return; }
    // A window is on record: it takes the toast within a tick. A record left from an earlier run takes nothing.
    cx.spawn(async (cx) => {
      await cx.sleep(400);
      if (!(shared(SEEN) ?? []).includes(item.id)) openStack();
      closeOverlay(p.overlay);
    });
  }

  initStack(p, cx) {
    this.vp = viewport();
    this.zoom = zoom();
    this.heights = {}; // id -> measured card height
    this.dx = {}; // id -> drag offset
    this.leaving = {}; // id -> "fade" | "swipe"
    this.entered = new Set();
    this.deadline = {}; // id -> ms
    this.orbs = {}; // file -> true (exists) | false
    this.fanned = false;
    this.press = null;
    this.seenBlocked = new Set(); // agent toast ids whose agent has read "blocked"
    this.names = new Map(); // terminal -> subagent name (bridge records)
    this.programs = []; // for a title that names a program: knownAgents() and the live agents' programs
    watchSessions(cx, 5000, async () => {
      const { sessions, now, alive } = await loadPending();
      this.names = terminalNames(sessions, now, (pid) => alive.has(pid));
    });
    cx.spawn(async (cx) => { try { this.programs = await knownAgents(); cx.notify(); } catch { /* the live agents' programs still match */ } });
    if (shared(WIN) !== p.overlay) setShared(WIN, p.overlay);
    cx.timer.every(100, (cx) => this.tick(cx));
  }

  async close() { if (shared(WIN) === props()?.overlay) setShared(WIN, null); }

  closeSelf() {
    if (shared(WIN) === props().overlay) setShared(WIN, null);
    closeOverlay(props().overlay);
  }

  items() { return (shared(ITEMS) ?? []).slice().reverse(); } // newest first

  tick(cx) {
    const p = props();
    const now = Date.now();
    const vp = viewport();
    if (vp.width !== this.vp.width || vp.height !== this.vp.height || zoom() !== this.zoom) {
      // A resized or rezoomed window: reopen at the new spot, never at a stale x.
      if (shared(WIN) === p.overlay) setShared(WIN, null);
      openStack();
      closeOverlay(p.overlay);
      return;
    }
    const items = this.items();
    if (!items.length) { this.closeSelf(); return; }
    let changed = false;
    if (shared(WIN) !== p.overlay) { this.closeSelf(); return; } // a newer stack window took over
    const seen = shared(SEEN) ?? [];
    if (items.some((it) => !seen.includes(it.id))) setShared(SEEN, items.map((it) => it.id));
    const live = new Map(agents().map((g) => [g.address, g]));
    for (const it of items) {
      if (!this.entered.has(it.id)) { this.entered.add(it.id); changed = true; }
      if (this.leaving[it.id]) continue;
      const ms = dismissAfter(it);
      if (ms === null) {
        const st = it.agent ? live.get(it.agent)?.status ?? null : "blocked";
        if (st === "blocked") this.seenBlocked.add(it.id);
        if (it.agent && blockedOver(st, this.seenBlocked.has(it.id), now - it.at)) this.dismiss(it.id, "fade", cx);
        continue;
      }
      this.deadline[it.id] ??= now + ms;
      if (!this.fanned && !this.press && now >= this.deadline[it.id]) this.dismiss(it.id, "fade", cx);
    }
    for (const it of items) {
      if (!it.space) continue;
      const f = orbFile(it.space, theme());
      if (this.orbs[f] === undefined) {
        this.orbs[f] = null;
        cx.spawn(async (cx) => { this.orbs[f] = (await readTextFile(`${appHome()}/${f}`)) !== null; cx.notify(); });
      }
    }
    if (changed) cx.notify();
  }

  dismiss(id, how, cx) {
    if (this.leaving[id]) return;
    this.leaving[id] = how;
    if (how === "swipe") this.dx[id] = CARD_W + 40;
    cx.notify();
    cx.timer.after(300, () => setShared(ITEMS, (shared(ITEMS) ?? []).filter((it) => it.id !== id)));
  }

  activate(it, cx) {
    if (it.action?.name) run(it.action.name, it.action.args ?? {});
    this.dismiss(it.id, "fade", cx);
  }

  hover(on, cx) {
    if (this.fanned === on) return;
    this.fanned = on;
    // Hovering holds every timer; leaving restarts them.
    if (!on) { const now = Date.now(); for (const it of this.items()) { const ms = dismissAfter(it); if (ms !== null) this.deadline[it.id] = now + ms; } }
    cx.notify();
  }

  render() {
    const p = props() ?? {};
    if (!p.stack) return div();
    const t = theme();
    const items = this.items().filter((it) => this.entered.has(it.id) || !this.leaving[it.id]);
    const st = layoutStack(items.map((it) => this.heights[it.id] ?? null), this.fanned);
    const cards = items.map((it, i) => this.card(it, i, st.boxes[i], t)).reverse(); // oldest drawn first, newest on top
    return div().id("toast-plus").relative().w(WIN_W).h(PAD.top + st.height + PAD.bottom)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_window_mouse_move((e, cx) => {
        if (!this.press || e.pressed_button !== "left") return;
        const d = (e.position.x - this.press.x) / this.zoom;
        this.press.moved = Math.max(this.press.moved, Math.hypot(d, (e.position.y - this.press.y) / this.zoom));
        this.dx[this.press.id] = dragOffset(d);
        cx.notify();
      })
      .on_window_mouse_up("left", (e, cx) => {
        const pr = this.press;
        if (!pr) return;
        this.press = null;
        const it = this.items().find((x) => x.id === pr.id);
        const dx = (e.position.x - pr.x) / this.zoom, dy = (e.position.y - pr.y) / this.zoom;
        const outcome = pr.moved < 4 ? releaseOf(dx, dy) : releaseOf(Math.max(4, dx), 0);
        if (!it) return;
        if (outcome === "click") this.activate(it, cx);
        else if (outcome === "dismiss") this.dismiss(it.id, "swipe", cx);
        else { this.dx[it.id] = 0; cx.notify(); }
      })
      .child(div().id("stack").absolute().left(PAD.left).top(PAD.top).w(CARD_W).h(st.height)
        .on_hover((on, cx) => this.hover(on, cx)))
      .children(cards)
      .when(st.more > 0, (el) => el.child(div().absolute().top(PAD.top + st.height - 16).left(PAD.left).w(CARD_W - 14)
        .flex().justify_end().text_size(11).text_color(t.muted).child(`+${st.more} more`)));
  }

  card(it, i, box, t) {
    const front = i === 0 || this.fanned;
    const dx = this.dx[it.id] ?? 0;
    const leaving = this.leaving[it.id];
    const shown = this.entered.has(it.id) && !leaving && box.visible;
    const x = PAD.left + box.left + dx, y = PAD.top + box.top + (this.entered.has(it.id) ? 0 : -14);
    const h = this.heights[it.id];
    const size = { w: box.width, h: box.height ?? h };
    const z = this.zoom;
    const win = windowAt(this.vp, z); // window px
    const fr = frostRect(scriptViewport(this.vp, z), win.x / z + x + 1, win.y / z + y + 1);
    const opacity = !shown ? 0 : this.press?.id === it.id || dx ? dragOpacity(dx) : 1;
    return div().id(`card-${it.id}`).absolute().left(x).top(y).w(box.width).when(Boolean(box.height), (el) => el.h(box.height))
      .rounded(10).shadow_lg()
      .opacity(opacity)
      .transition("opacity", { duration: leaving ? 300 : 200, easing: "ease-out" })
      .spring("top", { response: 260, damping: 0.86 }).spring("left", { response: 220, damping: 0.9 }).spring("width", { response: 260, damping: 0.86 })
      .on_size_change((s, cx) => {
        const sh = s.height / z; // window px -> script px: the ring and the deck draw with it
        if (front && Math.abs((this.heights[it.id] ?? 0) - sh) > 0.5) { this.heights[it.id] = sh; cx.notify(); }
      })
      .on_hover((on, cx) => {
        if (!on && this.xHot === it.id) this.xHot = null;
        if (on !== (this.hot === it.id)) { this.hot = on ? it.id : this.hot === it.id ? null : this.hot; cx.notify(); }
      })
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.press = { id: it.id, x: e.position.x, y: e.position.y, moved: 0 }; })
      .on_scroll_wheel((e, cx) => {
        cx.stop_propagation();
        if (e.touch_phase === "ended") {
          if ((this.dx[it.id] ?? 0) > SWIPE_OUT) this.dismiss(it.id, "swipe", cx);
          else this.dx[it.id] = 0;
        } else this.dx[it.id] = scrollStep(this.dx[it.id] ?? 0, e.delta);
        cx.notify();
      })
      .child(div().absolute().top(1).left(1).bottom(1).right(1).rounded(9).overflow_hidden()
        .child(image(FROST).absolute().left(fr.left).top(fr.top).w(fr.width).h(fr.height))
        .child(fill(180, "#2a2e389e", "#14161cb8"))
        .child(fill(180, "#ffffff1c", "#ffffff03")))
      .when(Boolean(size.h), (el) => el.child(ring(size.w, size.h)))
      .when(front, (el) => el.child(this.content(it, t)));
  }

  content(it, t) {
    const g = it.agent ? agents().find((a) => a.address === it.agent) : null;
    const login = LOGIN.exec(it.body);
    const command = login ? `hc machine login ${login[1]}` : null;
    const name = g ? agentName(g, this.names) : login ? `${login[1]} needs a login: run` : titleBesideChip(it.title, it.status);
    const chip = chipOf(it, t);
    const hot = this.hot === it.id;
    const spaceName = it.space ? it.spaceName : null;
    const orb = it.space ? orbFile(it.space, t) : null;
    const xHot = this.xHot === it.id;
    return h_flex().relative().items_start().gap(12).pl(14).pr(14).py(12)
      .child(this.logo(it, g, t))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().min_h(20).gap(8).items_center()
          .child(div().min_w(0).truncate().tooltip(name).text_size(13).font_semibold().text_color(t.foreground).child(name))
          .when(Boolean(chip), (el) => el.child(chip))
          .child(div().flex_1())
          .child(hot
            ? div().id(`x-${it.id}`).size(20).flex_none().rounded(6).flex().items_center().justify_center().cursor_pointer()
              .hover((s) => s.bg("#ffffff14")).tooltip("Dismiss")
              .on_hover((on, cx) => { this.xHot = on ? it.id : null; cx.notify(); })
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => { cx.stop_propagation(); this.dismiss(it.id, "fade", cx); })
              .child(svg(`${ICONS}/x.svg`).size(14).text_color(xHot ? t.foreground : t.muted))
            : div().flex_none().text_size(11).text_color(t.dim).child(age(Date.now() - it.at))))
        .when(!login && Boolean(it.body) && !isPlace(it.body, spaceName), (el) => el.child(div().id(`msg-${it.id}`).w_full().max_h(17 * 8).overflow_y_scroll()
          .child(div().w_full().text_size(12.5).line_height("17px").text_color(t.ansi7).child(it.body))))
        .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12.5).text_color(t.ansi7).child(command))
          .child(div().id(`copy-${it.id}`).flex_none().px(6).py(3).rounded(5).bg("#ffffff14")
            .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.bg("#ffffff24"))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = it.id; cx.notify(); })
            .child(this.copied === it.id ? "Copied" : "Copy"))))
        .when(Boolean(spaceName), (el) => el.child(h_flex().mt(2).gap(6).items_center().text_size(11).text_color(t.dim)
          .when(this.orbs[orb] === true, (el) => el.child(image(orb).size(12).flex_none()))
          .child(div().min_w(0).truncate().child(placeLine(it.body, spaceName, it.runMs))))));
  }

  logo(it, g, t) {
    const tile = (el) => div().size(28).flex_none().rounded(8).bg("#ffffff0d").border_1().border_color("#ffffff14")
      .flex().items_center().justify_center().child(el);
    // The program's logo first: the matched agent's, else the program the title starts with ("pi finished").
    const prog = g?.program?.icon ? g.program : programFor(it.title, [...agents().map((a) => a.program), ...this.programs]);
    if (prog?.icon) return tile(prog.tint ? svg(prog.icon).size(18).text_color(prog.color ?? t.foreground) : image(prog.icon).size(18));
    if (it.icon) return tile(image(it.icon).size(18));
    const [icon, color] = LEVEL[it.level] ?? LEVEL.info;
    return div().size(28).flex_none().rounded(8).bg(t[color] + "22").border_1().border_color("#ffffff14")
      .flex().items_center().justify_center().child(svg(`${ICONS}/${icon}.svg`).size(16).text_color(t[color]));
  }
}

// The sidebar's own words: blocked "Needs you", done "Done", error "Error", warning "Warning"; success and info none.
function chipOf(it, t) {
  const c = it.status === "blocked" ? ["Needs you", t.blocked, "26"] : it.status === "done" ? ["Done", t.done, "22"]
    : it.level === "error" ? ["Error", t.blocked, "26"] : it.level === "warning" ? ["Warning", t.working, "26"] : null;
  if (!c) return null;
  return div().flex_none().h(18).px(6).rounded(5).flex().items_center().bg(c[1] + c[2]).text_size(10.5).font_semibold().text_color(c[1]).child(c[0]);
}
