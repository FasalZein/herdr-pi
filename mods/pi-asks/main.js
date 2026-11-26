// pi-asks: the ask card. Opened as a popup from an agent row's "?" (props.terminal: that terminal's asks and its
// headless descendants'),
// or by cmd-shift-a / the palette (no terminal: the newest pending ask). Closes once its asks are answered.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { checking, closeOverlay, nextCommand, panes, props, run, theme } from "herdr";
import { SEND_TIMEOUT_MS, asksByTerminal, emptyDraft, encodeResponse, setOther, timedOutSends, toggleOption, choices } from "./lib/ask-model.js";
import { loadPending, sendAnswer, watchSessions } from "./state.js";
import { askCard } from "./ui.js";

const POLL_MS = 5000;

export default class PiAsks extends View {
  init(_props, cx) {
    this.entries = [];
    this.drafts = new Map(); // flowId -> Draft
    this.inputs = new Map(); // `${flowId}\u0000${qid}` -> InputState
    this.sent = new Map(); // flowId -> {requestId, at} awaiting a submit-result
    this.errors = new Map(); // flowId -> message
    this.handle = cx.focus_handle();
    if (checking()) return;
    watchSessions(cx, POLL_MS, () => this.load());
    cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); await this.command(c); cx.notify(); } });
  }

  async load() {
    const { entries, sessions, now } = await loadPending();
    const terminal = props()?.terminal;
    this.entries = terminal ? asksByTerminal(entries, sessions).get(terminal) ?? [] : entries.slice(0, 1);
    if (this.entries.length) this.shown = true;
    // Everything this popup showed is answered (pi-ask completed): close it.
    const overlay = props()?.overlay;
    if (this.shown && !this.entries.length && overlay) closeOverlay(overlay);
    const live = new Set(this.entries.map((e) => e.ask.flowId));
    for (const s of sessions) {
      for (const r of s.results) {
        if (this.sent.get(r.flowId)?.requestId !== r.requestId) continue;
        this.sent.delete(r.flowId);
        if (!r.ok) this.errors.set(r.flowId, `Pi refused: ${r.message ?? r.error}`);
      }
    }
    for (const flowId of timedOutSends(this.sent, now)) {
      this.sent.delete(flowId);
      this.errors.set(flowId, `No reply from Pi after ${SEND_TIMEOUT_MS / 1000} s. Is the session still running? Submit again to retry.`);
    }
    for (const id of this.drafts.keys()) if (!live.has(id)) this.forget(id);
  }

  forget(flowId) {
    this.drafts.delete(flowId); this.sent.delete(flowId); this.errors.delete(flowId);
    for (const [k, input] of this.inputs) if (k.startsWith(`${flowId}\u0000`)) { input.release(); this.inputs.delete(k); }
  }

  draft(ask) {
    if (!this.drafts.has(ask.flowId)) this.drafts.set(ask.flowId, emptyDraft(ask));
    return this.drafts.get(ask.flowId);
  }

  openOther(ask, qid, cx) {
    const k = `${ask.flowId}\u0000${qid}`;
    let input = this.inputs.get(k);
    if (!input) {
      input = InputState.new({ placeholder: "Your answer" });
      input.on("change", (_e, cx) => { this.drafts.set(ask.flowId, setOther(ask, this.draft(ask), qid, input.value())); cx.notify(); });
      input.on("submit", (_e, cx) => this.submit(this.entries.find((e) => e.ask.flowId === ask.flowId), cx));
      this.inputs.set(k, input);
    }
    input.focus();
    cx.notify();
  }

  pick(ask, qid, value, cx) {
    const next = toggleOption(ask, this.draft(ask), qid, value);
    const input = this.inputs.get(`${ask.flowId}\u0000${qid}`);
    if (input && next[qid].other === "" && input.value() !== "") input.set_value("");
    this.drafts.set(ask.flowId, next);
    this.errors.delete(ask.flowId);
    cx.notify();
  }

  async send(entry) {
    const enc = encodeResponse(entry.ask, this.draft(entry.ask));
    if (!enc.ok) { this.errors.set(entry.ask.flowId, enc.error); return; }
    this.errors.delete(entry.ask.flowId);
    try {
      this.sent.set(entry.ask.flowId, { requestId: await sendAnswer(entry.session, entry.ask.flowId, enc.response), at: Date.now() });
    } catch (error) {
      this.errors.set(entry.ask.flowId, `Could not write the answer: ${error}`);
    }
  }

  submit(entry, cx) {
    if (!entry) return;
    cx.spawn(async (cx) => { await this.send(entry); cx.notify(); });
  }

  /** Commands: "focus"; "answer-recommended" answers the newest ask with each question's recommended (else first) option. */
  async command(c) {
    if (c === "focus") { this.handle.focus(); return; }
    if (c !== "answer-recommended") return;
    await this.load();
    const entry = this.entries[0];
    if (!entry) return;
    let d = emptyDraft(entry.ask);
    for (const q of entry.ask.questions) {
      const opts = choices(q);
      const o = opts.find((x) => x.recommended) ?? opts[0];
      d = o ? toggleOption(entry.ask, d, q.id, o.value) : setOther(entry.ask, d, q.id, "answered from Herdr");
    }
    this.drafts.set(entry.ask.flowId, d);
    await this.send(entry);
  }

  open(session) {
    const pane = panes().find((p) => p.terminal === session.terminal);
    if (pane) run("pane.focus", { terminal: session.terminal });
    else run("terminal.peek", { terminal: session.terminal });
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  render() {
    const t = theme();
    const overlay = props()?.overlay;
    const cards = this.entries.map((entry) => askCard(t, entry, {
      draft: this.draft(entry.ask),
      otherInput: (qid) => this.inputs.get(`${entry.ask.flowId}\u0000${qid}`),
      error: this.errors.get(entry.ask.flowId),
      sending: this.sent.has(entry.ask.flowId),
    }, {
      pick: (qid, value) => (_e, cx) => this.pick(entry.ask, qid, value, cx),
      openOther: (qid) => (_e, cx) => this.openOther(entry.ask, qid, cx),
      submit: (_e, cx) => this.submit(entry, cx),
      open: entry.session.terminal ? () => this.open(entry.session) : null,
    }));
    return v_flex().id("pi-asks").track_focus(this.handle)
      .on_key_down((e, cx) => { if (overlay && e.key === "escape") { closeOverlay(overlay); cx.stop_propagation(); } })
      .w_full().bg(t.popover).text_color(t.foreground)
      .child(h_flex().h(36).px(12).items_center().border_b_1().border_color(t.border)
        .child(div().flex_1().text_size(12.5).font_semibold().child("Pi asks"))
        .child(div().text_size(11).text_color(t.dim).child(this.entries.length ? String(this.entries.length) : "")))
      .child(v_flex().id("pi-asks-list").max_h(480).overflow_y_scrollbar().p(8).gap(8)
        .when(cards.length === 0, (el) => el.child(div().p(12).text_size(12).text_color(t.dim).child(this.shown ? "Answered." : "No Pi session is waiting for you.")))
        .children(cards));
  }
}
