#!/usr/bin/env python3
"""Glyph-less space marks: offline 'shaders' that mix 2-3 theme hues.

render(style, n, seed, hues, light) -> RGBA PNG, n device px square.
hues: three '#rrggbb' theme colors (the space's own first). Colors mix in OKLab
so gradients stay clean (no grey middle). Deterministic from seed.

Portable randomness: every random number is hash32(seed, salt, index) (FNV-1a of the
salt, mixed with the seed and index), and normals come from Box-Muller, so the
spaces-plus mod's JavaScript port (mods/spaces-plus/marks.js) draws the same numbers.
`python3 tools/gen_marks.py --rgba <cases.json>` prints raw RGBA for the differential test.
"""
import sys, os, json
import numpy as np
from PIL import Image

MASK = 0xFFFFFFFF

def fnv1a(text):
    h = 0x811C9DC5
    for b in text.encode("utf-8"):
        h = ((h ^ b) * 0x01000193) & MASK
    return h

def hash32(seed, salt, i):
    # one 32-bit word from (seed, salt, index); a murmur3 finaliser spreads the bits
    h = (fnv1a(salt) ^ ((seed * 0x9E3779B1) & MASK)) & MASK
    h = (h ^ ((i * 0x85EBCA77) & MASK)) & MASK
    h ^= h >> 16; h = (h * 0x85EBCA6B) & MASK
    h ^= h >> 13; h = (h * 0xC2B2AE35) & MASK
    h ^= h >> 16
    return h

class Rng:
    """numpy-Generator-like draws on top of hash32; draw k is index k."""
    def __init__(self, seed, salt): self.seed, self.salt, self.k = seed & MASK, salt, 0
    def _u(self):
        x = (hash32(self.seed, self.salt, self.k) + 0.5) / 4294967296.0; self.k += 1; return x
    def random(self, shape=None):
        if shape is None: return self._u()
        return np.array([self._u() for _ in range(int(np.prod(shape)))]).reshape(shape)
    def uniform(self, lo=0.0, hi=1.0, size=None):
        if size is None: return lo + (hi - lo) * self._u()
        return lo + (hi - lo) * self.random(size)
    def normal(self, mu=0.0, sigma=1.0, shape=None):
        count = int(np.prod(shape))
        out = []
        for _ in range(count):  # Box-Muller, the cosine half only: one normal per two draws
            u1, u2 = self._u(), self._u()
            out.append(np.sqrt(-2.0 * np.log(u1)) * np.cos(2 * np.pi * u2))
        return mu + sigma * np.array(out).reshape(shape)
    def choice(self, a, size=None, replace=True):
        items = list(range(a)) if isinstance(a, int) else list(a)
        if size is None: return items[int(self._u() * len(items))]
        out = []
        for _ in range(size):
            j = int(self._u() * len(items))
            out.append(items[j])
            if not replace: items.pop(j)
        return np.array(out)

def rng(seed, salt):
    return Rng(seed, str(salt))

def uv(n):
    p = (np.arange(n) + 0.5) / n
    return np.meshgrid(p, p)

def value_noise(u, v, freq, seed, salt):
    g = rng(seed, salt).random((freq, freq))
    x, y = u * freq, v * freq
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi
    sx, sy = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf)
    x0, x1, y0, y1 = xi % freq, (xi + 1) % freq, yi % freq, (yi + 1) % freq
    return (g[y0, x0] + (g[y0, x1] - g[y0, x0]) * sx) * (1 - sy) + (g[y1, x0] + (g[y1, x1] - g[y1, x0]) * sx) * sy

def fbm(u, v, seed, salt, octaves=4, base=2):
    out, amp, tot = 0, 1.0, 0
    for o in range(octaves):
        out = out + amp * value_noise(u, v, base * 2 ** o, seed, f"{salt}{o}")
        tot += amp; amp *= 0.5
    return out / tot

