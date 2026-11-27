// toast-plus: the pure rules of DESIGN.md (placement on the gridlines, the frost's cover mapping, deck and fan-out
// geometry, dismiss times, swipe and click). No imports: test/toast-plus.property.test.js runs it under Node.

export const CARD_W = 360;
export const RIGHT = 12; // card right edge = W - 12 (6 inside the pane card's corner)
export const TOP = 60; // card top = y 60
// The window overlay is a little larger than the stack: room for the enter spring (-14) and the shadow.
export const PAD = { left: 24, top: 14, right: RIGHT, bottom: 40 };
export const WIN_W = PAD.left + CARD_W + PAD.right;
// The wallpaper the frost is baked from is drawn "cover" over the whole window; its logical size at 2x.
export const ART = { width: 1920, height: 1080 }; // backgrounds/nebula-4k.png is 3840x2160, so 1920x1080

export const GAP = 6; // fanned list gap
export const FAN_MAX = 5;
export const DECK_BEHIND = 2;
export const DECK_STEP_Y = 10;
export const DECK_STEP_X = 12;

export const CLICK_SLOP = 4; // press and release under 4px of travel is a click
export const SWIPE_OUT = 90; // release past 90px dismisses
export const DRAG_MIN = -20; // no further left than -20

// Units: Herdr reports the viewport, event positions and on_size_change sizes in window px, and places an overlay
// at window px; a mod's own lengths (.w(360), .left(24)) are script px, drawn at settings().zoom window px each. The
// gridlines of DESIGN.md are script px, so at zoom 1.1 the card's right edge is W - 12 * 1.1 window px.

/** The viewport in script px: what the mod's own lengths fill. */
export const scriptViewport = (vp, zoom) => ({ width: vp.width / zoom, height: vp.height / zoom });

/** Top left of the stack's window overlay, in window px, for a viewport in window px at a zoom, so the card lands on
 *  the gridlines x = W - 12, y = 60 (script px) and the overlay's right edge on the window's. */
export function windowAt(vp, zoom) {
  return { x: vp.width - zoom * WIN_W, y: zoom * (TOP - PAD.top) };
}

/** Where the frost image goes inside a card whose top left sits at (cardX, cardY) in window px: the wallpaper's own
 *  cover mapping (centered, scaled to fill), shifted by the card's position so it lines up with the art behind. */
export function frostRect(vp, cardX, cardY) {
  const s = Math.max(vp.width / ART.width, vp.height / ART.height);
  const width = ART.width * s, height = ART.height * s;
  return { left: (vp.width - width) / 2 - cardX, top: (vp.height - height) / 2 - cardY, width, height };
}

/** Each card's box inside the stack (relative to the front card's top left), newest first. heights[i]: measured
 *  height of card i (null before it is measured). Deck: the front card, then up to two behind it 10px lower and 12px
 *  in on both sides, as tall as the front one; older ones hidden. Fanned: a list with 6px gaps, at most 5. */
export function layoutStack(heights, fanned, fallback = 64) {
  const h = (i) => heights[i] ?? fallback;
  const boxes = [];
  let y = 0;
  for (let i = 0; i < heights.length; i++) {
    if (fanned) {
      const shown = i < FAN_MAX;
      boxes.push({ top: shown ? y : y - GAP, left: 0, width: CARD_W, height: null, visible: shown });
      if (shown) y += h(i) + GAP;
    } else {
      const k = Math.min(i, DECK_BEHIND);
      boxes.push({ top: k * DECK_STEP_Y, left: k * DECK_STEP_X, width: CARD_W - 2 * k * DECK_STEP_X,
        height: i === 0 ? null : h(0), visible: i <= DECK_BEHIND });
    }
  }
  const more = fanned ? Math.max(0, heights.length - FAN_MAX) : 0;
  const n = heights.length;
  const height = n === 0 ? 0 : fanned
    ? y - GAP + (more ? GAP + 16 : 0)
    : h(0) + Math.min(n - 1, DECK_BEHIND) * DECK_STEP_Y;
  return { boxes, more, height };
}

/** How long a toast stays, in ms; null: until clicked, dismissed, or the agent stops being blocked. */
export function dismissAfter(item) {
  if (item.status === "blocked") return null;
  if (typeof item.timeout === "number" && item.timeout > 0) return item.timeout;
  return item.level === "error" || item.level === "warning" ? 12000 : 8000;
}

