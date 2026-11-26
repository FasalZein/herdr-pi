# agents-plus

Herdr's shipped agents list (`mods/agents/main.js` in the Herdr app home) with one addition: a "?" on
each agent row and sub-agent row whose terminal has a pending pi-ask question. Clicking it opens the
`pi-asks` card as a popup.

Not edited by hand. `tools/dev-install.sh` copies the shipped agents mod, applies
`agents-plus.patch` (one import line and three one-line hunks, no fuzz allowed), merges
`mod.add.json` into the shipped `mod.json`, and copies in only the files the injected import needs
(`tools/import-closure.mjs` over `mods/pi-asks` with `lib/`). It records the shipped file's sha256;
`tools/dev-check.sh` warns when Herdr has changed it since.

When Herdr changes the shipped agents list and the patch no longer applies: copy the new
`main.js` to `test/fixtures/agents/`, update its `main.js.sha256`, put the same four lines back at
their places (the import, `piAsksWatch(this, cx)` at the end of `init`, and `piAskBadge(...)`
right before each `.child(this.status(...))` of a row and a sub-row), and regenerate the patch with
`diff -U1`.
