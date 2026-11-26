#!/bin/sh
# Installs herdr-pi into a Herdr app home (HERDR_APP_HOME, default ~/.config/herdr-app) and a Pi agent dir
# (PI_AGENT_DIR, default ~/.pi/agent), in parts. Each part is optional; with no argument, all of them:
#   core  the bridge (this repo as a Pi package), the pi-asks card and agents-plus (Herdr's agents list with the "?";
#         the agents block of each layout of yours switches to it; with none, main is cloned to main-copy for it)
#   look  the arcs layout: spaces-plus, toast-plus, pane-plus, workspace-chrome-plus, layouts/arcs.json and its background
#   key   cmd-shift-a opens the newest pending question (needs core's pi-asks card)
#   all   core, look and key
# Usage: sh tools/dev-install.sh [core] [look] [key] [all]
# Mods cannot import outside their folder at run time, so lib/ and the pi-ask hook's import closure are copied in.
# Config files it edits are backed up once per day first (tools/install-config.mjs).
# Order: stage every part in a temp dir and check every config change first, then copy and write. A failed check
# (patch, shipped mods, key clash, Pi agent dir) leaves both homes as they were.
set -eu
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
pi=${PI_AGENT_DIR:-$HOME/.pi/agent}
repo=$(cd "$(dirname "$0")/.." && pwd)
skip="--exclude test/ --exclude .hegel/ --exclude .DS_Store --exclude gpui-kit.d.ts --exclude herdr.d.ts --exclude jsconfig.json"

# The arcs wallpaper and its frost (tools/frost_bg.py), files in assets/backgrounds/. To swap the wallpaper, change these
# two names (and ART in mods/toast-plus/model.js to its size / 2). They are installed under fixed names, which
# layouts/arcs.json ("background") and toast-plus (FROST) read.
background=nebula-4k.png
frost=nebula-frost.png

parts=${*:-all}
for p in $parts; do
  case $p in core|look|key|all) ;; *) printf 'dev-install: unknown part %s (core, look, key, all)\n' "$p" >&2; exit 2 ;; esac
done
want() { case " $parts " in *" all "*|*" $1 "*) return 0 ;; esac; return 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Copies a staged mod folder over the installed one (--delete: the installed folder holds exactly the staged files).
put() {
  mkdir -p "$app/mods/$1"
  rsync -a --delete $skip "$work/$1/" "$app/mods/$1/"
}

# pi-asks staged with lib/ beside it: the installed card in core, and the source of the hook's closure for any part.
mkdir -p "$work/pi-asks"
rsync -a $skip "$repo/mods/pi-asks/" "$work/pi-asks/"
rsync -a "$repo/lib/" "$work/pi-asks/lib/"

# The pi-ask hook's import closure (agents-hook.js and what it imports), copied into a staged mod's pi-asks/.
hook_into() {
  closure=$(node "$repo/tools/import-closure.mjs" "$work/pi-asks" agents-hook.js)
  printf '%s\n' "$closure" | while IFS= read -r file; do
    mkdir -p "$1/pi-asks/$(dirname "$file")"
    cp "$work/pi-asks/$file" "$1/pi-asks/$file"
  done
}

# --- Stage: nothing below writes to $app or $pi until "Install".

if want core; then
  # agents-plus: the shipped agents list, patched, with only the injected import's closure.
  shipped=$app/mods/agents
  [ -f "$shipped/main.js" ] || { printf 'dev-install: no shipped agents list at %s/main.js (is Herdr installed in %s?)\n' "$shipped" "$app" >&2; exit 1; }
  mkdir -p "$work/agents-plus"
  cp -R "$shipped/." "$work/agents-plus/"
  find "$work/agents-plus" -name .DS_Store -delete
  patch -s -F 0 -d "$work/agents-plus" -p1 <"$repo/mods/agents-plus/agents-plus.patch" >/dev/null 2>&1 ||
    { printf 'dev-install: agents-plus.patch does not apply to %s (another Herdr version?): nothing was installed; redo its hunks by hand (mods/agents-plus/README.md). The look alone still installs: sh tools/dev-install.sh look\n' "$shipped/main.js" >&2; exit 1; }
  rm -f "$work/agents-plus/main.js.orig"
  shasum -a 256 "$shipped/main.js" | cut -d ' ' -f 1 >"$work/agents-plus/shipped-agents.sha256"
  node "$repo/tools/merge-mod-json.mjs" "$shipped/mod.json" "$repo/mods/agents-plus/mod.add.json" "$work/agents-plus/mod.json"
  hook_into "$work/agents-plus"
