# DESIGN: Spaces sidebar marks (spaces-plus)
Direction: Calm pastel aurora marks instead of letter tiles: every space gets its own slow-flowing three-hue aurora, drawn from the live theme. The memorable choice: a mark that flows only while an agent works in that space.

Tree:
- Tile / kind -> glyph-less shader mark, no letters (owner redirect after round 1, 2026-11-26)
- Tile / style -> B Aurora: fbm-warped flowing bands, rounded square (round 2, 2026-11-26)
- Tile / depth -> Pastel: theme ansi colours as they are on dark themes; light themes lift their inks to pastel (round 2)
- Tile / own hue -> dominant: the space's colour from shared "space.colors" covers most of the mark; two accent hues picked from the space's name sit in the far bands (round 2)
- Motion / working -> flows continuously while an agent works in that space (round 3; owner: "it should be continuously move")
- Motion / hover -> shifts to the next frame on row hover (round 3)
- Size, radius, row metrics -> unchanged from the shipped spaces mod: 18px mark, radius 5, row 30px, gap 9 (closed: existing component); in the arcs tree superseded by round 5 (14px orb, 22px rows)
- Round 1 (letter tiles: D Lit, Soft tint, Two letters) -> superseded by the redirect
- Emoji names -> keep the emoji (as the shipped mod draws it, on no tile); no aurora for that space (approval round, 2026-11-26)
- Collapsed rail -> the mark replaces the number; the status glyph stays (approval round)
- Terminals picker -> unchanged; a later slice (approval round)
- DESIGN.md -> approved by the owner (2026-11-26)

Prototypes (reference look, not code; not in this repo): spaces-shader-tiles round 3 (motion) and round 2 (style B, depth Pastel).
Reference shader: tools/gen_marks.py (aurora_field, hues_for, lift, light "flat", grain). The mod's JavaScript port must match it (see Verify).

Tokens: theme() only. Hues: t.ansi1..6 (palette order ansi6, ansi3, ansi4, ansi5, ansi2, ansi1, as the shipped mod). A space's own hue = shared "space.colors"[id] (unchanged assignment logic; "#hex" values allowed as today). Accents: two other palette hues, chosen by a hash of the space id (stable across renames). Mixing in OKLab. Light theme (theme light) -> lift: L = 0.80 + 0.25 (L - 0.5), chroma x0.75. Lighting: top sheen +0.05 (1-v)^2, bottom -0.05 v^2, 1-device-px top rim +0.06; grain sigma 0.012 L, seeded.
Shape: rounded square, radius 5/18 of the size, anti-aliased 1px edge, baked into the mark's alpha.
Resolution: rendered at 2x (36px for 18px); rendered again when the theme's hues or the space's colour change; cached by (hues, id, frame).
Motion:
- Working (an agent working in any pane of the space): base frame + two frames above it, phases 1/3 and 2/3 of the flow, each looping opacity 0 -> 1 -> 0 with linear easing at incommensurate periods (start 6 s and 9.5 s; tune live) so the mark never rests. Stops when the work ends (opacity back to 0 over 400 ms).
- Hover: the phase-1/3 frame fades in over 240 ms ease-out on row hover, out on leave.
- No other motion. No timers: native loop()/transition() only.
Type, layout, row states, drag, menus, git tail: unchanged from the shipped spaces mod.

