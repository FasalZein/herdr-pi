// Properties of mods/toast-plus/model.js against mods/toast-plus/DESIGN.md: the gridlines, the frost's cover mapping,
// the deck and fan-out, the dismiss times, and click vs swipe.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { readFileSync } from "node:fs";
import {
  CARD_W, PAD, WIN_W, ART, windowAt, frostRect, scriptViewport, layoutStack, dismissAfter, releaseOf, dragOffset, dragOpacity, scrollStep, age,
  statusOf, blockedOver, programFor, placeLine, isPlace, titleBesideChip, duration,
} from "../mods/toast-plus/model.js";
import { agentLabel } from "../lib/agent-name.js";

const vpGen = gs.composite((tc) => ({ width: tc.draw(gs.integers({ minValue: 500, maxValue: 4000 })), height: tc.draw(gs.integers({ minValue: 300, maxValue: 3000 })) }));
const heightsGen = gs.arrays(gs.integers({ minValue: 40, maxValue: 400 }), { maxSize: 12 });

// Herdr's zoom (settings().zoom): 1, the owner's 1.1, and the range a person can zoom to.
const zoomGen = gs.oneOf(gs.sampledFrom([1, 1.100000023841858]), gs.floats({ minValue: 0.5, maxValue: 3 }));
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} != ${b}`);

// Bug 2026-11-27: at zoom 1.1 the overlay's `at` (window px) was computed as if script px were window px, so the
// card's right part ran 26 px past the window's right edge. The overlay is placed in window px; its content (WIN_W
// wide, the card at PAD.left..PAD.left + CARD_W) is drawn at zoom window px per script px.
test("the front card lands on x = W - 12 (right edge) and y = 60 (top), script px, for any window size and zoom", () => hegel.test((tc) => {
  const vp = tc.draw(vpGen), zoom = tc.draw(zoomGen);
  const at = windowAt(vp, zoom);
  near(at.x + zoom * (PAD.left + CARD_W), vp.width - zoom * 12, "card right edge, window px");
  near(at.y + zoom * PAD.top, zoom * 60, "card top, window px");
  near(at.x + zoom * WIN_W, vp.width, "overlay right edge on the window's"); // so the card never runs off screen
}));

// The wallpaper is drawn cover over the whole window in window px; the frost is drawn inside the card in script px.
test("at any zoom the frost, drawn in script px, lines up with the window-px cover wallpaper", () => hegel.test((tc) => {
  const vp = tc.draw(vpGen), zoom = tc.draw(zoomGen);
  const at = windowAt(vp, zoom);
  const cardX = at.x / zoom + PAD.left + 1, cardY = at.y / zoom + PAD.top + 1; // script px in the window
  const r = frostRect(scriptViewport(vp, zoom), cardX, cardY);
  const s = Math.max(vp.width / ART.width, vp.height / ART.height); // window px per art px
  near(zoom * (r.left + cardX), (vp.width - ART.width * s) / 2, "frost left, window px");
  near(zoom * (r.top + cardY), (vp.height - ART.height * s) / 2, "frost top, window px");
  near(zoom * r.width, ART.width * s, "frost width, window px");
  near(zoom * r.height, ART.height * s, "frost height, window px");
}));

// Differential: ART (model.js) against the PNG headers of the wallpaper and frost that dev-install.sh names. A wallpaper
// swap that forgets ART draws the frost out of line with the art behind the card.
test("ART is the baked frost's size and half the wallpaper's size", () => {
  const install = readFileSync(new URL("../tools/dev-install.sh", import.meta.url), "utf8");
  const named = (v) => install.match(new RegExp(`^${v}=(\\S+\\.png)$`, "m"))?.[1] ?? assert.fail(`dev-install.sh names no ${v}=<file>.png`);
  const size = (file) => {
    const png = readFileSync(new URL(`../assets/backgrounds/${file}`, import.meta.url));
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }; // IHDR width and height
  };
  const wallpaper = size(named("background")), frost = size(named("frost"));
  assert.deepEqual(frost, ART, "ART must equal the frost image size");
  assert.deepEqual({ width: wallpaper.width / 2, height: wallpaper.height / 2 }, ART, "the frost is the wallpaper at half size");
});

test("the frost lines up with the cover-drawn wallpaper wherever the card sits, and covers the window", () => hegel.test((tc) => {
  const vp = tc.draw(vpGen);
  const x = tc.draw(gs.integers({ minValue: -50, maxValue: vp.width })), y = tc.draw(gs.integers({ minValue: -50, maxValue: vp.height }));
  const r = frostRect(vp, x, y);
  // Independent reference: cover scales the art to fill the window and centers it.
  const s = Math.max(vp.width / ART.width, vp.height / ART.height);
  assert.ok(Math.abs(r.left + x - (vp.width - ART.width * s) / 2) < 1e-6);
  assert.ok(Math.abs(r.top + y - (vp.height - ART.height * s) / 2) < 1e-6);
  assert.ok(r.width >= vp.width - 1e-6 && r.height >= vp.height - 1e-6);
  assert.ok(Math.abs(r.width / r.height - ART.width / ART.height) < 1e-9);
}));

test("the deck shows the front card and at most two behind it, 10px lower and 12px in on both sides, as tall as the front", () => hegel.test((tc) => {
  const hs = tc.draw(heightsGen);
  const st = layoutStack(hs, false);
  assert.equal(st.boxes.filter((b) => b.visible).length, Math.min(hs.length, 3));
  st.boxes.forEach((b, i) => {
    const k = Math.min(i, 2);
    assert.deepEqual([b.top, b.left, b.width], [10 * k, 12 * k, CARD_W - 24 * k]);
    if (i > 0) assert.equal(b.height, hs[0]);
  });
  assert.equal(st.height, hs.length ? hs[0] + 10 * Math.min(hs.length - 1, 2) : 0);
  assert.equal(st.more, 0);
}));

test("the fanned list shows at most 5 cards, newest on top, 6px apart, then +N more", () => hegel.test((tc) => {
  const hs = tc.draw(heightsGen);
  const st = layoutStack(hs, true);
  const shown = st.boxes.filter((b) => b.visible);
  assert.equal(shown.length, Math.min(hs.length, 5));
  assert.equal(st.more, Math.max(0, hs.length - 5));
  for (let i = 1; i < shown.length; i++) assert.equal(shown[i].top, shown[i - 1].top + hs[i - 1] + 6);
  for (const b of shown) assert.deepEqual([b.left, b.width], [0, CARD_W]);
}));

test("dismiss times: Needs you stays; props.timeout wins; error and warning 12 s; the rest 8 s", () => hegel.test((tc) => {
  const it = { level: tc.draw(gs.sampledFrom(["info", "success", "warning", "error"])), status: tc.draw(gs.sampledFrom([null, "done", "blocked"])),
    timeout: tc.draw(gs.sampledFrom([null, 1000, 30000])) };
  const ms = dismissAfter(it);
  if (it.status === "blocked") assert.equal(ms, null);
  else if (it.timeout) assert.equal(ms, it.timeout);
  else assert.equal(ms, it.level === "error" || it.level === "warning" ? 12000 : 8000);
}));

test("a release under 4px of travel is a click; past 90px to the right dismisses; else the card springs back", () => hegel.test((tc) => {
  // The 90px boundary itself (89, 90, 91) and a straight release are drawn on purpose: an off-by-one must fail here.
  const dx = tc.draw(gs.oneOf(gs.sampledFrom([88, 89, 90, 91, 92]), gs.integers({ minValue: -300, maxValue: 300 })));
  const dy = tc.draw(gs.oneOf(gs.just(0), gs.integers({ minValue: -300, maxValue: 300 })));
  const out = releaseOf(dx, dy);
  if (dx * dx + dy * dy < 16) assert.equal(out, "click");
  else assert.equal(out, dx > 90 ? "dismiss" : "back");
}));

test("a dragged card goes no further left than -20 and fades as it moves", () => hegel.test((tc) => {
  const a = tc.draw(gs.integers({ minValue: -500, maxValue: 500 })), b = tc.draw(gs.integers({ minValue: -500, maxValue: 500 }));
  assert.ok(dragOffset(a) >= -20);
  const o = dragOpacity(a);
  assert.ok(o >= 0 && o <= 1);
  if (Math.abs(dragOffset(a)) <= Math.abs(dragOffset(b))) assert.ok(dragOpacity(a) >= dragOpacity(b));
}));

test("a trackpad scroll moves the card only when it is horizontal", () => hegel.test((tc) => {
  const off = tc.draw(gs.integers({ minValue: -20, maxValue: 200 }));
  const d = { x: tc.draw(gs.integers({ minValue: -80, maxValue: 80 })), y: tc.draw(gs.integers({ minValue: -80, maxValue: 80 })) };
  const next = scrollStep(off, d);
  if (Math.abs(d.x) <= Math.abs(d.y)) assert.equal(next, off);
  else assert.equal(next, Math.max(-20, off + d.x));
}));

test("ages read now, then minutes, hours, days", () => hegel.test((tc) => {
  const ms = tc.draw(gs.integers({ minValue: 0, maxValue: 10 * 86400000 }));
  const a = age(ms);
  if (ms < 60000) assert.equal(a, "now");
  else assert.match(a, /^\d+[mhd]$/);
}));

// Herdr's own agent toast, captured live (test/fixtures/toast-plus/agent-done.json): the title decides the chip, as the
// agent's status still reads "working" when the toast arrives.
const captured = JSON.parse(readFileSync(new URL("./fixtures/toast-plus/agent-done.json", import.meta.url), "utf8"));
test("Herdr's captured agent toast reads Done, goes to its terminal, and its body is the place line", () => {
  const { props: p, agent: g } = captured;
  assert.equal(statusOf(p.title, g.status), "done");
  assert.equal(p.action.name, "agent.focus");
  assert.equal(p.action.args.terminal, g.address);
  assert.ok(isPlace(p.body, g.space_name));
  assert.equal(placeLine(p.body, g.space_name, null), p.body);
});

const statusGen = gs.sampledFrom([null, "working", "blocked", "done", "idle"]);
test("a toast's status: 'needs you' titles are blocked, 'finished' titles done, else the agent's blocked or done", () => hegel.test((tc) => {
  const prog = tc.draw(gs.sampledFrom(["Pi", "Claude Code", "codex", "notes"]));
  const tail = tc.draw(gs.sampledFrom([" needs you", " finished", " finished ", "", " is working", " needs your review"]));
  const st = tc.draw(statusGen);
  const out = statusOf(prog + tail, st);
  if (tail === " needs you") assert.equal(out, "blocked");
  else if (tail.trim() === "finished") assert.equal(out, "done");
  else assert.equal(out, st === "blocked" || st === "done" ? st : null);
}));

test("a Needs-you toast goes only once its agent is not blocked, after it was seen blocked or 5 s passed", () => hegel.test((tc) => {
  const st = tc.draw(statusGen), seen = tc.draw(gs.booleans()), ageMs = tc.draw(gs.integers({ minValue: 0, maxValue: 20000 }));
  assert.equal(blockedOver(st, seen, ageMs), st !== "blocked" && (seen || ageMs > 5000));
}));

const PROGS = [
  { key: "pi", name: "Pi", icon: "icons/pi.svg", shell: false },
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", shell: false },
  { key: "codex", name: "Codex", icon: "icons/codex.svg", shell: false },
  { key: "zsh", name: "zsh", icon: "icons/zsh.svg", shell: true },
  { key: "program", name: "program", icon: "icons/program.svg", shell: false },
  { key: "nvim", name: "Neovim", icon: null, shell: false },
];
test("a title that starts with a program's key or name (a whole word) shows that program's logo; shells, the catch-all and iconless ones never", () => hegel.test((tc) => {
  const p = tc.draw(gs.sampledFrom(PROGS));
  const word = tc.draw(gs.sampledFrom([p.key, p.name, p.key.toUpperCase()]));
  const rest = tc.draw(gs.sampledFrom([" finished", " needs you", ": done", "", "s finished", "x"]));
  const title = word + rest;
  const got = programFor(title, PROGS);
  // Reference: every (program, word) pair whose word is a whole-word prefix of the title; the longest word wins.
  const hits = PROGS.filter((q) => q.icon && !q.shell && q.key !== "program")
    .flatMap((q) => [q.key, q.name].map((w) => ({ q, w: w.toLowerCase() })))
    .filter(({ w }) => title.toLowerCase() === w || (title.toLowerCase().startsWith(w) && !/[\p{L}\p{N}]/u.test(title[w.length])))
    .sort((a, b) => b.w.length - a.w.length);
  assert.equal(got, hits[0]?.q ?? null);
  const whole = rest === "" || !/^[\p{L}\p{N}]/u.test(rest);
  if (whole && p.icon && !p.shell && p.key !== "program") assert.equal(got, p);
}));
test("the probe's titles pick pi and claude; an unknown title picks none", () => {
  assert.equal(programFor("pi finished", PROGS)?.key, "pi");
  assert.equal(programFor("claude needs you", PROGS)?.key, "claude");
  assert.equal(programFor("New space failed", PROGS), null);
  assert.equal(programFor("pipeline failed", PROGS), null);
});

test("row 3 ends in ' · <time>' only when a run time is known, never in a bare dot", () => hegel.test((tc) => {
  const space = tc.draw(gs.sampledFrom(["herdr-pi", "Dev", "a very long space name that wraps"]));
  const body = tc.draw(gs.sampledFrom([`${space} / 2`, "something else", "", `${space}/x`]));
  const run = tc.draw(gs.oneOf(gs.just(null), gs.integers({ minValue: 0, maxValue: 3 * 86400000 })));
  const line = placeLine(body, space, run);
  const where = body.startsWith(`${space} / `) ? body : space;
  if (run === null) assert.equal(line, where);
  else assert.match(line, new RegExp(`^${where.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} · (<1m|\\d+[mhd])$`));
  assert.ok(!/·\s*$/.test(line));
}));

// Differential: lib/agent-name.js is spaces-plus's subLabel (the tree's name rule), pulled out; the copy still in
// mods/spaces-plus/main.js must give the same name for every terminal.
const sp = readFileSync(new URL("../mods/spaces-plus/main.js", import.meta.url), "utf8");
const spClean = sp.match(/^const clean = .*$/m)?.[0];
const spSub = sp.match(/^function subLabel\(k, names\) \{[\s\S]*?\n\}$/m)?.[0];
test("lib/agent-name.js names a terminal exactly as the spaces-plus tree does", () => {
  assert.ok(spClean && spSub, "spaces-plus's clean and subLabel are where this test reads them");
  const subLabel = new Function(`${spClean}\n${spSub}\nreturn subLabel;`)();
  hegel.test((tc) => {
    const prog = tc.draw(gs.oneOf(gs.just(null), gs.sampledFrom([{ key: "pi", name: "Pi" }, { key: "claude", name: "Claude Code" }])));
    const k = { address: "t1", program: prog,
      title: tc.draw(gs.oneOf(gs.just(null), gs.sampledFrom(["π - herdr-pi", "[ ! ] fix tests", "✋ review", "~/Dev", "Pi", "pi", "t1", ""]), gs.text({ maxSize: 12 }))),
      name: tc.draw(gs.oneOf(gs.just(null), gs.just("scout"))), template: tc.draw(gs.oneOf(gs.just(null), gs.just("worker"))) };
    const names = new Map(tc.draw(gs.booleans()) ? [["t1", "reviewer-2"]] : []);
    assert.equal(agentLabel(k, names), subLabel(k, names));
  });
});

// The space orb is a file from spaces-plus's mark cache: toast-plus must name it with the same cache key, or the orb
// silently disappears when spaces-plus bumps it (it went v4 -> v6 while toast-plus kept v4).
test("toast-plus names the orb with spaces-plus's current mark cache key", () => {
  const spKey = sp.match(/fnv1a\(JSON\.stringify\(\["(v\d+)", hues, light, w\.id, px\]\)\)/)?.[1];
  const tp = readFileSync(new URL("../mods/toast-plus/main.js", import.meta.url), "utf8");
  const tpKey = tp.match(/^const MARK_KEY = "(v\d+)";/m)?.[1];
  assert.ok(spKey && tpKey, "both cache keys are where this test reads them");
  assert.equal(tpKey, spKey);
});

// Owner 2026-11-26: when the chip already says "Needs you", the title drops those words ("claude needs you" -> "claude").
test("a needs-you title drops the words its chip repeats; other titles stay whole", () => {
  assert.equal(titleBesideChip("claude needs you", "blocked"), "claude");
  assert.equal(titleBesideChip("Claude Code needs you ", "blocked"), "Claude Code");
  assert.equal(titleBesideChip("pi finished", "done"), "pi finished");
  assert.equal(titleBesideChip("New space failed", null), "New space failed");
  assert.equal(titleBesideChip("needs you", "blocked"), "needs you");
});


// Review 2026-11-26 property list (toast-plus items 1-4, 6, 7, 9): the input classes the tests above do not generate.
test("a viewport narrower than the window keeps the card's right edge on W - 12 (the window's x goes negative, no clamp)", () => hegel.test((tc) => {
  const vp = { width: tc.draw(gs.integers({ minValue: 0, maxValue: WIN_W })), height: tc.draw(gs.integers({ minValue: 0, maxValue: 300 })) };
  const at = windowAt(vp, 1);
  assert.equal(at.x + PAD.left + CARD_W, vp.width - 12);
  assert.equal(at.x + WIN_W, vp.width);
}));

test("zero and tiny viewports give a finite frost box that still covers the window", () => hegel.test((tc) => {
  const vp = { width: tc.draw(gs.integers({ minValue: 0, maxValue: 8 })), height: tc.draw(gs.integers({ minValue: 0, maxValue: 8 })) };
  const r = frostRect(vp, tc.draw(gs.integers({ minValue: -50, maxValue: 50 })), tc.draw(gs.integers({ minValue: -50, maxValue: 50 })));
  for (const v of Object.values(r)) assert.ok(Number.isFinite(v), JSON.stringify(r));
  assert.ok(r.width >= vp.width - 1e-9 && r.height >= vp.height - 1e-9);
}));

test("an empty stack has no boxes, no +N and height 0, fanned or not", () => {
  for (const fanned of [false, true]) assert.deepEqual(layoutStack([], fanned), { boxes: [], more: 0, height: 0 });
});

test("a timeout that is not a positive number (0, negative, NaN, a string) falls back to the level's time", () => hegel.test((tc) => {
  const level = tc.draw(gs.sampledFrom(["info", "success", "warning", "error"]));
  const timeout = tc.draw(gs.sampledFrom([0, -1, -30000, Number.NaN, "5000", undefined]));
  assert.equal(dismissAfter({ level, status: null, timeout }), level === "error" || level === "warning" ? 12000 : 8000);
}));

test("a negative age or run time (clock skew) reads now and <1m", () => hegel.test((tc) => {
  const ms = tc.draw(gs.integers({ minValue: -10 * 86400000, maxValue: -1 }));
  assert.equal(age(ms), "now");
  assert.equal(duration(ms), "<1m");
}));

test("'needs you' at the end in any case, with trailing spaces, is blocked; 'needs youth' is not", () => hegel.test((tc) => {
  const words = tc.draw(gs.sampledFrom(["needs you", "Needs You", "NEEDS YOU", "needs youth", "needs yours"]));
  const tail = tc.draw(gs.sampledFrom(["", " ", "  \t"]));
  const out = statusOf(`Pi ${words}${tail}`, null);
  assert.equal(out, words.toLowerCase() === "needs you" ? "blocked" : null);
  if (out === "blocked") assert.equal(titleBesideChip(`Pi ${words}${tail}`, out), "Pi");
}));

test("row 3 never starts or ends with a bare separator, also with no space name", () => hegel.test((tc) => {
  const space = tc.draw(gs.sampledFrom([null, "", "Dev"]));
  const body = tc.draw(gs.sampledFrom(["Dev / 2", "something", "", null]));
  const run = tc.draw(gs.oneOf(gs.just(null), gs.integers({ minValue: 0, maxValue: 3 * 86400000 })));
  const line = placeLine(body, space, run);
  assert.ok(!/^\s*·|·\s*$/.test(line), JSON.stringify(line));
}));