# --- color: sRGB <-> OKLab
def hex2rgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0
def lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def unlin(c): return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
def to_lab(rgb): return (np.cbrt(lin(rgb) @ M1.T)) @ M2.T
# Ottosson's published inverses (the JS port uses the same numbers)
M2I = np.array([[1.0, 0.3963377774, 0.2158037573], [1.0, -0.1055613458, -0.0638541728], [1.0, -0.0894841775, -1.2914855480]])
M1I = np.array([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.7076147010]])
def to_rgb(lab):
    lms = (lab @ M2I.T) ** 3
    return np.clip(unlin(lms @ M1I.T), 0, 1)

def mix(labs, weights):
    w = np.stack(weights, -1)
    w = w / np.maximum(w.sum(-1, keepdims=True), 1e-6)
    return np.einsum("hwk,kc->hwc", w, np.stack(labs))

def shift_L(lab, d):
    out = lab.copy(); out[..., 0] = out[..., 0] + d; return out

# --- shapes (signed distance in px, negative inside)
def rrect_sd(n, rfrac):
    p = np.arange(n) + 0.5
    x, y = np.meshgrid(p, p)
    r, h = rfrac * n, n / 2
    qx, qy = np.abs(x - h) - (h - r), np.abs(y - h) - (h - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r

def circle_sd(n, inset=0.0):
    p = np.arange(n) + 0.5
    x, y = np.meshgrid(p, p)
    return np.hypot(x - n / 2, y - n / 2) - (n / 2 - inset * n)

def blob_sd(n, seed):
    # metaballs: 3 seeded circles, iso-surface -> an organic silhouette per space
    u, v = uv(n)
    r = rng(seed, "blob")
    f = np.zeros((n, n))
    for i in range(3):
        cx, cy = 0.5 + r.uniform(-0.17, 0.17, 2)
        rad = r.uniform(0.19, 0.25)
        f += rad ** 2 / ((u - cx) ** 2 + (v - cy) ** 2 + 1e-4)
    # approximate distance in px from the field's gradient
    gy, gx = np.gradient(f)
    g = np.maximum(np.hypot(gx, gy), 1e-4)
    # kept inside the tile's circle so no silhouette is clipped
    sd = np.where(f > 1.6, -n, (1.0 - f) / g)  # deep inside: no false edge near a ball's centre
    return np.maximum(sd, circle_sd(n, 0.03))

def coverage(sd): return np.clip(0.5 - sd, 0, 1)

# --- the color fields
def mesh_field(n, seed, labs):
    u, v = uv(n)
    r = rng(seed, "mesh")
    pts = r.uniform(0.0, 1.0, (3, 2))
    ws = []
    for i in range(3):
        d2 = (u - pts[i, 0]) ** 2 + (v - pts[i, 1]) ** 2
        ws.append(np.exp(-d2 / (0.06 if i else 0.12)) + (0.08 if i == 0 else 0.0) + 1e-4)
    # warp the weights a little so the joins aren't perfect circles
    warp = fbm(u, v, seed, "mw", 3, 2)
    ws[1] = ws[1] * (0.6 + 0.8 * warp)
    return mix(labs, ws)

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

DRIFT = 1.4  # how far the noise field travels over one flow cycle (same as marks.js)
SWING = 1.6  # radians the band direction swings over one flow cycle (same as marks.js)
RIPPLE = 0.09  # amplitude of the light wave along the bands (same as marks.js)

def aurora_field(n, seed, labs, phase=0.0):
    # phase in [0, 1): the field drifts along its flow; 0 and 1 match
    u, v = uv(n)
    ang = 2 * np.pi * phase
    a = rng(seed, "aur").uniform(0, np.pi) + SWING * np.sin(ang)
    q = fbm(u + DRIFT * np.cos(ang), v + DRIFT * np.sin(ang), seed, "q", 2, 2)
    t = (np.cos(a) * u + np.sin(a) * v) + 0.9 * (q - 0.5)
    t = (t - t.min()) / (t.max() - t.min() + 1e-6)
    # own hue holds most of the field; the two accents sit in the far bands
    w1 = smooth(0.58, 0.76, t) * (1 - smooth(0.84, 0.96, t))
    w2 = smooth(0.86, 0.98, t)
    w0 = 1 - np.maximum(w1, w2)
    lab = mix(labs, [w0 + 1e-3, w1 * 0.9 + 1e-3, w2 * 0.8 + 1e-3])
    band = np.sin(9 * t + 5 * q + ang)
    return shift_L(lab, RIPPLE * band)

def swirl_field(n, seed, labs):
    u, v = uv(n)
    r = rng(seed, "sw")
    cx, cy = 0.5 + r.uniform(-0.2, 0.2, 2)
    twist = r.uniform(2.5, 4.0) * r.choice([-1, 1])
    x, y = u - cx, v - cy
    rad = np.hypot(x, y)
    t = (np.arctan2(y, x) / (2 * np.pi) + twist * rad * 0.5 + r.uniform()) % 1.0
    # three hues around the circle, smooth cyclic weights
    ws = [np.exp(-(np.minimum(np.abs(t - c), 1 - np.abs(t - c)) ** 2) / 0.02) + 1e-4 for c in (0.0, 1 / 3, 2 / 3)]
    lab = mix(labs, ws)
    return shift_L(lab, -0.05 * np.clip(rad * 1.5, 0, 1))

def marble_field(n, seed, labs):
    u, v = uv(n)
    q1, q2 = fbm(u, v, seed, "a", 4, 2), fbm(u + 0.4, v + 0.9, seed, "b", 4, 2)
    r = fbm(u + 1.8 * q1, v + 1.8 * q2, seed, "c", 4, 2)
    t = 0.5 + 0.5 * np.sin(8 * r + 2 * u)
    lab = mix(labs, [t ** 2 + 0.05, (1 - t) ** 2 + 0.05, np.exp(-((r - 0.5) ** 2) / 0.01) * 0.6])
    vein = np.exp(-(np.sin(8 * r + 2 * u) ** 2) / 0.02)
    return shift_L(lab, 0.07 * vein)

def light(lab, sd, n, kind, seed):
    u, v = uv(n)
    if kind == "flat":  # gentle top sheen + inner rim
        lab = shift_L(lab, 0.05 * (1 - v) ** 2 - 0.05 * v ** 2)
    elif kind == "sphere":
        x, y = (u - 0.5) * 2, (v - 0.5) * 2
        z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1))
        L = np.array([-0.45, -0.6, 0.66]); L /= np.linalg.norm(L)
        nd = np.clip(x * L[0] + y * L[1] + z * L[2], 0, 1)
        spec = np.clip(nd, 0, 1) ** 24
        lab = shift_L(lab, -0.12 + 0.17 * nd + 0.22 * spec)
    px = n / 36
    rim = np.clip(1 - np.abs(sd + px) / px, 0, 1) * np.clip(1 - v * 1.7, 0, 1)
    return shift_L(lab, 0.06 * rim)

