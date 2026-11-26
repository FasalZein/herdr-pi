// dev-install and dev-check against a throwaway Herdr app home holding the shipped agents list fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { relativeImports } from "../../tools/import-closure.mjs";

const ROOT = join(import.meta.dirname, "..", "..");
const FIXTURE = join(ROOT, "test", "fixtures", "agents");
const PATCH = join(ROOT, "mods", "agents-plus", "agents-plus.patch");

const sh = (script, app, pi, args = [], env = {}) => spawnSync("sh", [join(ROOT, "tools", script), ...args], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: app, PI_AGENT_DIR: pi, ...env } });
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const walk = (dir) => readdirSync(dir, { recursive: true }).map(String);

// Herdr's shipped main layout (agents list on the left), as a fresh Herdr 0.1.18 home has it with terminals and win98.
const SHIPPED_MAIN = { id: "root", type: "row", children: [{ id: "agents", type: "block", content: { mod: "agents" } }, { id: "tab", type: "block", content: { tab: "active" } }] };

// fresh: a home as Herdr leaves it (shipped layouts main, terminals, win98; no main-copy clone of the person's).
function withHomes(body, { fresh = false } = {}) {
  const app = mkdtempSync(join(tmpdir(), "herdr-app-"));
  const pi = mkdtempSync(join(tmpdir(), "pi-agent-"));
  try {
    mkdirSync(join(app, "mods", "agents"), { recursive: true });
    mkdirSync(join(app, "layouts"));
    cpSync(join(FIXTURE, "main.js"), join(app, "mods", "agents", "main.js"));
    cpSync(join(FIXTURE, "mod.json"), join(app, "mods", "agents", "mod.json"));
    writeFileSync(join(app, "mods", "agents", ".DS_Store"), "finder");
    // The shipped mods spaces-plus, workspace-chrome-plus and pane-plus are cloned from (their contents do not matter here).
    for (const m of ["spaces", "workspace-chrome", "pane"]) {
      mkdirSync(join(app, "mods", m));
      writeFileSync(join(app, "mods", m, "main.js"), `// shipped ${m}\n`);
    }
    writeFileSync(join(app, "settings.json"), JSON.stringify({ zoom: 1.2, sounds: { enabled: false } }));
    writeFileSync(join(app, "programs.json"), JSON.stringify({ programs: { vim: { name: "Vim" } } }));
    writeFileSync(join(app, "keys.json"), JSON.stringify({ global: { "cmd-q": "app.quit" } }));
    if (fresh) {
      writeFileSync(join(app, "layouts", "main.json"), JSON.stringify(SHIPPED_MAIN));
      writeFileSync(join(app, "layouts", "terminals.json"), JSON.stringify({ id: "root", type: "column", children: [{ id: "t", type: "block", content: { tab: "active" } }] }));
      writeFileSync(join(app, "layouts", "win98.json"), JSON.stringify({ id: "root", type: "column", children: [{ id: "w", type: "block", content: { mod: "win98" } }] }));
      writeFileSync(join(app, "update-notes.json"), JSON.stringify({ last_run: "0.1.18", presented: [] }));
    } else writeFileSync(join(app, "layouts", "main-copy.json"), JSON.stringify({ type: "row", children: [
      { id: "agents", type: "block", content: { mod: "agents" } },
      { id: "panel-body", type: "stack", active: "pi-asks", children: [{ id: "files", type: "block", content: { mod: "files" } }, { id: "pi-asks", type: "block", content: { mod: "pi-asks" } }] },
    ] }));
    writeFileSync(join(pi, "settings.json"), JSON.stringify({ theme: "x", packages: ["npm:other"] }));
    return body(app, pi);
  } finally {
    rmSync(app, { recursive: true, force: true });
    rmSync(pi, { recursive: true, force: true });
  }
}

function install(app, pi, parts = []) {
  const run = sh("dev-install.sh", app, pi, parts);
  assert.equal(run.status, 0, run.stderr);
}

const LOOK_MODS = ["spaces-plus", "toast-plus", "pane-plus", "workspace-chrome-plus"];
const CORE_MODS = ["pi-asks", "agents-plus"];
const CONFIGS = (app, pi) => [join(app, "settings.json"), join(app, "programs.json"), join(app, "keys.json"), join(app, "layouts", "main-copy.json"), join(pi, "settings.json")];
const read = (files) => files.map((f) => readFileSync(f, "utf8"));
const mods = (app) => readdirSync(join(app, "mods")).filter((m) => [...LOOK_MODS, ...CORE_MODS].includes(m)).sort();
// Every file and folder under dir with its contents: equal before and after means the run wrote nothing there.
const tree = (dir) => existsSync(dir) ? Object.fromEntries(walk(dir).sort().map((f) => [f, statSync(join(dir, f)).isFile() ? readFileSync(join(dir, f), "utf8") : "<dir>"])) : null;
const oneLine = (stderr) => { assert.equal(stderr.trim().split("\n").length, 1, stderr); assert.doesNotMatch(stderr, /\bat .*:\d+:\d+/, stderr); };

