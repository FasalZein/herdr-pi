# Customizing herdr-pi

Everything here is edited in the repo. Then run the installer again to copy it into Herdr. The installed copies are replaced on every install, so do not edit them.

```sh
sh tools/dev-install.sh look    # after changing the wallpaper, colors or layout
sh tools/dev-install.sh core    # after changing the bridge, the card or agents-plus
```

Herdr reloads mods and layouts live. Pi sessions need `/reload` after a `core` change.

## Change the wallpaper

The wallpaper is `assets/backgrounds/nebula-4k.png` (3840x2160). Toast cards draw a blurred copy of it, `assets/backgrounds/nebula-frost.png` (1920x1080), behind their text. The two must match, so change both together.

1. Pick a 16:9 picture. Keep the middle dark and calm so text stays readable. Put it in `assets/backgrounds/`, for example as `<name>.png`.
2. Make its frost. It needs Python 3 with Pillow and numpy (`python3 -m pip install pillow numpy`):

   ```sh
   python3 tools/frost_bg.py assets/backgrounds/<name>.png assets/backgrounds/<name>-frost.png
   ```

   The tool halves the picture, blurs it and adds grain. Herdr mods cannot blur live content, so the frost is made ahead of time.
3. Name the two files at the top of `tools/dev-install.sh`: the `background=` and `frost=` lines.
4. Set `ART` in `mods/toast-plus/model.js` to the size of the frost image, which is the wallpaper's size divided by two. For a 3840x2160 picture that is `{ width: 1920, height: 1080 }`. If `ART` is wrong, the frost does not line up with the wallpaper behind the card.
5. Run `npm run check`. A test compares `ART` with the PNG sizes that `tools/dev-install.sh` names.
6. Run the installer with the part `look` (see the top of this page).

The installed names stay `backgrounds/herdr-pi-arcs.png` and `backgrounds/herdr-pi-frost.png`. The layout (`"background"` in `layouts/arcs.json`) and toast-plus (`FROST` in `mods/toast-plus/main.js`) read those names.

To generate a new picture instead, use the prompt in [assets/backgrounds/README.md](../assets/backgrounds/README.md) as a start.

`tools/dither_bg.py` is an optional extra. It makes dithered variants of a picture cropped to your window's pixel size.

## Colors and look

- **Glass and borders.** `layouts/arcs.json`. Each card has a `background` gradient (two colors with alpha, for example `#1b1e25cc` to `#0b0c10b8`), a `border`, a `radius` and a `shadow`. The block ids are `sidebar`, `tabs`, `main` (the panes) and `status`. The top-level `colors` object sets `accent` and the other theme colors. Herdr's guide, `~/.config/herdr-app/AGENTS.md`, lists every field.
- **Space orb colors.** The `palette` prop of the `spaces` block in `layouts/arcs.json` maps six palette names (`ansi1` to `ansi6`) to hues. The names are listed in `PALETTE` in `mods/spaces-plus/marks.js`.
- **Orb motion.** `DRIFT`, `SWING` and `RIPPLE` in `mods/spaces-plus/marks.js`. `FLOW` in `mods/spaces-plus/main.js` sets the loop times.
- **Toast colors.** `COPPER` and `ICE` at the top of `mods/toast-plus/main.js` color the card's ring. The tint over the frost is the two `fill(...)` lines in the same file. Sizes and timing are in `mods/toast-plus/model.js`.
- **Pane header.** The lit top edge and the copper to ice focus edge are the `gradient(...)` lines in `mods/pane-plus/main.js`.
- **Why it looks like this.** `mods/spaces-plus/DESIGN.md` and `mods/toast-plus/DESIGN.md` record each choice.

After a change, check the mod loads: `herdr-app check ~/.config/herdr-app/mods/<mod>`. It takes the mod's folder, not its name. Run it on the installed copy. The sources in this repo lack the files that the installer copies in.

## Change the layout

`layouts/arcs.json` is a tree of rows, columns, stacks and blocks. A block shows one mod: `"content": { "mod": "<name>" }`. The blocks in it:

