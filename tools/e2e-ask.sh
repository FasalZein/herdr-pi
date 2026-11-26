#!/bin/sh
# E2E flow for one pi-ask round trip through the bridge (ARCHITECTURE.md "The bridge seam"), in the running Herdr window
# with the bridge installed (npm run dev:install). Shots go to $1.
# Steps: a fresh Pi asks one single-choice question -> its record lists the ask -> the pi-asks card opens (mod.open) ->
# pi-asks.answer-recommended writes the answer (<id>.json.tmp, then mv) -> the bridge submits it, pi-ask accepts
# (ok result on the record) and the ask clears.
set -eu
out=${1:-${TMPDIR:-/tmp}/herdr-pi-e2e/ask}
mkdir -p "$out" /tmp/ask-e2e
state=${HERDR_PI_STATE:-$HOME/.local/state/herdr-pi}/sessions
task="Call the ask_user tool once with one single-choice question id color, label Color, options red (recommended) and blue. Do not ask anything else first. After the answer, reply just the chosen value."
term=$(herdr-app do space.new "$(node -e 'console.log(JSON.stringify({name:"ask-e2e",folder:"/tmp/ask-e2e",argv:["pi"],task:process.argv[1]}))' "$task")" |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).terminal))')
# Prints "<asks> <ok results>" of this terminal's records.
probe() { node -e '
const fs=require("fs"),[dir,t]=process.argv.slice(1);let a=0,ok=0;
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith(".json"))){try{const r=JSON.parse(fs.readFileSync(dir+"/"+f));if(r.terminal===t){a+=r.asks.length;ok+=r.results.filter(x=>x.ok).length}}catch{}}
console.log(a+" "+ok)' "$state" "$term"; }
i=0; until [ "$(probe | cut -d ' ' -f 1)" -ge 1 ]; do i=$((i+1)); [ $i -lt 90 ] || { echo "no ask after 180 s" >&2; exit 1; }; sleep 2; done
herdr-app do mod.open '{"name":"pi-asks"}' >/dev/null
sleep 3
herdr-app shot "$out/ask-card.png"
herdr-app do pi-asks.answer-recommended >/dev/null
i=0; until [ "$(probe)" = "0 1" ]; do i=$((i+1)); [ $i -lt 30 ] || { echo "ask not answered: $(probe)" >&2; exit 1; }; sleep 1; done
sleep 2
herdr-app shot "$out/answered.png"
herdr-app status
echo "terminal $term: close its space when done"