test("the patch applies with no fuzz to the shipped agents list it was written for (fixture at its recorded sha256)", () => {
  const text = readFileSync(join(FIXTURE, "main.js"));
  assert.equal(createHash("sha256").update(text).digest("hex"), readFileSync(join(FIXTURE, "main.js.sha256"), "utf8").trim());
  const dir = mkdtempSync(join(tmpdir(), "agents-"));
  try {
    cpSync(join(FIXTURE, "main.js"), join(dir, "main.js"));
    const run = spawnSync("patch", ["-s", "-F", "0", "-d", dir, "-p1", "-i", PATCH], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const lines = readFileSync(join(dir, "main.js"), "utf8").split("\n");
    const badges = lines.flatMap((l, i) => (l.includes("piAskBadge(this") ? [i] : []));
    assert.equal(badges.length, 2, "one badge on agent rows, one on sub-agent rows");
    for (const i of badges) assert.match(lines[i + 1], /\.child\(this\.status\(/, "each badge sits right before the status");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agents-plus holds the shipped list plus only the hook's import closure, and every import resolves", () => withHomes((app, pi) => {
  install(app, pi);
  const mod = join(app, "mods", "agents-plus");
  const files = walk(mod).filter((f) => f.endsWith(".js"));
  const missing = files.flatMap((f) => relativeImports(readFileSync(join(mod, f), "utf8"))
    .map((spec) => join(dirname(f), spec)).filter((target) => !existsSync(join(mod, target))));
  assert.deepEqual(missing, []);
  assert.deepEqual(walk(join(mod, "pi-asks")).sort(), ["agents-hook.js", "lib", "lib/ask-model.js", "lib/coalesce.js", "state.js"]);
  assert.deepEqual(walk(mod).filter((f) => f.endsWith(".DS_Store")), []);
  assert.equal(json(join(mod, "mod.json")).title, "Agents plus");
  assert.ok(existsSync(join(app, "mods", "pi-asks", "lib", "ask-model.js")));
}));

// Round 5: the spaces-plus tree draws the pi-ask "?", so it gets the same closure as agents-plus.
test("spaces-plus holds only the hook's import closure beside its own files, every import resolves, and it has the open-ask command", () => withHomes((app, pi) => {
  install(app, pi);
  const mod = join(app, "mods", "spaces-plus");
  const files = walk(mod).filter((f) => f.endsWith(".js"));
  const missing = files.flatMap((f) => relativeImports(readFileSync(join(mod, f), "utf8"))
    .map((spec) => join(dirname(f), spec)).filter((target) => !existsSync(join(mod, target))));
  assert.deepEqual(missing, []);
  assert.deepEqual(walk(join(mod, "pi-asks")).sort(), ["agents-hook.js", "lib", "lib/ask-model.js", "lib/coalesce.js", "state.js"]);
  assert.equal(readFileSync(join(mod, "pi-asks", "agents-hook.js"), "utf8"), readFileSync(join(ROOT, "mods", "pi-asks", "agents-hook.js"), "utf8"));
  assert.ok(!existsSync(join(mod, "DESIGN.md")));
  assert.ok(json(join(mod, "mod.json")).palette.some((p) => p.command === "spaces-plus.open-ask"));
}));

test("dev-install merges config without clobbering other keys, and running it twice changes nothing", () => withHomes((app, pi) => {
  install(app, pi);
  const snap = () => read(CONFIGS(app, pi)).join();
  // Sounds and the Pi logo are not shipped: Herdr's settings.json and programs.json are left alone.
  assert.deepEqual(json(join(app, "settings.json")), { zoom: 1.2, sounds: { enabled: false } });
  assert.deepEqual(json(join(app, "programs.json")), { programs: { vim: { name: "Vim" } } });
  assert.deepEqual(json(join(app, "keys.json")).global, { "cmd-q": "app.quit", "cmd-shift-a": "mod.open:pi-asks" });
  const layout = json(join(app, "layouts", "main-copy.json"));
  assert.equal(layout.children[0].content.mod, "agents-plus");
  assert.deepEqual(layout.children[1].children.map((c) => c.id), ["files"]);
  assert.equal(layout.children[1].active, "files");
  const piSettings = json(join(pi, "settings.json"));
  assert.equal(piSettings.theme, "x");
  assert.equal(piSettings.packages.length, 2);
  assert.ok(existsSync(join(app, "layouts", `main-copy.json.bak-herdr-pi-${new Date().toISOString().slice(0, 10)}`)));
  const before = snap();
  install(app, pi);
  assert.equal(snap(), before);
}));

test("dev-install refuses to take cmd-shift-a from another binding", () => withHomes((app, pi) => {
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global: { "cmd-shift-a": "app.help" } }));
  const run = sh("dev-install.sh", app, pi);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /cmd-shift-a is already bound/);
}));

