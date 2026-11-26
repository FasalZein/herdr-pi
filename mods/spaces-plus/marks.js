// Aurora marks: the JavaScript port of tools/gen_marks.py's "aurora" style (pastel depth,
// "flat" light, grain, rounded-square coverage). No imports: the differential test runs it
// in Node against the Python reference (test/spaces-plus-marks.test.js, ±2/255 per channel).

const MASK = 0x100000000;

function utf8(text) {
  const out = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (const b of utf8(text)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h >>> 0;
}

export function hash32(seed, salt, i) {
  let h = (fnv1a(salt) ^ Math.imul(seed >>> 0, 0x9e3779b1)) >>> 0;
  h = (h ^ Math.imul(i >>> 0, 0x85ebca77)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

// Draw k of (seed, salt), in (0, 1).
const unit = (seed, salt, k) => (hash32(seed, salt, k) + 0.5) / MASK;

export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export const seedOf = (key) => fnv1a(key);

// The space's own hue first, then two other palette hues picked by its id.
export function huesFor(id, own, theme) {
  const items = PALETTE.filter((c) => c !== own);
  const seed = seedOf(id);
  const a = items.splice(Math.floor(unit(seed, "hues", 0) * items.length), 1)[0];
  const b = items[Math.floor(unit(seed, "hues", 1) * items.length)];
  return [own.startsWith("#") ? own : theme[own], theme[a], theme[b]];
}

// --- colour: sRGB <-> OKLab
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const unlin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055);
const M1 = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]];
const M2 = [[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]];
const M2I = [[1.0, 0.3963377774, 0.2158037573], [1.0, -0.1055613458, -0.0638541728], [1.0, -0.0894841775, -1.2914855480]];
const M1I = [[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.7076147010]];
const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const toLab = (rgb) => mul(M2, mul(M1, rgb.map(lin)).map(Math.cbrt));
const toRgb = (lab) => mul(M1I, mul(M2I, lab).map((x) => x * x * x)).map((c) => Math.min(1, Math.max(0, unlin(c))));
export const lightness = (hex) => toLab(hex2rgb(hex))[0];
// Pastel on a light theme: its deep inks lifted.
const lift = ([L, a, b]) => [0.8 + 0.25 * (L - 0.5), a * 0.75, b * 0.75];

const pmod = (a, m) => ((a % m) + m) % m;
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function valueNoise(seed, salt, freq) {
  const g = Array.from({ length: freq * freq }, (_, k) => unit(seed, salt, k));
  return (x0, y0) => {
    const x = x0 * freq, y = y0 * freq;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const a = pmod(xi, freq), b = pmod(xi + 1, freq), c = pmod(yi, freq), d = pmod(yi + 1, freq);
    const at = (r, q) => g[r * freq + q];
    return (at(c, a) + (at(c, b) - at(c, a)) * sx) * (1 - sy) + (at(d, a) + (at(d, b) - at(d, a)) * sx) * sy;
  };
}

function fbm(seed, salt, octaves, base) {
  const layers = Array.from({ length: octaves }, (_, o) => valueNoise(seed, salt + o, base * 2 ** o));
  return (u, v) => {
    let out = 0, amp = 1, tot = 0;
    for (const f of layers) { out += amp * f(u, v); tot += amp; amp *= 0.5; }
    return out / tot;
  };
}

const RADIUS = 5 / 18;
// How far the noise field travels over one flow cycle: large enough that the frames read as motion at 18px.
const DRIFT = 1.4; // toast/orbs round 2 (R1 Ripple)
const SWING = 1.6; // radians the band direction swings over one flow cycle
// Amplitude of the light wave along the bands: keeps every frame different when the band leaves a small mark.
const RIPPLE = 0.09;

