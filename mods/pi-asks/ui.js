// Drawing for the pi-asks card list. Pure functions of what they are given; actions come in as callbacks.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { choices, sessionLabel } from "./lib/ask-model.js";

const PI_LOGO = "icons/pi.svg";

export function button(t, id, text, primary, action, enabled = true) {
  return h_flex().id(id).h(26).px(10).items_center().rounded(6).border_1()
    .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(12).font_medium()
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
    .when(!enabled, (el) => el.opacity(0.45))
    .child(text);
}

function optionRow(t, key, option, picked, multi, onPick) {
  const mark = multi ? (picked ? "☑" : "☐") : (picked ? "●" : "○");
  return h_flex().id(key).gap(8).px(8).py(4).rounded(6).items_start().cursor_pointer()
    .bg(picked ? t.selected : t.background).hover((s) => s.bg(picked ? t.selected : t.hover))
    .on_click(onPick)
    .child(div().w(14).flex_none().text_color(picked ? t.accent : t.dim).child(mark))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().gap(6).items_center()
        .child(div().text_color(t.foreground).child(option.label))
        .when(Boolean(option.recommended), (el) => el.child(div().px(5).rounded(4).bg(t.raised).text_color(t.accent).text_size(10).child("Recommended"))))
      .when(Boolean(option.description), (el) => el.child(div().text_size(11).text_color(t.dim).child(option.description))));
}

/**
 * One pending ask. view: {draft, otherInput(qid) -> InputState | undefined, error, sending}.
 * act: {pick(qid, value), openOther(qid), submit(), open() | null}
 */
export function askCard(t, entry, view, act) {
  const { session, ask, state } = entry;
  const key = (s) => `${ask.flowId}-${s}`;
  const who = v_flex().flex_1().min_w(0)
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(12.5).font_semibold().truncate().child(sessionLabel(session)))
      .when(Boolean(session.name), (el) => el.child(div().text_size(10).px(5).rounded(4).bg(t.raised).text_color(t.muted).child("subagent")))
      .when(state === "stale", (el) => el.child(div().text_size(10).text_color(t.blocked).child("not responding"))))
    .child(div().text_size(11).text_color(t.dim).truncate().child(session.cwd));
  const header = h_flex().gap(8).items_center()
    .child(image(PI_LOGO).w(18).h(18).flex_none())
    .child(who)
    .when(Boolean(act.open), (el) => el.child(button(t, key("open"), "Open terminal", false, act.open)));
  const questions = ask.questions.map((q) => {
    const d = view.draft[q.id] ?? { values: [], other: "" };
    const input = view.otherInput(q.id);
    return v_flex().gap(4)
      .child(div().text_size(12.5).text_color(t.foreground).font_medium().child(q.prompt))
      .when(q.type === "multi", (el) => el.child(div().text_size(10.5).text_color(t.dim).child("Pick any")))
      .children(choices(q).map((o) => optionRow(t, key(`${q.id}-${o.value}`), o, d.values.includes(o.value), q.type === "multi", () => act.pick(q.id, o.value))))
      .child(input
        ? Input.new(input).h(30).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground)
        : h_flex().id(key(`${q.id}-other`)).px(8).py(4).rounded(6).cursor_pointer().text_color(t.muted)
          .hover((s) => s.bg(t.hover)).on_click(() => act.openOther(q.id)).child("Other…"));
  });
  return v_flex().id(key("card")).gap(10).p(10).rounded(8).border_1().border_color(t.border).bg(t.background).text_size(12)
    .child(header)
    .when(Boolean(ask.title), (el) => el.child(div().text_size(13).font_semibold().child(ask.title)))
    .when(Boolean(ask.context), (el) => el.child(div().text_size(11.5).text_color(t.muted).child(ask.context)))
    .children(questions)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(11).text_color(view.error ? t.blocked : t.dim).child(view.error ?? (view.sending ? "Sent, waiting for Pi…" : "")))
      .child(button(t, key("submit"), "Submit", true, act.submit, !view.sending)));
}
