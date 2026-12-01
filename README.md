# herdr-pi

Pi tools for [Herdr](https://herdr.dev), a native app for running coding agents. [Pi](https://pi.dev) is the coding agent. Herdr is where it runs.

<!-- TODO: add a screenshot of the arcs look, taken in a live Herdr window. -->

There are two optional things in this repo:

- **Answer Pi's questions from Herdr.** When an agent asks you something with pi-ask's `ask_user`, its row in Herdr shows a "?". Click it and the question opens as a card. Pick your answer there. Pi gets it as if you had typed it in the terminal.
- **The arcs look.** A dark glass layout for the Herdr window: one sidebar tree of spaces and agents, animated space orbs, a count of running subagents, frosted toasts, and a pane header.

Each part installs on its own. You can take the questions and skip the look, or the other way round.

## The parts

| Part | What you get |
| --- | --- |
| `core` | The bridge (a Pi extension that writes Pi's state to a folder Herdr can read), the question card (`pi-asks`), and `agents-plus` (Herdr's agent list with the "?"). |
| `look` | The arcs layout and its mods: `spaces-plus`, `toast-plus`, `pane-plus`, `workspace-chrome-plus`, and the wallpaper. The look shows "?" and subagent counts only if `core` is installed too. |
| `key` | The key `cmd-shift-a`, which opens the newest question. It needs `core`. |

Sound when a subagent finishes: the look plays `~/.config/herdr-app/sounds/subagent-done.mp3` if you put an MP3 there, and nothing otherwise ([docs/customizing.md](docs/customizing.md) "Subagent sound").

## Requirements

- macOS. This is the only system it has been run on.
- The Herdr app, version 0.1.18. The clones of Herdr's own mods in this repo come from that version. Run it once first, so its shipped mods exist in `~/.config/herdr-app/mods`. On another Herdr version the `agents-plus` patch may not apply: then `core` stops before it writes anything, and `look` alone still installs.
- `rsync`, `patch` and `shasum`. macOS has them.
- Node 24 for the installer's helper scripts and the checks. The repo is tested with 24.22.
- Pi. The bridge is built and tested against Pi 1.6.1 (`@earendil-works/pi-coding-agent` in `package.json`). Other versions are untested.
- For the "?" cards: [pi-ask](https://github.com/FasalZein/pi-ask) 1.2.0. Install it into Pi with this command. pi-ask needs Pi 0.99.0 or newer.

  ```sh
  pi install git:github.com/FasalZein/pi-ask@v1.2.0
  ```

- For subagent rows and the running count: [edxeth/pi-subagents](https://github.com/edxeth/pi-subagents) 2.9.x (tested with 2.9.2), or its fork [FasalZein/pi-subagents](https://github.com/FasalZein/pi-subagents). The bridge also reads one message shape that only the fork sends, on its `feat/context-rework` branch: several run ends grouped into one `subagent_result` message (`details.results`). The npm package that is also called `pi-subagents` is a different project and does not work here.

## What the bridge reads from pi-subagents

The bridge reads only what pi-subagents already puts into a Pi session:

- The results of its `subagent` and `subagent_resume` tools when they report `status: "started"`. These say which runs started.
- The `subagent_result` and `subagent_ping` messages. These say which runs ended or closed.
- The environment variables `PI_SUBAGENT_NAME` and `PI_SUBAGENT_PARENT_SESSION` in a child Pi. They give the child's name and its parent.

From pi-subagents, nothing else is read. The bridge also replays its own saved entries, and the entries of a `child-ledger` extension if you have one. Without pi-subagents, everything still works except subagent rows and the count chip. The details are in [ARCHITECTURE.md](ARCHITECTURE.md), "Subagent runs".

## Install

```sh
git clone https://github.com/FasalZein/herdr-pi.git
cd herdr-pi
sh tools/dev-install.sh          # everything, same as "all"
sh tools/dev-install.sh core     # questions only
sh tools/dev-install.sh look     # the look only
sh tools/dev-install.sh core key # parts combine
```

Then:

1. Keep the clone where it is. Pi loads the bridge from it.
2. Restart your Pi sessions, or run `/reload` in them.
3. For the questions without the look: if the installer printed "created as a clone of main", switch Herdr to the layout "main-copy": `herdr-app do layout.switch --name main-copy`. That layout is Herdr's main with the "?" in the agents list (see below why it is a copy).
4. For the look, switch Herdr to the layout "arcs": run `herdr-app do layout.switch --name arcs`, or press your `layout.switch` key until you get there.

`npm ci` is not needed to use it. It is for developing. See [docs/customizing.md](docs/customizing.md).

Two environment variables pick other homes: `HERDR_APP_HOME` (default `~/.config/herdr-app`) and `PI_AGENT_DIR` (default `~/.pi/agent`).

## What the installer changes

It prepares everything first: it patches and copies the mods into a temp folder, checks that Herdr's shipped mods are there, and computes every config change. Only when all of that worked does it copy into the Herdr home and write the configs. So a failure (the patch does not apply, a shipped mod is missing, the key is taken, the Pi folder does not exist) leaves everything as it was, and prints one line that says what to do.

Before it edits a config file, it saves a copy next to it as `<file>.bak-herdr-pi-<date>`. That is one backup per file per day.

| Part | What it writes |
| --- | --- |
| `core` | `mods/pi-asks` and `mods/agents-plus` in the Herdr home. In each layout of yours that has an agents block (not `arcs`), that block switches from `agents` to `agents-plus`. If none of your layouts has one, it first creates `layouts/main-copy.json`, a copy of Herdr's `main` layout, as Herdr's own "Duplicate layout" does. In Pi's `settings.json`, this clone is added to `packages` (the file is created if missing; the Pi folder must exist). |
| `look` | `mods/spaces-plus`, `toast-plus`, `pane-plus`, `workspace-chrome-plus`. `layouts/arcs.json`. `backgrounds/herdr-pi-arcs.png` and `backgrounds/herdr-pi-frost.png`. `data/herdr-pi/shipped.sha256`. No config file is edited. |
| `key` | `cmd-shift-a` in `keys.json`. It refuses if that key already does something else. |

Two things to know:

- Each mod folder it writes is replaced as a whole. Do not edit the installed copies. Edit the repo and install again.
- `layouts/arcs.json` is overwritten on every install, without a backup. Your edits to the installed file are lost.
- Herdr's own layouts (`main`, `terminals`, `win98`) are never edited. Herdr replaces them on every start, and an edited one is moved aside as `<name>-edited` (Herdr's guide, `~/.config/herdr-app/AGENTS.md`, "Layouts"). That is why `core` puts the "?" into a copy of `main`. Herdr never updates copies, so after a Herdr update `main-copy` keeps the old `main`. To refresh it, delete `layouts/main-copy.json` and install `core` again.

The bridge also keeps files in `~/.local/state/herdr-pi` (or `$HERDR_PI_STATE`). That folder is the only link between Pi and Herdr.

## Update

```sh
git pull
sh tools/dev-install.sh <the parts you use>
npm run dev:check      # needs only sh, no npm ci
```

Then `/reload` in your Pi sessions. `npm run dev:check` tells you when a Herdr update changed one of the mods that this repo copies. If it does, port the change (see [docs/customizing.md](docs/customizing.md)).

## Uninstall

There is no uninstall script. Undo it by hand. Paths are under `~/.config/herdr-app` unless `HERDR_APP_HOME` is set.

1. Switch Herdr to a layout other than arcs.
2. Delete these folders: `mods/pi-asks`, `mods/agents-plus`, `mods/spaces-plus`, `mods/toast-plus`, `mods/pane-plus`, `mods/workspace-chrome-plus`, `data/herdr-pi`, `data/spaces-plus`.
3. Delete these files: `layouts/arcs.json`, `backgrounds/herdr-pi-arcs.png`, `backgrounds/herdr-pi-frost.png` (and `layouts/arcs.png` if an older install left it).
4. If the installer created `layouts/main-copy.json` ("created as a clone of main"), delete it. In your other layouts, set the agents block's `"mod": "agents-plus"` back to `"agents"`.
5. In `keys.json`, remove the line `"cmd-shift-a": "mod.open:pi-asks"`.
6. In `~/.pi/agent/settings.json`, remove this clone from `packages`. Then run `/reload` in Pi.
7. Optional: delete `~/.local/state/herdr-pi`.

Or restore a `<file>.bak-herdr-pi-<date>` backup, if nothing else changed that file since.

## Known gaps

- Headless Pi subagents (print mode) cannot raise pi-ask questions.
- Background subagents get no row in the sidebar, on purpose: Herdr cannot open them. Their questions show on the nearest parent's row.
- A subagent that is killed without reporting stops counting after its record dies, or after 30 seconds if it never wrote one.
- The mouse right-click on agent rows and the click on "?" were tested through the commands behind them, not with a real mouse.
- The arcs layout was loaded in a live Herdr 0.1.18 window with no errors, but a real question card and real toasts were not tried in it. If a block looks wrong, open an issue.
- The arcs layout has no preview image yet, so Herdr's settings show it as a plain frame.
- Only Herdr 0.1.18 and macOS have been tried.

## Optional extra: gitview

[herdr-gitview](https://github.com/ChmaraX/herdr-gitview) is a separate project. It can replace the Changes panel in the arcs layout. Install it by its own README. Then in `layouts/arcs.json`, change the `changes` block's content to:

```json
{ "mod": "gitview", "props": { "replaces": { "mod": "changes" } } }
```

Install again to copy the layout (see "What the installer changes"). Or edit `layouts/arcs.json` in the Herdr home, but the next install overwrites it.

## Use it as a reference

You don't have to install any of it. To borrow an idea for your own setup, start here:

| To see how to... | Read |
| --- | --- |
| Get Pi's state into Herdr (a Pi extension writes files, a Herdr mod reads them) | `bridge/index.ts`, `bridge/session-store.ts`, [ARCHITECTURE.md](ARCHITECTURE.md) "The bridge seam" |
| Answer an agent's question from outside its terminal | `bridge/asks.ts`, `mods/pi-asks/` |
| Follow pi-subagents runs (start, end, resume) | `lib/subagent-runs.js`, `bridge/subagents.ts` |
| Change a Herdr mod with a small patch instead of a full copy | `mods/agents-plus/` |
| Copy a Herdr mod fully and notice when Herdr changes the original | `mods/spaces-plus/`, `tools/dev-check.sh` |
| Build your own layout | `layouts/arcs.json`, [docs/customizing.md](docs/customizing.md) "Change the layout" |
| Draw generated, animated icons | `mods/spaces-plus/marks.js`, [mods/spaces-plus/DESIGN.md](mods/spaces-plus/DESIGN.md) |
| Replace Herdr's notifications | `mods/toast-plus/`, [mods/toast-plus/DESIGN.md](mods/toast-plus/DESIGN.md) |
| Install into Herdr and Pi safely (prepare and check everything, back up, then write) | `tools/dev-install.sh`, `tools/install-config.mjs` |
| Test pure logic with property tests | `test/*.property.test.js` ([Hegel](https://github.com/hegeldev)) |

## More

- [docs/customizing.md](docs/customizing.md): change the wallpaper, colors, layout and key, keep only some parts, develop.
- [ARCHITECTURE.md](ARCHITECTURE.md): how it works.
- [GLOSSARY.md](GLOSSARY.md): the terms.
- [assets/backgrounds/README.md](assets/backgrounds/README.md): the wallpaper prompt.
- [LICENSE](LICENSE): MIT.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): icons (Lucide, Herdr) and Herdr mod code.