// Review 2026-11-26: the keys.json refusal came after settings.json and programs.json were already written.
test("a keys.json refusal leaves every config file as it was (changes are computed before any write)", () => withHomes((app, pi) => {
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global: { "cmd-shift-a": "app.help" } }));
  const before = read(CONFIGS(app, pi));
  assert.notEqual(sh("dev-install.sh", app, pi).status, 0);
  assert.deepEqual(read(CONFIGS(app, pi)), before);
}));

// Opt-in parts: each installs only its own mods and config edits.
test("core installs the bridge package, pi-asks and agents-plus, and nothing of the look or the key", () => withHomes((app, pi) => {
  install(app, pi, ["core"]);
  assert.deepEqual(mods(app), [...CORE_MODS].sort());
  assert.deepEqual(json(join(app, "keys.json")).global, { "cmd-q": "app.quit" });
  assert.equal(json(join(app, "layouts", "main-copy.json")).children[0].content.mod, "agents-plus");
  assert.equal(json(join(pi, "settings.json")).packages.length, 2);
  assert.ok(!existsSync(join(app, "layouts", "arcs.json")));
  assert.ok(!existsSync(join(app, "backgrounds")));
  assert.ok(!existsSync(join(app, "data", "herdr-pi")));
  assert.equal(sh("dev-check.sh", app, pi).status, 0);
}));

test("look installs the arcs mods, layout and background, and edits no config file", () => withHomes((app, pi) => {
  const before = read(CONFIGS(app, pi));
  install(app, pi, ["look"]);
  assert.deepEqual(mods(app), [...LOOK_MODS].sort());
  assert.deepEqual(read(CONFIGS(app, pi)), before);
  const layout = json(join(app, "layouts", "arcs.json"));
  // Every file the layout and toast-plus name is installed (the background goes in under a fixed name).
  assert.ok(existsSync(join(app, layout.background.image)), layout.background.image);
  const frost = readFileSync(join(app, "mods", "toast-plus", "main.js"), "utf8").match(/const FROST = "([^"]+)"/)[1];
  assert.ok(existsSync(join(app, frost)), frost);
  assert.equal(sh("dev-check.sh", app, pi).status, 0);
}));

test("the arcs layout uses only mods this repo ships or Herdr ships", () => {
  const used = new Set();
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    for (const v of Object.values(n)) walk(v);
    if (typeof n.mod === "string") used.add(n.mod);
  };
  const layout = json(join(ROOT, "layouts", "arcs.json"));
  walk(layout);
  used.add(layout.toast);
  const ours = readdirSync(join(ROOT, "mods"));
  const shipped = ["files", "changes", "tabs", "workspace-status"];
  assert.deepEqual([...used].filter((m) => !ours.includes(m) && !shipped.includes(m)), []);
});

test("key binds cmd-shift-a and changes nothing else", () => withHomes((app, pi) => {
  const files = CONFIGS(app, pi).filter((f) => !f.endsWith("keys.json"));
  const before = read(files);
  install(app, pi, ["key"]);
  assert.deepEqual(mods(app), []);
  assert.deepEqual(json(join(app, "keys.json")).global, { "cmd-q": "app.quit", "cmd-shift-a": "mod.open:pi-asks" });
  assert.deepEqual(read(files), before);
}));

test("an unknown part is refused before anything is written", () => withHomes((app, pi) => {
  const before = read(CONFIGS(app, pi));
  const run = sh("dev-install.sh", app, pi, ["core", "sounds"]);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown part sounds/);
  assert.deepEqual(mods(app), []);
  assert.deepEqual(read(CONFIGS(app, pi)), before);
}));

// A fresh Pi has no settings.json yet: core creates it with only the package (nothing to back up).
test("core on a Pi agent dir with no settings.json creates it", () => withHomes((app, pi) => {
  rmSync(join(pi, "settings.json"));
  install(app, pi, ["core"]);
  assert.deepEqual(json(join(pi, "settings.json")).packages.length, 1);
  assert.deepEqual(readdirSync(pi), ["settings.json"]);
}));

