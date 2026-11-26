#!/usr/bin/env node
// Merges this repo's entries into config files it does not own, keeping every other key, for the given install parts:
//   core: every layout of the person's own (agents -> agents-plus), and the Pi agent dir's settings.json (this repo as
//         a package). Herdr's shipped layouts are never edited: Herdr restores them on every start and moves an edited
//         one aside (its guide, "Layouts"). With no layout of the person's own that has an agents block, main is cloned
//         to main-copy (as `layout.clone` does) and the clone is edited. arcs.json is the look's, written by dev-install.
//   key:  keys.json cmd-shift-a -> mod.open:pi-asks (refuses when it is bound to something else)
// Every change is computed before any file is written (a refusal leaves every file as it was). With --check it stops
// there: dev-install runs that before it copies anything. Each changed file is backed up once per day
// (<file>.bak-herdr-pi-<date>), then replaced by a temp file and a rename (Herdr live-reloads these files and must
// never read half of one), and what changed is printed. A refusal prints one line naming the fix and exits 1.
// Usage: node tools/install-config.mjs [--check] <herdr-app home> <pi agent dir> <repo> <core|key>...
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/** A refusal the person can fix: printed as one line, no stack. */
class Refusal extends Error {}

const args = process.argv.slice(2);
const checkOnly = args[0] === "--check";
const [app, piDir, repo, ...parts] = checkOnly ? args.slice(1) : args;
const PARTS = ["core", "key"];
if (!app || !piDir || !repo || !parts.length || parts.some((p) => !PARTS.includes(p))) {
  throw new Error(`usage: install-config.mjs [--check] <herdr-app home> <pi agent dir> <repo> <core|key>... (got ${JSON.stringify(parts)})`);
}
const day = new Date().toISOString().slice(0, 10);
const layouts = join(app, "layouts");
// Herdr 0.1.18's shipped layouts (its guide names them), plus any later version lists in its installed.json.
const SHIPPED_LAYOUTS = ["main", "terminals", "win98"];

/** @type {{file: string, data: unknown, notes: string[]}[]} */
const planned = [];

/** @param {string} file */
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

// A config file that does not exist yet (a fresh Pi has no settings.json) starts empty; its folder must exist.
function edit(file, change, start = () => (existsSync(file) ? readJson(file) : {})) {
  const data = start();
  const notes = change(data);
  if (notes.length) planned.push({ file, data, notes });
}

function shippedLayouts() {
  const names = new Set(SHIPPED_LAYOUTS);
  const installed = join(app, "installed.json");
  if (existsSync(installed)) for (const key of Object.keys(readJson(installed))) if (key.startsWith("layout:")) names.add(key.slice(7));
  return names;
}

/** Switches agents blocks to agents-plus; drops the pi-asks panel an early install added. @returns {string[]} notes */
function switchAgents(layout) {
  const notes = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n.children)) {
      const before = n.children.length;
      n.children = n.children.filter((c) => !(c?.id === "pi-asks" && c?.content?.mod === "pi-asks"));
      if (n.children.length !== before) notes.push("pi-asks panel block removed");
      if (n.active === "pi-asks") n.active = n.children[0]?.id;
      n.children.forEach(walk);
    }
    if (n.content?.mod === "agents") { n.content.mod = "agents-plus"; notes.push(`block ${n.id}: agents -> agents-plus`); }
  };
  walk(layout);
  return notes;
}

/** @returns {boolean} whether the layout has an agents or agents-plus block */
function hasAgents(n) {
  if (!n || typeof n !== "object") return false;
  if (n.content?.mod === "agents" || n.content?.mod === "agents-plus") return true;
  return Array.isArray(n.children) && n.children.some(hasAgents);
}

function plan() {
  if (parts.includes("core") && !(existsSync(piDir) && statSync(piDir).isDirectory())) {
    throw new Refusal(`Pi agent dir ${piDir} does not exist: run Pi once to create it, or set PI_AGENT_DIR to yours`);
  }

  if (parts.includes("key")) edit(join(app, "keys.json"), (k) => {
    k.global ??= {};
    const cur = k.global["cmd-shift-a"];
    if (cur === "mod.open:pi-asks") return [];
    if (cur !== undefined) {
      throw new Refusal(`keys.json: cmd-shift-a is already bound to ${JSON.stringify(cur)}: free it in ${join(app, "keys.json")}, or install without the key part (sh tools/dev-install.sh core look)`);
    }
    k.global["cmd-shift-a"] = "mod.open:pi-asks";
    return ["cmd-shift-a -> mod.open:pi-asks"];
  });

  if (parts.includes("core") && existsSync(layouts)) {
    const shipped = shippedLayouts();
    const own = readdirSync(layouts).filter((f) => f.endsWith(".json") && f !== "arcs.json" && !shipped.has(f.slice(0, -5)));
    let shows = false;
    for (const f of own) {
      const file = join(layouts, f);
      const layout = readJson(file);
      if (!hasAgents(layout)) continue;
      shows = true;
      edit(file, switchAgents, () => layout);
    }
    const main = join(layouts, "main.json");
    const clone = join(layouts, "main-copy.json");
    if (!shows && existsSync(main) && !existsSync(clone) && hasAgents(readJson(main))) edit(clone, (layout) => [
      "created as a clone of main (Herdr restores its shipped layouts on every start)",
      ...switchAgents(layout),
      "switch to it: herdr-app do layout.switch --name main-copy",
    ], () => cloneOfMain(readJson(main)));
  }

  if (parts.includes("core")) edit(join(piDir, "settings.json"), (s) => {
    s.packages ??= [];
    const rel = relative(piDir, repo);
    if (s.packages.includes(rel) || s.packages.includes(repo)) return [];
    s.packages.push(rel);
    return [`package ${rel} added`];
  });
}

/** main as `layout.clone` writes it: `cloned_from` after the id, with the Herdr version when the home records it. */
function cloneOfMain(main) {
  const notesFile = join(app, "update-notes.json");
  const version = existsSync(notesFile) ? readJson(notesFile).last_run : undefined;
  const { id, ...rest } = main;
  return { id, cloned_from: typeof version === "string" ? { name: "main", version } : { name: "main" }, ...rest };
}

try {
  plan();
} catch (e) {
  if (!(e instanceof Refusal)) throw e;
  console.error(`install-config: ${e.message}`);
  process.exit(1);
}
if (checkOnly) process.exit(0);

for (const { file, data, notes } of planned) {
  const backup = `${file}.bak-herdr-pi-${day}`;
  if (existsSync(file) && !existsSync(backup)) copyFileSync(file, backup);
  const tmp = `${file}.herdr-pi-${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
  for (const n of notes) console.log(`install-config: ${file}: ${n}`);
}
