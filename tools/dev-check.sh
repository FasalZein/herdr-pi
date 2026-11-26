#!/bin/sh
# Says whether this repo's clones of shipped Herdr mods are still built from the files Herdr ships now, for the parts
# installed: core's agents-plus (a patch of the agents list), and look's spaces-plus, workspace-chrome-plus and pane-plus
# (full clones of spaces, workspace-chrome and pane; spaces-plus's agent rows are ported from the agents list). The
# sha256 of each shipped main.js is recorded at dev:install; look records the agents list too.
set -eu
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
repo=$(cd "$(dirname "$0")/.." && pwd)
shipped=$app/mods/agents/main.js
record=$app/mods/agents-plus/shipped-agents.sha256
clones=$app/data/herdr-pi/shipped.sha256
fail() { printf 'dev:check: %s\n' "$1" >&2; exit 1; }
[ -f "$record" ] || [ -f "$clones" ] ||
  fail "no record of an install at $record (core) or $clones (look): run npm run dev:install"
if [ -f "$record" ]; then
  recorded=$(cat "$record")
  now=$(shasum -a 256 "$shipped" | cut -d ' ' -f 1)
  patch --dry-run -s -F 0 -d "$app/mods/agents" -p1 <"$repo/mods/agents-plus/agents-plus.patch" >/dev/null 2>&1 ||
    fail "agents-plus.patch no longer applies to $shipped (sha256 at dev:install $recorded, now $now): redo its hunks by hand (mods/agents-plus/README.md) and re-check the agent rows spaces-plus ports from it"
  [ "$recorded" = "$now" ] ||
    fail "Herdr's agents list changed since dev:install ($shipped sha256 $recorded, now $now); agents-plus.patch still applies: run npm run dev:install, and re-check the agent rows spaces-plus ports from it"
  printf 'dev:check: agents-plus matches the shipped agents list (sha256 %s)\n' "$now"
fi
if [ -f "$clones" ]; then
  changed=$(cd "$app" && shasum -a 256 -c "$clones" 2>/dev/null | grep -v ': OK$' || true)
  [ -z "$changed" ] ||
    fail "Herdr changed a shipped file a clone comes from since dev:install ($(printf '%s' "$changed" | tr '\n' ' ')): port the change into its clone (mods/spaces -> spaces-plus, workspace-chrome -> workspace-chrome-plus, pane -> pane-plus, agents -> the agent rows of spaces-plus), then run npm run dev:install"
  printf 'dev:check: the shipped files the look clones match their records (%s)\n' "$(cut -d ' ' -f 3 "$clones" | tr '\n' ' ')"
fi