/** RGBA bytes (n*n*4, row-major) of a space's mark. hues: three "#rrggbb"; phase in [0, 1). */
export function renderMark(n, seed, hues, lightTheme, phase) {
  const labs = hues.map((h) => toLab(hex2rgb(h))).map((l) => (lightTheme ? lift(l) : l));
  const N = n * n;
  const U = new Float64Array(N), V = new Float64Array(N), T = new Float64Array(N), Q = new Float64Array(N);
  const ang = 2 * Math.PI * phase;
  // the bands also swing with the phase, so neighbouring frames differ enough to read as flow at 18 px
  const a = Math.PI * unit(seed, "aur", 0) + SWING * Math.sin(ang);
  const q = fbm(seed, "q", 2, 2);
  let tmin = Infinity, tmax = -Infinity;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x, u = (x + 0.5) / n, v = (y + 0.5) / n;
    U[k] = u; V[k] = v;
    Q[k] = q(u + DRIFT * Math.cos(ang), v + DRIFT * Math.sin(ang));
    T[k] = Math.cos(a) * u + Math.sin(a) * v + 0.9 * (Q[k] - 0.5);
    tmin = Math.min(tmin, T[k]); tmax = Math.max(tmax, T[k]);
  }
  const out = new Uint8Array(N * 4);
  const r = RADIUS * n, h = n / 2, px = n / 36;
  for (let k = 0; k < N; k++) {
    const t = (T[k] - tmin) / (tmax - tmin + 1e-6);
    const w1 = smooth(0.58, 0.76, t) * (1 - smooth(0.84, 0.96, t));
    const w2 = smooth(0.86, 0.98, t);
    const w = [1 - Math.max(w1, w2) + 1e-3, w1 * 0.9 + 1e-3, w2 * 0.8 + 1e-3];
    const s = Math.max(w[0] + w[1] + w[2], 1e-6);
    const lab = [0, 1, 2].map((c) => (w[0] * labs[0][c] + w[1] * labs[1][c] + w[2] * labs[2][c]) / s);
    lab[0] += RIPPLE * Math.sin(9 * t + 5 * Q[k] + ang);
    const u = U[k], v = V[k];
    // light "flat": top sheen, bottom shade, then a 1-device-px rim along the top
    lab[0] += 0.05 * (1 - v) ** 2 - 0.05 * v ** 2;
    const qx = Math.abs(u * n - h) - (h - r), qy = Math.abs(v * n - h) - (h - r);
    const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    const rim = Math.min(1, Math.max(0, 1 - Math.abs(sd + px) / px)) * Math.min(1, Math.max(0, 1 - v * 1.7));
    lab[0] += 0.06 * rim;
    // grain: Box-Muller, draws 2k and 2k+1
    const u1 = unit(seed, "g", 2 * k), u2 = unit(seed, "g", 2 * k + 1);
    lab[0] += 0.012 * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const rgb = toRgb(lab);
    out[k * 4] = Math.round(rgb[0] * 255);
    out[k * 4 + 1] = Math.round(rgb[1] * 255);
    out[k * 4 + 2] = Math.round(rgb[2] * 255);
    out[k * 4 + 3] = Math.round(Math.min(1, Math.max(0, 0.5 - sd)) * 255);
  }
  return out;
}

const hex2 = (b) => b.toString(16).padStart(2, "0");

/** The mark as an SVG of one crisp rect per device pixel (transparent ones left out). */
export function markSvg(rgba, n) {
  const rects = [];
  for (let k = 0; k < n * n; k++) {
    const alpha = rgba[k * 4 + 3];
    if (!alpha) continue;
    const fill = "#" + hex2(rgba[k * 4]) + hex2(rgba[k * 4 + 1]) + hex2(rgba[k * 4 + 2]);
    const op = alpha === 255 ? "" : ` fill-opacity="${(alpha / 255).toFixed(3)}"`;
    rects.push(`<rect x="${k % n}" y="${Math.floor(k / n)}" width="1" height="1" fill="${fill}"${op}/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">${rects.join("")}</svg>\n`;
}