/** What a press-drag-release on a card was. dx, dy: travel from the press. */
export function releaseOf(dx, dy) {
  if (Math.hypot(dx, dy) < CLICK_SLOP) return "click";
  return dragOffset(dx) > SWIPE_OUT ? "dismiss" : "back";
}

/** The card's horizontal offset while dragged: follows the pointer, never left of -20. */
export const dragOffset = (dx) => Math.max(DRAG_MIN, dx);

/** Opacity while dragged: falls with the distance, gone at twice the dismiss threshold. */
export const dragOpacity = (dx) => Math.max(0, 1 - Math.abs(dragOffset(dx)) / (2 * SWIPE_OUT));

/** A trackpad scroll moves the card only when it is horizontal (|dx| > |dy|); fingers right (delta.x > 0, the
 *  content-follows-fingers sign GPUI reports) move it right. Returns the new offset. */
export function scrollStep(offset, delta) {
  if (Math.abs(delta.x) <= Math.abs(delta.y)) return offset;
  return dragOffset(offset + delta.x);
}

/** "now", "1m", "2h", "3d". */
export function age(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** The agent status a toast is about. Herdr's own agent toasts read "<Program> finished" (captured live 2026-11-26:
 *  test/fixtures/toast-plus/agent-done.json) and "<Program> needs you"; when Herdr posts one the agent's own status
 *  may still read "working", so the title decides; else the matched agent's status when it is blocked or done. */
/** The title shown beside the status chip: a blocked toast drops the trailing "needs you" its chip already says
 *  (owner, 2026-11-26); a title that is only those words stays whole. Other titles are unchanged. */
export function titleBesideChip(title, status) {
  const s = String(title ?? "");
  if (status !== "blocked") return s;
  const short = s.replace(/\s*\bneeds you\s*$/i, "");
  return short ? short : s;
}

export function statusOf(title, agentStatus) {
  if (/\bneeds you\s*$/i.test(title ?? "")) return "blocked";
  if (/\bfinished\s*$/i.test(title ?? "")) return "done";
  return agentStatus === "blocked" || agentStatus === "done" ? agentStatus : null;
}

/** A Needs-you toast goes once its agent is no longer blocked: after it was seen blocked, or 5 s after the toast came
 *  (the agent's status can lag the toast). */
export const BLOCKED_GRACE = 5000;
export const blockedOver = (status, seenBlocked, ageMs) => status !== "blocked" && (seenBlocked || ageMs > BLOCKED_GRACE);

/** The program a toast's title starts with ("pi finished", "Claude Code needs you"): its key or its name, case
 *  insensitive, followed by the end or a non-letter; the longest match wins. Programs without an icon, shells and the
 *  catch-all "program" never match. null: none. */
export function programFor(title, programs) {
  const t = (title ?? "").toLowerCase();
  let best = null, len = 0;
  for (const p of programs) {
    if (!p?.icon || p.shell || p.key === "program" || p.key === "shell") continue;
    for (const w of [p.key, p.name]) {
      const k = (w ?? "").toLowerCase();
      if (!k || k.length <= len || !t.startsWith(k)) continue;
      if (t.length > k.length && /[\p{L}\p{N}]/u.test(t[k.length])) continue;
      best = p; len = k.length;
    }
  }
  return best;
}

/** A run time: "<1m", "3m", "2h", "1d". */
export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** Herdr's agent toast body names the place, "<space> / <tab>": row 3 shows it, so row 2 does not repeat it. */
export const isPlace = (body, spaceName) => Boolean(body && spaceName && body.startsWith(`${spaceName} / `));

/** Row 3 after the space orb: where the agent is (Herdr's own body "<space> / <tab>" when it gives one, else the space
 *  name), then " · <run time>" only when Herdr reported one. */
export function placeLine(body, spaceName, runMs) {
  const where = isPlace(body, spaceName) ? body : spaceName ?? "";
  if (typeof runMs !== "number" || runMs < 0) return where;
  // No place known (no space name): the run time alone, not a line that starts with a bare " · ".
  return where ? `${where} · ${duration(runMs)}` : duration(runMs);
}
