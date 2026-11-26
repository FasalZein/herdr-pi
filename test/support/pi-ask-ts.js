// Node strips TypeScript types only outside node_modules, but the differential tests import pi-ask's own
// src/remote-ask.ts from its published tag (devDependency @fasalzein/pi-ask). This hook strips the types of that
// package's .ts files (nothing else) with Node's own stripper, so the tests run pi-ask's real code. Loaded by
// `node --import` in package.json "test".
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const PI_ASK = "/node_modules/@fasalzein/pi-ask/";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith("file:") || !url.includes(PI_ASK) || !url.endsWith(".ts")) return nextLoad(url, context);
    const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), { mode: "strip" });
    return { format: "module", source, shortCircuit: true };
  },
});
