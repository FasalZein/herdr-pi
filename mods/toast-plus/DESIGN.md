# DESIGN: Notification toasts in the arcs window (toast-plus)
Direction: Frosted copper/ice glass cards at the top right, on the frame's gridlines. The memorable choice: a full copper -> ice lit ring around frost baked from the arcs wallpaper, led by the agent's own logo.

Tree:
- Mechanism -> toast-plus is the arcs layout's root "toast". It closes Herdr's own toast overlay at once (bottom right, host-placed) and draws the stack in one frameless window overlay of its own (openOverlay kind "window", frame "none"); verified live 2026-11-26: right edge landed on x 1506 (closed: brief + spike)
- Place -> P2 Inset (round 1, 2026-11-26)
- Glass -> G3 Frost + lit edge (round 1), edge as a full ring on all four sides (owner note, round 1)
- Edge width -> E1 Ring 1px (round 1b, 2026-11-26)
- DESIGN.md -> approved by the owner (2026-11-26)
- Content -> A2 Card (round 1)
- Stack -> S1 Deck (round 1)
- Timer -> no bar: the toast fades (owner note, round 1: "we don't need it"); the times stay
- Select -> click goes there (round 1); no keyboard jump, no multi-select, no selectable text
- Agent logo -> the program icon replaces the level dot (owner, round 1 ask)
- Swipe -> drag or two-finger swipe right dismisses (owner, round 1 ask)
- main-copy -> unchanged (keeps Herdr's shipped toast)

Prototype (reference look, not code; not in this repo): toast-orbs round 1b (place P2, glass G3, content A2, stack S1, timer T2, edge E1, orbs O2)

Gridlines (window px at zoom 1; measured on herdr-app shots 2026-11-26, window 1512x949):
- Frame trailing line x = W - 6 (1506): the right edge of the tab bar and pane cards.
- Tab bar trailing text line x = W - 26 (1486): the ink end of "Changes".
- Tab bar card y 6..48; pane cards start y 54; frame gap 6.
- Stack: right edge x = W - 12 (6 inside the pane card's corner), top y = 60. Card radius 10 (pane radius 16 minus the 6 inset: concentric).
- Card padding right 14, so the message's trailing edge sits on x = W - 26, the tab bar's trailing text line; the x button's box ends there too.
- After a window resize the stack moves to the new W (reopen at the new spot); it never keeps a stale x.
- Zoom: these numbers are script px. At Herdr zoom z they are z window px each (right edge W - 12z, top 60z); the viewport, event positions and measured sizes arrive in window px and are divided by z (model.js "Units"; bug 2026-11-27: at zoom 1.1 the card ran 26 px off the right edge and its ring hung below the frost). A zoom change reopens the stack like a resize.

Tokens: theme() colors; arcs hues copper #e09a6e, champagne #f0c49c, ice #a9d0f2, steel #7f9cc4.
- Card: width 360. Outer = the 1px ring: linear gradient 135deg copper #e09a6e -> ice #a9d0f2 (more stops by layering if the kit allows; two stops are fine). Inner fill inset 1px, radius 9.
- Frost: the arcs wallpaper (backgrounds/nebula-4k.png), blurred (Gaussian ~28 device px at half size) with grain sigma ~5/255 baked in, saved once as a PNG by a repo tool; drawn inside the card at the wallpaper's own cover mapping, offset by the card's window position, so it lines up with the art behind. Over it: tint gradient 180deg #2a2e389e -> #14161cb8, then a sheen 180deg #ffffff1c -> #ffffff03. Herdr mods cannot blur live content: the frost covers the terminal text, it does not blur it (told to the owner).
- Shadow: lg (0 18 44 -10 #000d, 0 4 14 #0009) plus a faint copper glow #d9a07a55 at 14px.
- Motion: enter = top -14 -> 0 spring with opacity 0 -> 1 (200 ms); fan out/in = spring on top, left, width; leave = opacity -> 0 over 300 ms ease-out (timeout, click) or slide right + fade (swipe). Native transition()/spring() only; a timer only for the dismiss times.

Type: Herdr UI font. Name 13/600 t.foreground; message 12.5/17 t.ansi7; chip 10.5/600; time and meta 11 t.dim.

Components:
- Toast card (A2): row: logo tile 28 (radius 8, fill #ffffff0d, 1px ring #ffffff14) with the 18px glyph, gap 12, text column (gap 3).
  - Row 1 (min height 20): name (truncates, full name in a tooltip), status chip, then the age ("now", "1m", "2h") at the trailing end; on hover the age gives way to a 20px x button (radius 6, hover #ffffff14, tooltip "Dismiss").
  - Row 2: the whole message, wrapping; past 8 lines it scrolls inside the card.
  - Row 3 (agent toasts only), margin-top 2: the space's orb 12px (the spaces-plus mark, frame 0) + space name + " · " + the agent's run time, gap 6.
- Logo: an agent toast shows its program icon (Program.icon: svg in a color when tint, else image); a notify() toast shows props.icon when given, else a level icon in the tile: Lucide (Herdr's set; mods/toast-plus/icons) 16px in the level color on that color at 22: circle-x error (t.blocked), triangle-alert warning (t.working), circle-check success (t.ansi2), info info (accent). No typed glyphs (owner, 2026-11-26).
  - No agent matches the action but the title starts with a known program's key or name as a whole word ("pi finished", "claude needs you"): that program's logo (model.js programFor; knownAgents() and the live agents' programs); only then the level icon (owner, 2026-11-26).
- x button: Lucide x 14px, t.muted, t.foreground on hover, in the 20px box.
- Name: an agent toast names the agent by the tree's rule (DESIGN.md of spaces-plus, round 5b: subagent name, else cleaned terminal title, else program name); a notify() toast shows its title.
- Chips (the sidebar's own words): blocked "Needs you" (t.blocked on t.blocked 26); done "Done" (t.done on t.done 22); error "Error"; warning "Warning"; success and info no chip. h18, px 6, radius 5.
- Login toast: the shipped toast's "needs login" case keeps its Copy button (same card, the command in row 2).
- Deck (S1): newest in front; up to two behind it, each 10px lower and 12px in on both sides, as tall as the front card, content hidden; older ones hidden. Hover over the stack fans them into a list (6px gap, newest on top, at most 5, then "+N more" 11px t.muted on the text trailing line); leaving folds it back.

States and behaviour:
- Click (press and release under 4px of travel): runs props.action (go to the agent: its space, tab and terminal get focus) and dismisses. No action: click dismisses.
- Swipe: press-drag sideways moves the card with the pointer (no further left than -20), opacity falls with the distance; release past 90px slides it off to the right and dismisses, else it springs back. Trackpad: horizontal scroll (|dx| > |dy|) does the same; the gesture ends on touch_phase "ended".
- Times: done/success/info 8 s, error/warning 12 s, props.timeout when given; "Needs you" stays until clicked, dismissed, or the agent stops being blocked. Hovering the stack holds every timer; leaving restarts them.
- Sounds: Herdr's own (unchanged; Herdr plays them, not the mod).
- Empty: no window overlay open.

Copy: "Needs you", "Done", "Error", "Warning", "Dismiss", "now", "+N more". No other new strings.

Herdr's agent toast (captured live 2026-11-26, test/fixtures/toast-plus/agent-done.json): title "<Program name> finished" (or "... needs you"), body "<space> / <tab>", level "info", action agent.focus { terminal }; the agent's status still reads "working" then, so the title gives the chip. Row 3 shows that body after the orb (row 2 does not repeat it), then " · <run time>" from the tab's working_since at arrival when Herdr reports one, else nothing after it.
Open for the build: none.
References: none (no DMD run).