| Block id | Shows |
| --- | --- |
| `brand` | `workspace-chrome-plus`, the top of the sidebar |
| `spaces` | `spaces-plus`, the tree of spaces and agents |
| `sidebar-footer` | `workspace-chrome-plus` with `footer: true` |
| `tabs` | Herdr's `tabs` |
| `main` | the panes, with `pane-plus` as the header |
| `files`, `changes` | Herdr's `files` and `changes`, in a right panel that starts hidden |
| `status` | Herdr's `workspace-status` |

- **Swap a mod.** Change the `mod` name in a block. For [herdr-gitview](https://github.com/ChmaraX/herdr-gitview), set the `changes` block's content to `{ "mod": "gitview", "props": { "replaces": { "mod": "changes" } } }`.
- **Resize.** The sidebar's width (`size`, `px`) is 268, with `min` 86 and `max` 480. The right panel's width is 368.
- **Toasts.** The root `"toast": "toast-plus"` picks the notification mod. Remove it to use Herdr's shipped `toast` mod.
- **A block that names a mod you do not have.** Herdr's guide does not say what happens, so keep every block pointed at an installed mod.

Edit the repo's `layouts/arcs.json`, run the installer with the part `look`, then `herdr-app do layout.switch --name arcs`.

## Subagent sound

Herdr's own sounds (Settings > Alerts) play when a whole agent finishes or needs you. The arcs tree adds one for a subagent: when a pi-subagents run it counted ends (finished, killed, or its Pi gone), it plays `sounds/subagent-done.mp3` in the Herdr app home (`~/.config/herdr-app`), once for runs that end together. The repo ships no sound: copy any MP3 to that path to turn it on, delete it to turn it off.

## Change the key

The installer's `key` part adds `"cmd-shift-a": "mod.open:pi-asks"` under `global` in `keys.json`. The value is built in `tools/install-config.mjs`.

For a different key, skip the `key` part. Add your own line to `~/.config/herdr-app/keys.json`:

```json
"global": { "cmd-alt-a": "mod.open:pi-asks" }
```

Do not run `key` as well: it would add `cmd-shift-a` too.

## Keep only some parts

The installer parts are `core`, `look` and `key`. See the table in the [README](../README.md#the-parts). Install what you want:

```sh
sh tools/dev-install.sh core        # questions, no look
sh tools/dev-install.sh look        # look, no questions
sh tools/dev-install.sh core look   # no key binding
```

To drop one mod from the look, remove its folder under `mods/` in the Herdr home and change the blocks in `layouts/arcs.json` that use it. The next `look` install puts them all back.

## Develop

```sh
npm ci                      # once: TypeScript, oxlint, Hegel, Pi's types, pi-ask
npm run check               # typecheck, lint and all tests. Run before you finish
npm run typecheck           # tsc over lib/ and bridge/
npm run lint                # oxlint
npm test                    # node --test, including the Hegel property tests
npm run dev:check           # are the mods that were copied from Herdr still built from what Herdr ships?
herdr-app check ~/.config/herdr-app/mods/<mod>   # load one installed mod and report problems
```

- The tests that install use a throwaway Herdr home. `test/install/install.test.js` shows how it is faked.
- `tools/e2e-ask.sh` and `tools/e2e-count.sh` drive a running Herdr and Pi. Read them before you run them.
- **When Herdr updates its own mods.** `npm run dev:check` fails when the shipped `agents`, `spaces`, `workspace-chrome` or `pane` changed. Port the change into the matching clone (`agents` into `mods/agents-plus/agents-plus.patch`, see `mods/agents-plus/README.md`; `spaces` into `mods/spaces-plus`; `workspace-chrome` into `mods/workspace-chrome-plus`; `pane` into `mods/pane-plus`). Then install again.
- Mods cannot import files outside their own folder, so the installer copies `lib/` and the pi-ask hook into the mods that need them. Edit the source in `lib/` and `mods/pi-asks`, not the copies.
