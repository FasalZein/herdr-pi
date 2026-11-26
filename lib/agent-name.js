// The agent's name in the arcs sidebar tree and in toast-plus (spaces-plus DESIGN.md "Round 5b"): its bridge record's
// subagent name, its hc name, its cleaned title when it tells more than the program, its template, else the program's
// name. Pure; mods get it copied in (spaces-plus through the pi-ask hook's closure, toast-plus through dev-install.sh).

/** A terminal title without Herdr's status prefixes ("[ ! ] ", "✋", "⏳") and leading symbols. @param {string | null | undefined} s */
export const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

/**
 * @param {{address: string, title?: string | null, name?: string | null, template?: string | null,
 *   program?: {name?: string, key?: string} | null}} k  a terminal (or an agent: pass its pane name as `name`)
 * @param {Map<string, string>} names  terminal -> subagent name, from the bridge records (terminalNames)
 */
export function agentLabel(k, names) {
  const live = clean(k.title);
  const telling = live && live !== k.address && live !== k.program?.name && live.toLowerCase() !== k.program?.key && !/^[~/]/.test(live);
  return names.get(k.address) || k.name || (telling ? live : "") || k.template || k.program?.name || k.address;
}
