#!/usr/bin/env python3
"""The frost behind toast-plus cards: the arcs background at half size, blurred (Gaussian radius 28 px at half size)
with grain (sigma 5/255) baked in. Herdr mods cannot blur live content, so the cards draw this image at the
background's own cover mapping. usage: frost_bg.py <src> <out.png>"""
import sys, numpy as np
from PIL import Image, ImageFilter
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS).filter(ImageFilter.GaussianBlur(28))
a = np.asarray(im).astype(np.float32)
a += np.random.default_rng(7).normal(0, 5, a.shape)
Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(out, optimize=True)
