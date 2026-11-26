# Backgrounds

The arcs layout draws `nebula-4k.png` (3840x2160) as its window wallpaper. `nebula-frost.png` (1920x1080) is the same picture at half size, blurred, with a little grain. Toast cards draw it behind their text so they look like frosted glass.

Both pictures were generated from the prompt below. No reference image was used.

## The prompt

```text
A dark, restrained deep-space nebula wallpaper, wide 16:9 landscape. Near-black blue-graphite space (about #0c0d11) with soft drifting clouds of dust and gas in muted teal, dusty violet and a faint warm rose. Very low contrast and low brightness: the brightest areas are gentle glows pushed toward the left and right edges and corners, the centre stays dark, calm and quiet so text and translucent panels on top stay readable. A sparse scatter of tiny faint stars, no bright large stars, no galaxy, no planets. Smooth cinematic astrophotography look, fine detail, soft depth. No text, no logo, no watermark, no border.
```

How the files were made: an image model generated one 1672x941 picture from this prompt. Real-ESRGAN (x4plus) enlarged it, a centre crop made it 16:9, and it was scaled to 3840x2160 with a tiny dither to avoid colour banding. `tools/frost_bg.py` made the frost. The model that produced the picture was not reported back, so this README does not name one.

## Use your own picture

See [docs/customizing.md](../../docs/customizing.md), "Change the wallpaper". Any 16:9 picture works. Keep it dark and quiet in the middle.