def grain(lab, n, seed, k=0.012):
    g = rng(seed, "g").normal(0, 1, (n, n))
    return shift_L(lab, k * g)

STYLES = {
    # name: (field, shape, lighting)
    "orb": (mesh_field, "rrect", "flat"),
    "aurora": (aurora_field, "rrect", "flat"),
    "swirl": (swirl_field, "rrect", "flat"),
    "bead": (mesh_field, "circle", "sphere"),
    "blob": (mesh_field, "blob", "flat"),
}
RADIUS = 5 / 18

def deepen(lab, light_theme):
    # 'deep': calmer, jewel-tone hues for a dark sidebar (pastels pulled down in
    # lightness, chroma kept); on light themes the inks are already deep.
    if light_theme: return lab
    out = lab.copy(); out[0] = 0.40 + 0.35 * (lab[0] - 0.5); out[1:] *= 0.95
    return out

def lift(lab):
    # 'pastel' on a light theme: its deep inks lifted, so the marks stay calm on paper
    out = lab.copy(); out[0] = 0.80 + 0.25 * (lab[0] - 0.5); out[1:] *= 0.75
    return out

def render(style, n, seed, hues, depth="pastel", light_theme=False, phase=None):
    field, shape, lit = STYLES[style]
    labs = [to_lab(hex2rgb(h)) for h in hues]
    if depth == "deep": labs = [deepen(l, light_theme) for l in labs]
    elif light_theme: labs = [lift(l) for l in labs]
    lab = field(n, seed, labs) if phase is None else field(n, seed, labs, phase)
    sd = {"rrect": lambda: rrect_sd(n, RADIUS), "circle": lambda: circle_sd(n, 0.02), "blob": lambda: blob_sd(n, seed)}[shape]()
    lab = light(lab, sd, n, lit, seed)
    lab = grain(lab, n, seed)
    rgb = to_rgb(lab)
    a = coverage(sd)
    return Image.fromarray(np.dstack([(rgb * 255).round().astype(np.uint8), (a * 255).round().astype(np.uint8)]), "RGBA")