test("an install writes only inside HERDR_APP_HOME and PI_AGENT_DIR (an empty HOME stays empty)", () => withHomes((app, pi) => {
  const home = mkdtempSync(join(tmpdir(), "home-"));
  try {
    const run = sh("dev-install.sh", app, pi, ["all"], { HOME: home });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readdirSync(home), []);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}));

// Found 2026-11-26 in a fresh clone under /var (a symlink to /private/var): the tools' "run as a script" check compared
// argv[1] with the real path, so import-closure printed nothing and the hook's closure was not copied.
test("an install from a checkout reached through a symlink copies the hook's closure", () => withHomes((app, pi) => {
  const dir = mkdtempSync(join(tmpdir(), "link-"));
  try {
    symlinkSync(ROOT, join(dir, "herdr-pi"));
    const run = spawnSync("sh", [join(dir, "herdr-pi", "tools", "dev-install.sh"), "core"], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: app, PI_AGENT_DIR: pi } });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(walk(join(app, "mods", "agents-plus", "pi-asks")).sort(), ["agents-hook.js", "lib", "lib/ask-model.js", "lib/coalesce.js", "state.js"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}));

// Herdr live-reloads its config: a changed file is replaced whole (a new file renamed over it), never rewritten in place.
test("config files are replaced by a rename (a new inode) and no temp file is left behind", () => withHomes((app, pi) => {
  const files = [join(app, "keys.json"), join(app, "layouts", "main-copy.json"), join(pi, "settings.json")];
  const inodes = files.map((f) => statSync(f).ino);
  install(app, pi);
  assert.deepEqual(files.map((f, i) => statSync(f).ino !== inodes[i]), files.map(() => true));
  assert.deepEqual([...readdirSync(app), ...readdirSync(pi)].filter((n) => n.endsWith(".tmp")), []);
}));

test("dev:check fails with a clear message once Herdr changes a shipped file a full clone comes from", () => withHomes((app, pi) => {
  install(app, pi);
  assert.equal(sh("dev-check.sh", app, pi).status, 0);
  for (const m of ["spaces", "workspace-chrome", "pane"]) {
    const file = join(app, "mods", m, "main.js");
    const was = readFileSync(file, "utf8");
    writeFileSync(file, `${was}// later\n`);
    const changed = sh("dev-check.sh", app, pi);
    assert.equal(changed.status, 1, m);
    assert.match(changed.stderr, new RegExp(`mods/${m}/main.js.*port the change into its clone`));
    writeFileSync(file, was);
  }
}));

test("dev:check passes on the list it patched and fails with a clear message once Herdr changes it", () => withHomes((app, pi) => {
  install(app, pi);
  assert.equal(sh("dev-check.sh", app, pi).status, 0);
  const shipped = join(app, "mods", "agents", "main.js");
  writeFileSync(shipped, `${readFileSync(shipped, "utf8")}\nconst later = 1;\n`);
  const changed = sh("dev-check.sh", app, pi);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /changed since dev:install/);
  writeFileSync(shipped, readFileSync(shipped, "utf8").replace("piAsksWatch", "x").replace("cx.timer.every(30000, (cx) => cx.notify());", ""));
  const broken = sh("dev-check.sh", app, pi);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /no longer applies/);
}));


// Review 2026-11-26 S5: on a fresh Herdr no layout used agents-plus, so core showed no "?". Herdr restores its shipped
// layouts on every start (its guide, "Layouts"), so core clones main as layout.clone would and edits the clone.
test("core on a fresh Herdr home clones main to main-copy with agents-plus and leaves the shipped layouts as they were", () => withHomes((app, pi) => {
  const shipped = ["main.json", "terminals.json", "win98.json"].map((f) => join(app, "layouts", f));
  const before = read(shipped);
  const run = sh("dev-install.sh", app, pi, ["core"]);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(read(shipped), before);
  const clone = json(join(app, "layouts", "main-copy.json"));
  assert.deepEqual(clone.cloned_from, { name: "main", version: "0.1.18" });
  assert.equal(clone.children[0].content.mod, "agents-plus");
  assert.deepEqual(clone.children[1], SHIPPED_MAIN.children[1]);
  assert.match(run.stdout, /layout\.switch --name main-copy/);
  assert.deepEqual(readdirSync(join(app, "layouts")).sort(), ["main-copy.json", "main.json", "terminals.json", "win98.json"]);
  install(app, pi, ["core"]);
  assert.deepEqual(json(join(app, "layouts", "main-copy.json")), clone);
}, { fresh: true }));

