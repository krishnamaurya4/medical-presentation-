"use server";
import { engine } from "@/lib/engine";
import type { Deck } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { diffDecks, shortSummary } from "@/lib/diff";
import { buildReferences } from "@/lib/refs";
import { supabaseServer } from "@/lib/supabase/server";

type Call = { task: string; model: string; cost_usd: number; ok: boolean };
type Ok<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

async function deckRow(deckId: string) {
  const sb = await supabaseServer();
  const { data } = await sb.from("decks").select("id,project_id,version,updated_at,updated_by,cite_style,spec,projects(confidential,org_id)").eq("id", deckId).single();
  if (!data) throw new Error("Deck not found, or your role can't open it.");
  const p = data.projects as unknown as { confidential: boolean; org_id: string };
  return { sb, d: data, confidential: p?.confidential ?? true };
}

async function routing(orgId: string, pick: Record<string, string> = {}) {
  const sb = await supabaseServer();
  const { data } = await sb.from("model_settings").select("routes,limit_per_run_usd").eq("org_id", orgId).maybeSingle();
  const routes = { ...((data?.routes ?? {}) as Record<string, string>) };
  for (const [k, v] of Object.entries(pick)) if (v && /^[a-z0-9-]{1,40}$/.test(v)) routes[k] = v;
  return { routes, limit_usd: Number(data?.limit_per_run_usd ?? 5) };
}

const who = (email: string) => email.split("@")[0].slice(0, 60);

/** The audit trail. Edits by one person within ten minutes become one entry listing every slide they touched. */
export async function logEvent(deckId: string, kind: "restore" | "export" | "chat" | "ai_edit" | "comment", detail: Record<string, unknown> = {}) {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    await sb.from("deck_events").insert({ deck_id: deckId, kind, actor_name: who(c.email), detail });
  } catch {}
}

async function logEdit(deckId: string, before: Deck, after: Deck, email: string, userId: string) {
  const d = diffDecks(before, after);
  if (!d.lines.length) return;
  const sb = await supabaseServer();
  const since = new Date(Date.now() - 9 * 60 * 1000).toISOString();
  const { data: last } = await sb.from("deck_events").select("id,detail").eq("deck_id", deckId).eq("actor", userId).eq("kind", "edit").gt("at", since).order("at", { ascending: false }).limit(1).maybeSingle();
  const prev = (last?.detail ?? {}) as { lines?: string[]; slides?: string[] };
  const slides = [...new Set([...(prev.slides ?? []), ...d.slides.map((x) => x.title)])].slice(0, 40);
  const lines = [...new Set([...(prev.lines ?? []), ...d.lines])].slice(-30);
  if (last) await sb.from("deck_events").update({ detail: { slides, lines } }).eq("id", last.id);
  else await sb.from("deck_events").insert({ deck_id: deckId, kind: "edit", actor_name: who(email), detail: { slides, lines } });
}

async function logCalls(projectId: string, calls: Call[]) {
  if (!calls?.length) return;
  const sb = await supabaseServer();
  await sb.rpc("log_model_calls", { p_project: projectId, p_calls: calls });
}

/** Autosave. Refuses to overwrite a newer save by someone else, so two editors can't silently undo each other. */
export async function saveDeck(deckId: string, spec: Deck, base: string): Promise<Ok<{ updated_at: string }>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) return { ok: false, error: "Your role can view this deck but not change it." };
    const { sb, d } = await deckRow(deckId);
    if (d.updated_at && base && new Date(d.updated_at) > new Date(base) && d.updated_by && d.updated_by !== c.userId)
      return { ok: false, error: "conflict" };
    const now = new Date().toISOString();
    const { error } = await sb.from("decks").update({ spec, updated_by: c.userId, updated_at: now, cite_style: spec.cite_style ?? d.cite_style }).eq("id", deckId);
    if (error) return { ok: false, error: error.message };
    try { await logEdit(deckId, d.spec as Deck, spec, c.email, c.userId); } catch {}
    return { ok: true, data: { updated_at: now } };
  } catch (e) { return fail(e); }
}

