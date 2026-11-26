#!/bin/sh
# E2E flow for the running-subagent count chip and the agent-row menu (ARCHITECTURE.md "Subagent runs"), in the
# running Herdr window with the arcs layout and the bridge installed (npm run dev:install). Shots go to $1.
# Steps: a fresh Pi launches three background scouts -> its row shows 3, no background rows; the agent-row menu
# opens (spaces-plus.agent-menu, the right-click's code path); the scouts end -> the chip is gone.
set -eu
out=${1:-${TMPDIR:-/tmp}/herdr-pi-e2e/count}
mkdir -p "$out" /tmp/count-e2e
state=${HERDR_PI_STATE:-$HOME/.local/state/herdr-pi}/sessions
task="Start three scouts in ONE subagent call made inside codemode (children named count-a, count-b, count-c; each task: 'Run the bash command \`sleep 90\`, then reply exactly RESULT: DONE.'). Do not ask me anything first. After it returns, reply just 'ok'."
term=$(herdr-app do space.new "$(node -e 'console.log(JSON.stringify({name:"count-e2e",folder:"/tmp/count-e2e",argv:["pi"],task:process.argv[1]}))' "$task")" |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).terminal))')
running() { node -e '
const fs=require("fs"),[dir,t]=process.argv.slice(1);let n=0;
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith(".json"))){try{const r=JSON.parse(fs.readFileSync(dir+"/"+f));if(r.terminal===t)n+=(r.children||[]).filter(c=>c.state==="running").length}catch{}}
console.log(n)' "$state" "$term"; }
until [ "$(running)" = 3 ]; do sleep 3; done # a stale earlier run of this flow on another terminal does not count
sleep 6 # one sidebar poll
herdr-app shot "$out/running-3.png"
herdr-app do spaces-plus.agent-menu >/dev/null
sleep 1
herdr-app shot "$out/agent-menu.png"
herdr-app do overlay.close >/dev/null # the top popup: the menu
until [ "$(running)" = 0 ]; do sleep 5; done
sleep 6
herdr-app shot "$out/ended-0.png"
herdr-app status
echo "terminal $term: close its space when done"