def seed_of(key):
    return fnv1a(key)

def hues_for(key, own, palette, theme):
    # own hue first, then two others picked by the key: same key, same mix
    others = [c for c in palette if c != own]
    r = rng(seed_of(key), "hues")
    picks = r.choice(len(others), 2, replace=False)
    first = own if own.startswith("#") else theme[own]  # "#hex" own colours are allowed
    return [first, theme[others[picks[0]]], theme[others[picks[1]]]]

def mark_rgba(key, own, theme, phase):
    # the spaces-plus mark: aurora, pastel, 36 device px, seeded by the space id
    palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"]
    img = render("aurora", 36, seed_of(key), hues_for(key, own, palette, theme), "pastel", theme.get("light", False), phase)
    return img.tobytes()

if __name__ == "__main__":
    if sys.argv[1] == "--rgba":  # [{id, color, theme:{ansiN.., light?}, frame}] -> one hex line per case
        for c in json.load(open(sys.argv[2])):
            print(mark_rgba(c["id"], c["color"], c["theme"], c["frame"] / 3).hex())
        sys.exit(0)
    spec = json.load(open(sys.argv[1]))  # {out, sizes, themes:{name:{ansiN..}}, spaces:[{name,color}], styles?}
    palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"]
    count = 0
    if spec.get("frames"):  # motion frames for one style: <style>-<key>-f<i>@n.png
        st, k = spec["styles"][0], spec["frames"]
        for tname, theme in spec["themes"].items():
            for sp in spec["spaces"]:
                hues = hues_for(sp.get("id", sp["name"]), sp["color"], palette, theme)
                for i in range(k):
                    for n in spec["sizes"]:
                        p = os.path.join(spec["out"], tname, f"{st}-{sp['key']}-f{i}@{n}.png")
                        os.makedirs(os.path.dirname(p), exist_ok=True)
                        render(st, n, seed_of(sp.get("id", sp["name"])), hues, "pastel", theme.get("light", False), i / k).save(p, optimize=True)
                        count += 1
        print("wrote", count); sys.exit(0)
    for tname, theme in spec["themes"].items():
        for st in spec.get("styles", list(STYLES)):
            for sp in spec["spaces"]:
                hues = hues_for(sp.get("id", sp["name"]), sp["color"], palette, theme)
                for depth in ("pastel", "deep"):
                    for n in spec["sizes"]:
                        p = os.path.join(spec["out"], tname, f"{st}-{depth}-{sp['key']}@{n}.png")
                        os.makedirs(os.path.dirname(p), exist_ok=True)
                        render(st, n, seed_of(sp.get("id", sp["name"])), hues, depth, theme.get("light", False)).save(p, optimize=True)
                        count += 1
    print("wrote", count)