test("core switches agents to agents-plus in every layout of the person's own except arcs, each backed up first", () => withHomes((app, pi) => {
  const mine = { id: "root", type: "column", children: [{ id: "list", type: "block", content: { mod: "agents", props: { x: 1 } } }] };
  writeFileSync(join(app, "layouts", "mine.json"), JSON.stringify(mine));
  writeFileSync(join(app, "layouts", "arcs.json"), JSON.stringify(mine));
  writeFileSync(join(app, "layouts", "main.json"), JSON.stringify(SHIPPED_MAIN));
  // A layout a later Herdr ships, listed in its installed.json: also Herdr's, also left alone.
  writeFileSync(join(app, "layouts", "later.json"), JSON.stringify(mine));
  writeFileSync(join(app, "installed.json"), JSON.stringify({ agents: {}, "layout:later": { json: "x" } }));
  install(app, pi, ["core"]);
  assert.deepEqual(json(join(app, "layouts", "later.json")), mine);
  assert.deepEqual(json(join(app, "layouts", "mine.json")).children[0].content, { mod: "agents-plus", props: { x: 1 } });
  assert.equal(readFileSync(join(app, "layouts", `mine.json.bak-herdr-pi-${new Date().toISOString().slice(0, 10)}`), "utf8"), JSON.stringify(mine));
  assert.deepEqual(json(join(app, "layouts", "arcs.json")), mine);
  assert.deepEqual(json(join(app, "layouts", "main.json")), SHIPPED_MAIN);
}));

// Review 2026-11-26 S1-S3, S6: each failure used to leave part of an install behind. Now everything is staged and
// checked before the first write.
test("a patch that does not apply leaves both homes unchanged, and the message says look still installs", () => withHomes((app, pi) => {
  const shipped = join(app, "mods", "agents", "main.js");
  writeFileSync(shipped, readFileSync(shipped, "utf8").replace("piAsksWatch", "x").replace("cx.timer.every(30000, (cx) => cx.notify());", ""));
  const before = [tree(app), tree(pi)];
  const run = sh("dev-install.sh", app, pi, ["all"]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /does not apply/);
  assert.match(run.stderr, /sh tools\/dev-install\.sh look/);
  assert.deepEqual([tree(app), tree(pi)], before);
}));

test("a cmd-shift-a clash leaves both homes unchanged, with a one-line message naming the fix", () => withHomes((app, pi) => {
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global: { "cmd-shift-a": "app.help" } }));
  const before = [tree(app), tree(pi)];
  const run = sh("dev-install.sh", app, pi, ["all"]);
  assert.equal(run.status, 1);
  oneLine(run.stderr);
  assert.match(run.stderr, /cmd-shift-a is already bound to "app\.help".*sh tools\/dev-install\.sh core look/);
  assert.deepEqual([tree(app), tree(pi)], before);
}));

test("a missing Pi agent dir leaves the Herdr home unchanged, with a one-line message naming PI_AGENT_DIR", () => withHomes((app, pi) => {
  const missing = join(pi, "nope");
  const before = tree(app);
  const run = sh("dev-install.sh", app, missing, ["core"]);
  assert.equal(run.status, 1);
  oneLine(run.stderr);
  assert.match(run.stderr, /PI_AGENT_DIR/);
  assert.deepEqual(tree(app), before);
  assert.ok(!existsSync(missing));
}));

test("a shipped mod missing for look leaves both homes unchanged, also core's part", () => withHomes((app, pi) => {
  rmSync(join(app, "mods", "pane"), { recursive: true });
  const before = [tree(app), tree(pi)];
  const run = sh("dev-install.sh", app, pi, ["core", "look"]);
  assert.equal(run.status, 1);
  oneLine(run.stderr);
  assert.deepEqual([tree(app), tree(pi)], before);
}));

// Review 2026-11-26: spaces-plus's agent rows are ported from Herdr's agents list; a look-only install recorded no sha of it.
test("dev:check after a look-only install fails once Herdr changes the agents list spaces-plus ports from", () => withHomes((app, pi) => {
  install(app, pi, ["look"]);
  assert.equal(sh("dev-check.sh", app, pi).status, 0);
  const shipped = join(app, "mods", "agents", "main.js");
  writeFileSync(shipped, `${readFileSync(shipped, "utf8")}// later\n`);
  const changed = sh("dev-check.sh", app, pi);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /mods\/agents\/main\.js/);
}));

