# AGENTS.md

herdr-pi: a Pi extension (the bridge) plus Herdr mods that answer pi-ask questions from Herdr's agent rows, and an optional arcs layout. Public repo, MIT.

## Project map

- `bridge/` is the Pi extension. Pi loads it through `package.json` `pi.extensions`, from the clone itself.
- `lib/` holds pure models. The bridge imports them; the installer copies them into the mods, which cannot import outside their folder.
- `mods/` holds the sources. `tools/dev-install.sh` copies them into `$HERDR_APP_HOME`. Never edit the installed copies.
- `mods/spaces-plus`, `pane-plus`, `workspace-chrome-plus` and `agents-plus` are modified copies of Herdr's shipped mods. `npm run dev:check` detects when the shipped files change.

## Commands

| Command | What it does |
| --- | --- |
| `npm run check` | Typecheck, lint and all tests. Run before handoff. |
| `node --import ./test/support/pi-ask-ts.js --test test/<file>` | One test file. The import is required, see below. |

## Traps

- `tools/dev-install.sh` writes the live `~/.config/herdr-app` and `~/.pi/agent`, and overwrites `layouts/arcs.json` there without a backup. Set `HERDR_APP_HOME` and `PI_AGENT_DIR` to temp dirs unless the task is a real install. `test/install/install.test.js` shows the fake home. Run from a linked worktree, it adds the worktree as a second Pi package beside the main clone in `settings.json` `packages`, so new Pi sessions load two bridges: remove that entry afterwards.
- `tools/dev-install.sh` stages every part in a temp dir and runs `install-config.mjs --check` before its first write to the homes. Put a new fallible step in the stage half, so a failure leaves both homes unchanged (tests in `test/install/install.test.js` snapshot them).
- Never write Herdr's shipped layouts (`main`, `terminals`, `win98`): Herdr restores them on every start and moves an edited one to `<name>-edited` (Herdr's guide, "Layouts"). `install-config.mjs` edits the person's own layouts, or clones main to `main-copy` first.
- Herdr commands: `mod.open` takes `{name}`. `space.close` needs `confirmed: true` (`herdr-app do space.close --id <id> --confirmed true`). `herdr-app check` takes the mod's folder path, not its name; its `check passed:` line decides, and the WARN lines about stranded timers that follow it are normal. It writes `gpui-kit.d.ts` and `jsconfig.json` into that folder and cannot resolve the copied-in `lib/` of a source mod: run it on the installed copy under `$HERDR_APP_HOME/mods`, never on `mods/` here.
- When you change the wallpaper: run `tools/frost_bg.py`, update the `background=` and `frost=` lines in `tools/dev-install.sh`, and set `ART` in `mods/toast-plus/model.js` to the frost size. A test in `test/toast-plus.property.test.js` fails when `ART` is wrong.
- Keep the `pi-ask` devDependency a tarball URL. Machines with npm `allow-git=none` refuse a `github:` spec.
- Node does not strip TypeScript types inside `node_modules`. `test/support/pi-ask-ts.js` does it for pi-ask; `npm test` loads it.
- A run-as-script check must compare `realpathSync(process.argv[1])` with `import.meta.filename`. A symlinked temp dir (`/var` on macOS) breaks the plain comparison.
- This repo is public. Reference only mods that Herdr ships or that live here, and put no absolute home paths in tracked files. A new SVG from Lucide or Herdr needs an entry in `THIRD_PARTY_NOTICES.md`.
- When you edit a modified Herdr mod's `main.js` (the four in the project map), keep its first-line "Modified copy" notice. The Apache-2.0 notice depends on it.
