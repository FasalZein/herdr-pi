# Third-party notices

herdr-pi itself is MIT (see [LICENSE](LICENSE)). It includes the third-party material below.

## Icons

Every SVG under `mods/` was compared with the Lucide icon set (lucide-static 1.81.0 and, for two older shapes, lucide-static 0.344.0 to 0.511.0) and with the mods that Herdr 0.1.18 ships in its app home. The check compared the shape data (`d`, `cx`, `r`, `x1` and so on), not the file text. There are 42 SVG files. File names below are given without ".svg".

### Lucide (31 files): ISC, with MIT for the icons derived from Feather

The path data of these files is identical to the Lucide icon of the same name.

- `mods/toast-plus/icons/`: circle-check, circle-x, info, triangle-alert, x
- `mods/workspace-chrome-plus/`: archive, check, chevron-down, chevron-left, chevron-right, circle-check, clock, folder-plus, folder, git-branch, git-compare, layers, minus, panel-bottom, panel-left, panel-right, pin-off, pin, plus, settings, square-pen, square, terminal, x, file-text, files

file-text and files match Lucide 0.344.0 to 0.511.0. Current Lucide draws them differently.

Lucide's licence file follows. Its second part (MIT, Cole Bemis) covers the icons Lucide derived from Feather. Of the icons above, `check`, `chevron-down`, `chevron-left`, `chevron-right`, `clock`, `info`, `minus`, `plus`, `square`, `terminal` and `x` are on that list.

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Herdr's own icons (11 files): licence not set by this repo

These match no Lucide icon. Their shape data is the same as in files that Herdr ships (`mods/pane/` and `mods/workspace-chrome/` in the Herdr app home, version 0.1.18). They are drawn by hand (16 px or 24 px, stroke 1.3 to 1.5).

- `mods/pane-plus/`: close, split-down, split-right, unzoom, zoom
- `mods/workspace-chrome-plus/`: branch, monitor, search, server, sidebar, spinner

Where Herdr got them is not known. The Herdr app ships a licence file (`Herdr.app/Contents/Resources/LICENSE`) that is the Apache License 2.0 text with no named copyright holder. This repo treats these files like the Herdr mod code below. It cannot confirm that the text covers the shipped mods.

## Herdr mod code (Apache License 2.0, as shipped with Herdr)

These mods are modified copies of mods that the Herdr app ships:

| Here | Copied from Herdr's | What changed |
| --- | --- | --- |
| `mods/spaces-plus/main.js` | `spaces` | aurora marks, the one-tree sidebar, the "?" badge |
| `mods/pane-plus/main.js` | `pane` | glass header |
| `mods/workspace-chrome-plus/main.js` | `workspace-chrome` | brand row and rail |
| `mods/agents-plus/agents-plus.patch` | `agents` | four lines for the "?" badge (the installer applies it to your own copy) |
| `test/fixtures/agents/main.js`, `mod.json` | `agents` (version 0.1.18) | unmodified, a test fixture the patch is tested against (its sha256 is pinned, so it carries no notice comment) |

Each modified `main.js` starts with a comment that says so, as the licence asks for modified files. A copy of the licence text is in [licenses/Herdr-Apache-2.0.txt](licenses/Herdr-Apache-2.0.txt), taken from the Herdr app bundle.

## Wallpaper

`assets/backgrounds/nebula-4k.png` and `assets/backgrounds/nebula-frost.png` were generated from a text prompt with no reference image. See [assets/backgrounds/README.md](assets/backgrounds/README.md).

## Dependencies

`npm ci` installs development tools (TypeScript, oxlint, Hegel, Pi's packages, pi-ask). They are not copied into this repo. Each keeps its own licence in `node_modules`.