export async function saveVersion(deckId: string, spec: Deck, note: string, submit = false): Promise<Ok<{ version: number; updated_at: string; summary: string }>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) return { ok: false, error: "Your role can't save versions." };
    const { sb, d } = await deckRow(deckId);
    const version = (d.version ?? 1) + 1;
    const { data: prev } = await sb.from("deck_versions").select("spec").eq("deck_id", deckId).order("version", { ascending: false }).limit(1).maybeSingle();
    const diff = diffDecks((prev?.spec ?? spec) as Deck, spec);
    const summary = { short: shortSummary(diff), lines: diff.lines.slice(0, 40), counts: diff.counts, against: version - 1 };
    const { error } = await sb.from("deck_versions").insert({ deck_id: deckId, version, spec, note: note.slice(0, 300), created_by: c.userId, summary });
    if (error) return { ok: false, error: error.message };
    const now = new Date().toISOString();
    await sb.from("decks").update({ spec, version, updated_by: c.userId, updated_at: now }).eq("id", deckId);
    await sb.from("deck_events").insert({ deck_id: deckId, kind: "version", actor_name: who(c.email), detail: { version, note, short: summary.short } });
    if (submit) {
      const r = await sb.rpc("set_version_status", { p_deck: deckId, p_version: version, p_status: "submitted" });
      if (!r.error) await sb.from("deck_events").insert({ deck_id: deckId, kind: "submit", actor_name: who(c.email), detail: { version } });
    }
    await sb.rpc("log_audit", { p_org: c.org.id, p_action: "deck.version", p_target: deckId, p_detail: { version, note, submit } });
    return { ok: true, data: { version, updated_at: now, summary: summary.short } };
  } catch (e) { return fail(e); }
}

export async function submitVersion(deckId: string, version: number): Promise<Ok<null>> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    const r = await sb.rpc("set_version_status", { p_deck: deckId, p_version: version, p_status: "submitted" });
    if (r.error) return { ok: false, error: r.error.message };
    await sb.from("deck_events").insert({ deck_id: deckId, kind: "submit", actor_name: who(c.email), detail: { version } });
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

export type VerRow = { version: number; note: string; created_at: string; status: string; summary: { short?: string; lines?: string[] } };
export async function listVersions(deckId: string): Promise<Ok<VerRow[]>> {
  try {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("deck_versions").select("version,note,created_at,status,summary").eq("deck_id", deckId).order("version", { ascending: false }).limit(100);
    return error ? { ok: false, error: error.message } : { ok: true, data: (data ?? []) as VerRow[] };
  } catch (e) { return fail(e); }
}

export type Ev = { id: number; kind: string; actor_name: string; detail: Record<string, unknown>; at: string };
export async function listEvents(deckId: string): Promise<Ok<Ev[]>> {
  try {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("deck_events").select("id,kind,actor_name,detail,at").eq("deck_id", deckId).order("at", { ascending: false }).limit(300);
    return error ? { ok: false, error: error.message } : { ok: true, data: (data ?? []) as Ev[] };
  } catch (e) { return fail(e); }
}

export async function loadVersion(deckId: string, version: number): Promise<Ok<Deck>> {
  try {
    const sb = await supabaseServer();
    const { data } = await sb.from("deck_versions").select("spec").eq("deck_id", deckId).eq("version", version).single();
    return data ? { ok: true, data: data.spec as Deck } : { ok: false, error: "That version wasn't found." };
  } catch (e) { return fail(e); }
}

export async function addComment(deckId: string, slideId: string, body: string): Promise<Ok<{ id: string; created_at: string }>> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    const { data, error } = await sb.from("comments").insert({ deck_id: deckId, slide_id: slideId, body: body.slice(0, 2000), author_id: c.userId }).select("id,created_at").single();
    if (!error) await sb.from("deck_events").insert({ deck_id: deckId, kind: "comment", actor_name: who(c.email), detail: { slide_id: slideId, text: body.slice(0, 200) } });
    return error || !data ? { ok: false, error: error?.message ?? "Not saved" } : { ok: true, data };
  } catch (e) { return fail(e); }
}

export async function resolveComment(id: string, resolved: boolean): Promise<Ok<null>> {
  try {
    const sb = await supabaseServer();
    const { error } = await sb.from("comments").update({ resolved }).eq("id", id);
    return error ? { ok: false, error: error.message } : { ok: true, data: null };
  } catch (e) { return fail(e); }
}