Components:
- Mark: 18x18, three stacked images when it can move (base, f1, f2), one otherwise.
- Expanded row: mark in the icon column where the letter tile was.
- Collapsed rail cell (32 x 26): the 18px mark centred where the number was; the status glyph stays at right 5 as today; hover shift and working flow apply there too.
- Emoji space: the emoji as the shipped mod shows it (same size/place as the old tile's glyph, no fill).

States:
- Still (default), hover shift, working flow. Active row: unchanged (t.selected fill).
- Theme change: marks re-render from the new theme; until a new mark is written the previous one shows.

Copy: none added.

Arcs layout (owner, 2026-11-26; the window look moved to this agent):
- Layout `arcs` (repo layouts/arcs.json, installed by tools/dev-install.sh), a clone of main-copy; main-copy unchanged; cmd-shift-l switches back.
- Background: assets/backgrounds/nebula-4k.png, cover, 3840x2160, generated from a text prompt (assets/backgrounds/README.md has the prompt and how to replace it). Toast frost: nebula-frost.png, baked from it by tools/frost_bg.py.
- Glass cards (round 4, "Keep"): root padding 6 and gap 6, work gap 6, work-body padding 0; no dividers. Sidebar, tab bar, status bar and panes are cards: fill gradient #1b1e25 (cc..d9) -> #0b0c10 (b3..cc) at 180°, 1px rim #ffffff24..28, shadow lg (status/tabs md), radius 16 (tabs 12, status 10). chrome and canvas transparent so the mods' own fills don't square the corners.
- Terminals: terminal_opacity 0 (the pane card's rounded fill is the tint; the terminal's square background no longer pokes past the corners); terminal_padding [24, 12].
- Pane header (pane-plus): no fill; a 1px white highlight (fading at both ends) along the top edge; the focused pane gets a 2px copper -> ice lit edge instead, plus focus border 1px #9cc4ea59 (round 4 "Keep"; Herdr borders take one colour only, a gradient border is rejected).
- Gridlines (owner, 2026-11-26), measured on herdr-app shots: one top centre line y 27 for the traffic lights ([23, 21]), the brand row (42 px) and the tab pills; sidebar text line x 23 (traffic lights' left edge, section headers, marks' left edge, agent icons centred on the mark column); space and agent names on one label line (spaces gap 7); trailing column centre for +, the sidebar toggle, agents' icon and status dots, trailing text edge for ↑N; tab pill label, pane header icon (header px 21) and the terminal's first column on one line (x 286 at sidebar 249).
- Rail: sidebar min 86 so the traffic lights sit inside the rail, centred on it; the rail toggle resizes to that min; in full screen the rail keeps its toggle; with the sidebar hidden (cmd-b) a show-sidebar button in the tab bar needs a custom tabs mod that this repo does not include; with Herdr's shipped tabs mod, cmd-b brings the sidebar back.
- Theme graphite; colors: accent #9cc4ea (ice), chrome and canvas transparent, background #0c0d11, border #ffffff16, selected #ffffff1a, hover #ffffff10.
- Marks flow always (spaces block props.flow "always", round 4: owner "orbs are not animating"); the noise drift per cycle is 0.32 (was 0.12) and the loops 4 s / 6.5 s, so the motion reads at 18 px. Rail status glyph sits just outside the mark.
- Marks: the spaces block's props.palette maps the palette names to copper/ice hues: ansi6 #9dbfe0 (ice), ansi3 #d08a62 (copper), ansi4 #7f9cc4 (steel), ansi5 #a89ad0 (lavender fringe), ansi2 #d9bf8a (champagne), ansi1 #c98a80 (rose copper). Owner kept this palette. Without props.palette the marks use the theme's ansi hues as before.

Round 5 (owner, 2026-11-26; prototype herdr-arcs round 5, not in this repo, all picks as recommended):
- Sidebar / structure -> one slim top row + one tree (Rex reference): spaces-plus draws the tree; the arcs layout drops its agents block and the Spaces/Agents section headers. agents-plus stays for main-copy.
- Tree / form -> A Rex (round 5). Parts from B/C: none.
- Orbs / motion -> M1 Faster morph: 3 frames, drift 0.95, swing 0.8, loops 1.6 s / 2.6 s (round 5). Supersedes round 4's 0.32 drift and 4 s / 6.5 s.
- Orbs / scope -> always, every orb (round 5, kept from round 4).
- Footer -> F1 One row: Settings becomes a gear in the top row; one slim "Add machine" row ends the sidebar (round 5).
- Rail -> R1 Orbs: one 18px orb per space with its most urgent status glyph, as the round-4 rail (round 5).
- Layers button -> Tree / Priority switch (shared "agents.sort": grouped = tree, priority = agents by urgency, each row led by its space's orb; spaces without agents hidden there) (round 5).
- Bottom line (brief, not a taste call) -> sidebar card and status bar share one bottom line (window bottom - 6); the Add machine row and the status bar's text share one centre line; frame inset 6 on left, bottom, right.

Round 5 metrics (window px; sidebar card x 6, width 268; trailing column centre x 253; text line x 23):
- Top row (42px, window drag): native traffic lights at [23, 21]; sidebar toggle 26px button at x 87 (12px after the lights), centre y 27; right buttons 26px, centres x 253 (+ new space), 225 (layers), 197 (search), 169 (gear, with the update-ready dot as the old Settings row had); icons 15px, t.muted, hover fill t.hover. No logo, no "Herdr" label.
- Tree: starts at window y 54 (the pane card's top); rows 22px; row box x 14..266, radius 7; hover t.hover; the focused terminal's row t.selected; the active space's group row t.selected only when none of its rows is the focused one. Group gap 6px after a space's last row. Scrolls; the top row and footer stay.
- Group row: orb 14px (rendered 28px) at x 23, vertically centred; name at x 44, 12.5px weight 500 t.foreground, truncates; trailing branch 11px t.dim (truncates at 70px) then the git tail (up t.ansi2, down t.ansi1) ending at x 259. Drag, menus, rename, hover frame, click to switch: as the shipped spaces row.
- Agent / terminal row: program icon 12px at x 44; title at x 62, 12px t.muted (focused: t.foreground); elapsed 11px t.dim; pi-ask "?" badge; status glyph in a 12px column centred at x 253 (spinner working, filled dot done, ring idle, as the shipped agents list). Sub-agent: one column in (icon x 60, title x 78) with a 1px #ffffff30 elbow at x 49. Plain terminals get the same row with their program icon and no status. Click focuses the terminal.
- Priority view: the same agent rows sorted by the shipped agents RANK, each led by its space's orb (12px, centred in the 14px column at x 23); no section labels; spaces without agents are not shown.
- Footer: one 22px "Add machine" row (plus icon 12px at x 24, label x 44, 12px t.dim, hover t.hover); its centre on the status bar's text centre; no divider.
- Rail (86px): top row = the traffic lights only; 18px orbs centred at x 49, 30px cells, status glyph just outside the orb; the Add machine row as a centred + icon on the same bottom centre line.

Round 5b (owner, 2026-11-26, after the live shot):
- Sidebar structure -> keep the combined tree (owner asked why; answered from the brief; kept).
- Sub-agent row label -> the subagent name (bridge record `name`, PI_SUBAGENT_NAME, e.g. "arcs-round-5"); else the terminal's cleaned title; else the program name. Never just "Pi" when a name exists.
- Headless sub-agents (no terminal) -> shown as sub-agent rows under the row of their nearest ancestor that has a terminal (same ancestry as askTerminal): name, status = working spinner while the record is live, "not responding" dim ring while stale; dead records drop. Click opens nothing; the "?" badge works on them.
- Running count -> a parent agent row carries a count chip of its running sub-agents (terminal sub-agents working + live headless ones, all depths): h16, px 5, radius 5, bg t.working 26, text t.working 10.5px bold, the number only, tooltip "<n> sub-agents running"; before the "?" badge; hidden at 0. (Default form, not shown in a round: correct it on the live shot.)

Running count chip (owner, 2026-11-26: "more visible badge color"; supersedes the Round 5b chip colours):
- Solid copper pill: fill = the layout palette's copper (props.palette ansi3, #d08a62 on arcs; else t.working), text = t.background (#0c0d11), 11px bold, the number only; h16, min width 16, px 5, radius 8 (a full pill), centred. Same place and tooltip as Round 5b; hidden at 0. Copper, not ice: copper is the palette's working colour, and the chip counts running work.
- Shape (owner, 2026-11-26: "rounded corner square"; supersedes the full pill above): 16x16 rounded square, radius 4, px 3, so one digit is square and two digits widen it.
- Count source: the parent's bridge record lists its running runs (ARCHITECTURE.md "Subagent runs"), so background children and children without a record of their own count too.
- Headless sub-agent rows -> removed (owner, 2026-11-26: background subagents are not reachable from Herdr). Supersedes Round 5b's headless rows and their stale "not responding" ring; sub-agents with a terminal keep their nested rows; a headless child's "?" shows on its nearest ancestor's row.
- Agent row right-click -> Herdr's own pane menu (shipped menu mod, tab "pane": Rename, Split right/down, Zoom, right-click routing, Send back to parent for a kept subagent pane, Close pane); no Pi items. Rows without a pane (a peek-only sub-agent) have no menu. Space rows keep their menu.

Orb motion, round 1 of the toast/orbs session (owner, 2026-11-26; prototype toast-orbs round 1, Orbs group, not in this repo):
- Orbs / motion -> O2 Strong: 3 frames (unchanged), drift 2.2, swing 1.9 rad, loops 0.95 s / 1.5 s (there and back, linear); mark cache key v5. Supersedes round 5's M1 (0.95, 0.8, 1.6 s / 2.6 s). Goal: motion clearly visible at 14 px (round 5 measured 4.3% MAE against ~2% codec noise); idle CPU stays modest (native loops run at ~30 fps whatever the period, so the cost should match M1).
- Orbs / motion floor -> R1 Ripple (round 2 of the toast/orbs session, 2026-11-26; prototype toast-orbs round 2, R1, not in this repo): drift 1.4, swing 1.6, the band light wave's amplitude 0.035 -> 0.09 (marks.js `lab[0] += RIPPLE * sin(9t + 5Q + ang)`), 3 frames, loops 0.95 s / 1.5 s unchanged; cache key v6. Why: at O2 (drift 2.2) the band left the 14 px orb on some spaces and their frames flattened (some moved less than in round 5); the wave keeps every frame different. Offline mean frame difference with the real space hues, lowest orb: round 5 5.0%, O2 4.5%, R1 9.8%. Supersedes O2's drift and swing.

Open for the build: none.
References: none (no DMD run).
