#!/usr/bin/env python3
"""Dithered variants of a background, cropped to the window's device size so 'cover'
draws them 1:1 (dither pixels stay crisp). usage: dither_bg.py <src> <outdir> <W> <H>"""
import sys, numpy as np
from PIL import Image
src, outdir, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert('RGB')
s = max(W / im.width, H / im.height)
im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
x0, y0 = (im.width - W) // 2, (im.height - H) // 2
im = im.crop((x0, y0, x0 + W, y0 + H))
im.save(f'{outdir}/bg-d0.png', optimize=True)
a = np.asarray(im).astype(np.float32) / 255.0

def bayer(n):
    m = np.array([[0]])
    while m.shape[0] < n:
        m = np.block([[4 * m, 4 * m + 2], [4 * m + 3, 4 * m + 1]])
    return (m + 0.5) / m.size

def ordered(a, n, cell, levels):
    ys, xs = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    t = bayer(n)[(ys // cell) % n, (xs // cell) % n][..., None]
    if cell > 1:  # one colour per cell
        small = a[::cell, ::cell]
        a = np.repeat(np.repeat(small, cell, 0), cell, 1)[:a.shape[0], :a.shape[1]]
    q = np.clip(np.floor(a * (levels - 1) + t) / (levels - 1), 0, 1)
    # deep shadows stay smooth black: no screen-door dots where the image is near black
    lum = a.mean(2, keepdims=True)
    k = np.clip((lum - 0.05) / 0.12, 0, 1)
    k = k * k * (3 - 2 * k)
    return a * (1 - k) + q * k

def save(arr, name):
    Image.fromarray((arr * 255).round().astype(np.uint8)).save(f'{outdir}/{name}', optimize=True)

save(ordered(a, 8, 1, 7), 'bg-d1-fine.png')
save(ordered(a, 4, 2, 5), 'bg-d2-pixel.png')
# D3: error diffusion onto a copper / ice / graphite palette, 2-device-px cells
pal = ['#000000', '#08090b', '#121318', '#1d1f25', '#2c2f37', '#454a55', '#6c7380', '#a9b2c0', '#e8eef6',
       '#3a2318', '#7a4329', '#c6754e', '#f0b48a', '#1b2a3d', '#3f6690', '#9cc4ea']
flat = [c for h in pal for c in (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))]
pimg = Image.new('P', (1, 1)); pimg.putpalette(flat + [0] * (768 - len(flat)))
small = im.resize((W // 2, H // 2), Image.LANCZOS)
d3 = small.quantize(palette=pimg, dither=Image.Dither.FLOYDSTEINBERG).convert('RGB').resize((W, H), Image.NEAREST)
d3.save(f'{outdir}/bg-d3-palette.png', optimize=True)
print('ok')