/** Medical or MLR decision on a saved version. The database checks the role again. */
export async function decide(deckId: string, version: number, step: "medical" | "mlr", decision: "approved" | "changes_requested", note: string, code: string): Promise<Ok<null>> {
  try {
    const c = await getCtx();
    if (step === "medical" && !c.can("approveMed")) return { ok: false, error: "Your role can't give medical approval." };
    if (step === "mlr" && !c.can("approveMlr")) return { ok: false, error: "Your role can't give MLR approval." };
    if (step === "mlr" && decision === "approved" && !code.trim()) return { ok: false, error: "Add the MLR approval code." };
    const { sb, d } = await deckRow(deckId);
    if (version !== d.version) return { ok: false, error: "Approve the latest saved version. Save a version first if you've made changes." };
    const { error } = await sb.from("approvals").insert({ deck_id: deckId, version, step, decision, note: note.slice(0, 1000), approval_code: code.trim() || null, by_user: c.userId });
    if (error) return { ok: false, error: error.message };
    await sb.rpc("log_audit", { p_org: c.org.id, p_action: `deck.${step}.${decision}`, p_target: deckId, p_detail: { version, code } });
    if (decision === "changes_requested" || step === "mlr") await sb.rpc("set_version_status", { p_deck: deckId, p_version: version, p_status: decision === "approved" ? "approved" : "changes_requested" });
    await sb.from("deck_events").insert({ deck_id: deckId, kind: decision === "approved" ? "approve" : "changes_requested", actor_name: who(c.email),
      detail: { version, step, note: note.slice(0, 500), code: code.trim() || null } });
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

async function ai<T>(deckId: string, path: string, body: Record<string, unknown>, pick: Record<string, string> = {}): Promise<Ok<T & { model: string; spent_usd: number }>> {
  try {
    const c = await getCtx();
    if (!c.can("agents")) return { ok: false, error: "Your role can't use the AI tools." };
    const { d, confidential } = await deckRow(deckId);
    const r = await engine<T & { model: string; spent_usd: number; calls: Call[] }>(path, { brief: {}, confidential, ...(await routing(c.org.id, pick)), ...body });
    await logCalls(d.project_id, r.calls);
    await logEvent(deckId, "ai_edit", { tool: path.replace("/ai/", ""), model: r.model });
    return { ok: true, data: r };
  } catch (e) { return fail(e); }
}

export async function aiSlideEdit(deckId: string, texts: string[], instruction: string, model = "") {
  return ai<{ texts: string[]; note: string }>(deckId, "/ai/slide-edit", { texts, instruction: instruction.slice(0, 600) }, { write: model });
}
export async function aiVisual(deckId: string, text: string, kind: string, model = "") {
  return ai<{ title: string; items: { t: string; d: string; v: string; icon: string }[] }>(deckId, "/ai/visual", { text: text.slice(0, 8000), kind }, { chat: model });
}
export async function aiDiagram(deckId: string, prompt: string, palette: string[], editOf?: string, model = "") {
  return ai<{ svg: string }>(deckId, "/ai/diagram", { prompt: prompt.slice(0, 1000), palette, edit_of: editOf ?? null }, { diagram: model });
}

/** Text of each cited source: its abstract and accepted passages. Used to check numbers on the slides. */
async function sources(projectId: string) {
  const sb = await supabaseServer();
  const [{ data: recs }, { data: ev }] = await Promise.all([
    sb.from("records").select("id,key,data").eq("project_id", projectId).neq("screen", "exclude"),
    sb.from("evidence").select("record_id,passage,review").eq("project_id", projectId).neq("review", "Rejected"),
  ]);
  const byId = new Map((recs ?? []).map((r) => [r.id, r.key]));
  const out: Record<string, string> = {};
  for (const r of recs ?? []) { const d = r.data as { title?: string; abstract?: string }; out[r.key] = `${d.title ?? ""} ${d.abstract ?? ""}`; }
  for (const e of ev ?? []) { const k = byId.get(e.record_id); if (k) out[k] = `${out[k] ?? ""} ${e.passage}`; }
  return out;
}

export type Finding = { slide: number | null; kind: string; level: "high" | "medium" | "low"; message: string; text: string };
export async function review(deckId: string, spec: Deck): Promise<Ok<Finding[]>> {
  try {
    await getCtx();
    const { d } = await deckRow(deckId);
    const r = await engine<{ findings: Finding[] }>("/check/deck", { deck: spec, sources: await sources(d.project_id) });
    return { ok: true, data: r.findings };
  } catch (e) { return fail(e); }
}

/** Formatted references for what the deck cites, in the chosen style, for the references slide. */
export async function references(deckId: string, spec: Deck, style: string): Promise<Ok<Record<string, [string, boolean][]>>> {
  try {
    const { d } = await deckRow(deckId);
    return { ok: true, data: await buildReferences(d.project_id, spec, style) };
  } catch (e) { return fail(e); }
}
