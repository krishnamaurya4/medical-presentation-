import "server-only";
import { FONTS, PALETTES, type Deck, type Theme } from "./deck";
import { getCtx } from "./org";
import { supabaseServer } from "./supabase/server";
import { TEMPLATES, tplByKey } from "./templates";

export type Choice = { kind: "builtin"; key: string; name: string } | { kind: "own"; id: string; name: string };

/** Sets a project's template: saved on the brief, the deck restyled, and the change in the deck's audit trail. */
export async function applyTemplate(projectId: string, choice: { kind: "builtin"; key: string } | { kind: "own"; id: string }): Promise<Choice> {
  const c = await getCtx();
  if (!c.can("edit")) throw new Error("Your role can't change this project.");
  const sb = await supabaseServer();
  let picked: Choice, theme: Theme;
  if (choice.kind === "builtin") {
    const t = tplByKey(choice.key);
    if (!t) throw new Error("Unknown template.");
    const p = PALETTES.find((x) => x[0] === t.palette) ?? PALETTES[0], f = FONTS.find((x) => x[0] === t.fonts) ?? FONTS[0];
    theme = { main: p[1], dark: p[2], accent: p[3], light: "#f6f2ec", ink: "#13201f", heading_font: f[1], body_font: f[2] };
    picked = { kind: "builtin", key: t.key, name: t.name };
  } else {
    const { data: t } = await sb.from("deck_templates").select("id,name,analysis").eq("id", choice.id).single();
    if (!t) throw new Error("That template isn't in your organisation.");
    theme = (t.analysis as { theme: Theme }).theme;
    picked = { kind: "own", id: t.id, name: t.name };
  }
  const { data: p } = await sb.from("projects").select("brief").eq("id", projectId).single();
  const { error } = await sb.from("projects").update({ brief: { ...((p?.brief ?? {}) as Record<string, unknown>), template: picked } }).eq("id", projectId);
  if (error) throw new Error(error.message);
  const { data: d } = await sb.from("decks").select("id,spec").eq("project_id", projectId).maybeSingle();
  if (d) {
    const spec = { ...(d.spec as Deck), theme: { ...((d.spec as Deck).theme ?? {}), ...theme }, template: picked };
    await sb.from("decks").update({ spec, updated_by: c.userId, updated_at: new Date().toISOString() }).eq("id", d.id);
    await sb.from("deck_events").insert({ deck_id: d.id, kind: "edit", actor_name: c.email.split("@")[0], detail: { lines: [`Template set to ${picked.name}`] } });
  }
  return picked;
}

/** What the agents need to know about the project's template, or the choices when none is set. */
export async function templateForAgents(orgId: string, brief: Record<string, unknown>) {
  const cur = brief.template as Choice | undefined;
  const sb = await supabaseServer();
  if (cur?.kind === "builtin") {
    const t = tplByKey(cur.key);
    if (t) return { chosen: { name: t.name, for: t.for, plan: t.plan, rules: t.rules, slides: t.slides } };
  }
  if (cur?.kind === "own") {
    const { data: t } = await sb.from("deck_templates").select("name,analysis").eq("id", cur.id).maybeSingle();
    if (t) { const a = t.analysis as { style?: string; size?: number[] }; return { chosen: { name: t.name, own: true, style: a.style ?? "", size: a.size } }; }
  }
  const { data: own } = await sb.from("deck_templates").select("id,name").eq("org_id", orgId).order("created_at", { ascending: false }).limit(10);
  return { choices: [...(own ?? []).map((t) => ({ key: `own:${t.id}`, name: `${t.name} (your own template)` })), ...TEMPLATES.map((t) => ({ key: t.key, name: t.name, for: t.for }))] };
}