fi

if want look; then
  # The shipped files the clones come from: spaces-plus, workspace-chrome-plus and pane-plus are clones of spaces,
  # workspace-chrome and pane, and spaces-plus's agent rows are ported from the agents list. Their sha256 at this
  # install, which dev-check compares (a change means: re-port it into the clone).
  (cd "$app" && shasum -a 256 mods/spaces/main.js mods/workspace-chrome/main.js mods/pane/main.js mods/agents/main.js 2>/dev/null) >"$work/shipped.sha256" ||
    { printf 'dev-install: a shipped mod a clone comes from is missing under %s/mods (spaces, workspace-chrome, pane, agents; is Herdr 0.1.18 installed there?): nothing was installed\n' "$app" >&2; exit 1; }

  # spaces-plus: a full mod folder (a clone of Herdr's spaces with many changes) plus the hook's closure: its tree
  # draws the pi-ask "?" on agent rows. Its mark cache lives in $app/data/spaces-plus/marks, outside the mod folder.
  mkdir -p "$work/spaces-plus"
  rsync -a $skip --exclude DESIGN.md "$repo/mods/spaces-plus/" "$work/spaces-plus/"
  hook_into "$work/spaces-plus"

  # pane-plus and workspace-chrome-plus: clones of Herdr's pane header and sidebar chrome, full folders.
  for m in pane-plus workspace-chrome-plus; do
    mkdir -p "$work/$m"
    rsync -a $skip "$repo/mods/$m/" "$work/$m/"
  done

  # toast-plus: the arcs layout's notifications, with spaces-plus's marks.js (the space orb, read from its cache)
  # and the bridge-record reader with lib/ (the tree's name rule; subagent names, terminalNames).
  mkdir -p "$work/toast-plus/pi-asks"
  rsync -a $skip --exclude DESIGN.md "$repo/mods/toast-plus/" "$work/toast-plus/"
  cp "$repo/mods/spaces-plus/marks.js" "$work/toast-plus/marks.js"
  cp "$work/pi-asks/state.js" "$work/toast-plus/pi-asks/state.js"
  rsync -a "$repo/lib/" "$work/toast-plus/pi-asks/lib/"
fi

configs=
for p in core key; do want "$p" && configs="$configs $p"; done
# Every config change computed and checked (key clash, Pi agent dir), nothing written.
# shellcheck disable=SC2086 # one word per part
[ -z "$configs" ] || node "$repo/tools/install-config.mjs" --check "$app" "$pi" "$repo" $configs || exit 1

# --- Install: copy the staged parts, then write the config changes.

if want core; then
  put pi-asks
  put agents-plus
fi

if want look; then
  for m in spaces-plus pane-plus workspace-chrome-plus toast-plus; do put "$m"; done
  mkdir -p "$app/data/herdr-pi"
  cp "$work/shipped.sha256" "$app/data/herdr-pi/shipped.sha256"

  # The arcs window look: a layout of its own (other layouts stay as they are) and its background. The repo's
  # arcs.json is the source: edits made to the installed file are replaced here.
  mkdir -p "$app/backgrounds" "$app/layouts"
  cp "$repo/assets/backgrounds/$background" "$app/backgrounds/herdr-pi-arcs.png"
  cp "$repo/assets/backgrounds/$frost" "$app/backgrounds/herdr-pi-frost.png"
  cp "$repo/layouts/arcs.json" "$app/layouts/"
fi

# shellcheck disable=SC2086 # one word per part
[ -z "$configs" ] || node "$repo/tools/install-config.mjs" "$app" "$pi" "$repo" $configs
if want core; then
  echo "dev-install: done ($parts). Restart Pi sessions (or /reload) to load the bridge."
else
  echo "dev-install: done ($parts)."
fi
