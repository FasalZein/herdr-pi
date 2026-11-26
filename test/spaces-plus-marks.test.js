// Differential: the spaces-plus mod's JavaScript mark shader (mods/spaces-plus/marks.js) against the
// Python reference (tools/gen_marks.py) on the same inputs: every RGBA channel within 2/255.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderMark, huesFor, seedOf } from "../mods/spaces-plus/marks.js";

const graphite = { ansi1: "#dc8c95", ansi2: "#a6bd91", ansi3: "#d8be87", ansi4: "#96b2d7", ansi5: "#b5a2ce", ansi6: "#8cbdc3" };
const paper = { ansi1: "#c62a2a", ansi2: "#1a7f37", ansi3: "#8f5d00", ansi4: "#1f62d0", ansi5: "#7a45c8", ansi6: "#0f6f74", light: true };

test("JS marks match tools/gen_marks.py per pixel (ids, colours, graphite and paper, frames 0-2)", () => {
  const cases = [];
  for (const id of ["spa06013a3cc7786b6e80ea776f00c95a8", "sp1", "spé-ü"])
    for (const color of ["ansi4", "ansi1", "ansi6", "#7aa2f7"])
      for (const theme of [graphite, paper])
        for (const frame of [0, 1, 2]) cases.push({ id, color, theme, frame });
  const file = join(mkdtempSync(join(tmpdir(), "marks-")), "cases.json");
  writeFileSync(file, JSON.stringify(cases));
  const lines = execFileSync("python3", [new URL("../tools/gen_marks.py", import.meta.url).pathname, "--rgba", file], { maxBuffer: 1 << 26 })
    .toString().trim().split("\n");
  assert.equal(lines.length, cases.length);
  cases.forEach((c, i) => {
    const js = renderMark(36, seedOf(c.id), huesFor(c.id, c.color, c.theme), Boolean(c.theme.light), c.frame / 3);
    const py = Buffer.from(lines[i], "hex");
    assert.equal(py.length, js.length);
    let worst = 0;
    for (let k = 0; k < js.length; k++) worst = Math.max(worst, Math.abs(js[k] - py[k]));
    assert.ok(worst <= 2, `${JSON.stringify(c)}: worst channel difference ${worst}/255`);
  });
});
