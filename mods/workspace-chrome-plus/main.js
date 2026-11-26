// Modified copy of the "workspace-chrome" mod that Herdr ships (Herdr is Apache-2.0), changed for herdr-pi. See THIRD_PARTY_NOTICES.md.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  // The rail: the layout's min width when it sets one (arcs: 86, so the traffic lights fit inside it).
  const rail = find(layout(), "sidebar")?.min ?? (window()?.platform === "macos" ? 76 : 44);
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : rail });
}

// Tree / Priority: the layers button flips shared "agents.sort" (spaces-plus draws either; unset reads as the tree).
const priority = () => shared("agents.sort") === "priority";

export default class WorkspaceChrome extends View {
  button(id, label, action, tip) {
    const t = theme();
    return div().id(id).relative().size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      // One slim "Add machine" row (DESIGN.md round 5, F1): plus icon at x 24, label at x 44; on the rail a centred +.
      // The block's bottom padding puts the row's centre on the status bar's text centre.
      return v_flex().size_full().bg(t.chrome).justify_end().pb(2).px(7).text_size(12)
        .when(collapsed, el => el.px(0).items_center())
        .child(h_flex().id("machine").h(22).flex_none().rounded(7).items_center().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("mod.open", { name: "machine-add" }))
          .when(collapsed, el => el.w(60).justify_center().tooltip("Add machine"))
          .when(!collapsed, el => el.pl(10).gap(8))
          .child(svg("mods/workspace-chrome-plus/plus.svg").size(12).flex_none())
          .when(!collapsed, el => el.child("Add machine")));
    }
    // Room for the macOS traffic lights, from where the layout puts them (three 12 px buttons, 8 px
    // apart) less the layout's padding and the sidebar's 1 px border, plus a 12 px gap.
    const root = layout();
    const lights = window()?.platform === "macos" && !window()?.fullscreen;
    const after = (root?.traffic_lights?.[0] ?? 12) + 52 + 12 - (root?.padding ?? 0) - 1;
    const icon = (name) => svg(`mods/workspace-chrome-plus/${name}.svg`).size(15);
    const ready = div().absolute().top(4).right(4).size(6).rounded_full().bg(t.accent);
    // Top row (round 5): the sidebar toggle right after the lights; gear, search, layers, + new space
    // on the right, their centres 28 px apart ending on the trailing column. No logo, no label.
    // pb 2: the row's centre on the top centre line (window y 27, as the traffic lights and the tab pills),
    // one px above the block's own centre (the sidebar card's top rim sits above the block).
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(6).pb(2).gap(2).items_center().text_size(13.5)
      .when(lights && !collapsed, el => el.pl(after))
      // On the macOS rail the traffic lights fill the row (the rail's » unfolds it); in full
      // screen there are no lights, so the toggle stays.
      .when(!(collapsed && lights), el => el.child(this.button("sidebar-toggle", icon("sidebar"), toggleSidebar, collapsed ? "Show the sidebar" : "Hide the sidebar")))
      .when(!collapsed, el => el.child(div().flex_1())
        .child(this.button("settings", icon("settings"), () => run("app.settings"), "Settings")
          .when(Boolean(updates().app.ready), el => el.child(ready)))
        .child(this.button("search", icon("search"), () => run("mod.open", { name: "picker" }), "Search"))
        .child(this.button("layers", icon(priority() ? "clock" : "layers"), () => setShared("agents.sort", priority() ? "grouped" : "priority"),
          priority() ? "Priority view: agents by urgency. Click for the tree" : "Tree view: spaces with their agents. Click for priority"))
        .child(this.button("space-new", icon("plus"), () => run("space.new"), "New space")));
  }
}
