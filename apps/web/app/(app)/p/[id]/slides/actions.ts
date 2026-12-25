"use server";
import { engine } from "@/lib/engine";
import { citeOrder, slideTexts, type Deck, type Slide } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { diffDecks, shortSummary } from "@/lib/diff";
import { buildReferences } from "@/lib/refs";
import { bannedWords, slideSnapshot, useInProject } from "@/lib/knowledge";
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
    const c = await getCtx();
    const { sb, d } = await deckRow(deckId);
    const r = await engine<{ findings: Finding[] }>("/check/deck", { deck: spec, sources: await sources(d.project_id), avoid: await bannedWords(sb, c.org.id) });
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

// ---------------- Knowledge library
type LibSlide = { id: string; title: string; status: string; approval_code: string | null; slide: Slide; product: string; area: string };

/** Saves a slide, with the sources it cites, to the knowledge library as a draft. */
export async function saveSlideToLibrary(deckId: string, slide: Slide): Promise<Ok<{ id: string }>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) return { ok: false, error: "Your role can't add to the library." };
    const { sb, d } = await deckRow(deckId);
    const snap = await slideSnapshot(sb, d.project_id, structuredClone(slide));
    const title = (slide.title || slide.kicker || "Slide").replace(/\[\[[^\]]+\]\]/g, "").trim().slice(0, 300) || "Slide";
    const { data, error } = await sb.from("knowledge_items").insert({ org_id: c.org.id, kind: "slide", title, body: slideTexts(slide).map((t) => t.text).join("\n").replace(/\[\[[^\]]+\]\]/g, "").slice(0, 20000),
      slide: snap, origin: { project_id: d.project_id, deck_id: deckId, version: d.version }, created_by: c.userId }).select("id").single();
    if (error || !data) return { ok: false, error: error?.message ?? "Not saved" };
    await sb.from("knowledge_events").insert({ item_id: data.id, kind: "created", actor_name: who(c.email), detail: { from_deck: deckId } });
    return { ok: true, data: { id: data.id } };
  } catch (e) { return fail(e); }
}

/** Approved, unexpired slides in the library, newest first, optionally matching words. */
export async function librarySlides(q: string): Promise<Ok<LibSlide[]>> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    let query = sb.from("knowledge_items").select("id,title,status,approval_code,slide,product,area,expires_on").eq("org_id", c.org.id).eq("kind", "slide").eq("status", "approved").order("updated_at", { ascending: false }).limit(30);
    if (q.trim()) query = query.textSearch("fts", q.trim().slice(0, 200), { type: "websearch", config: "english" });
    const { data, error } = await query;
    if (error) return { ok: false, error: error.message };
    const today = new Date().toISOString().slice(0, 10);
    return { ok: true, data: (data ?? []).filter((r) => !r.expires_on || r.expires_on >= today).map((r) => ({ ...r, slide: (r.slide as { slide: Slide }).slide })) as LibSlide[] };
  } catch (e) { return fail(e); }
}

/** Brings an approved library slide into this deck, with its sources added to the project. */
export async function useLibrarySlide(deckId: string, itemId: string): Promise<Ok<Slide>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) return { ok: false, error: "Your role can't edit this deck." };
    const { sb, d } = await deckRow(deckId);
    const { data: k } = await sb.from("knowledge_items").select("slide,status").eq("id", itemId).single();
    if (!k?.slide || k.status !== "approved") return { ok: false, error: "That slide isn't approved in the library." };
    await useInProject(sb, d.project_id, [itemId], who(c.email));
    await logEvent(deckId, "ai_edit", { tool: "library-slide", item: itemId });
    return { ok: true, data: { ...(k.slide as { slide: Slide }).slide, id: Math.random().toString(36).slice(2, 10) } };
  } catch (e) { return fail(e); }
}

/** Adds an approved version's slides and the claims it cites to the library. An approver's items come in approved, with the MLR code. */
export async function versionToLibrary(deckId: string, version: number): Promise<Ok<{ slides: number; claims: number; approved: boolean }>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) return { ok: false, error: "Your role can't add to the library." };
    const { sb, d } = await deckRow(deckId);
    const { data: v } = await sb.from("deck_versions").select("spec,status").eq("deck_id", deckId).eq("version", version).single();
    if (!v || v.status !== "approved") return { ok: false, error: `Version ${version} isn't approved yet.` };
    const { data: ap } = await sb.from("approvals").select("approval_code,step,decision").eq("deck_id", deckId).eq("version", version).eq("decision", "approved").order("at", { ascending: false });
    const code = (ap ?? []).find((a) => a.step === "mlr" && a.approval_code)?.approval_code ?? (ap ?? []).find((a) => a.approval_code)?.approval_code ?? null;
    const spec = v.spec as Deck;
    const approver = c.can("approveMed") || c.can("approveMlr");
    const origin = { project_id: d.project_id, deck_id: deckId, version };
    const made: string[] = [];
    let slides = 0, claims = 0;
    for (const s of spec.slides.filter((x) => !x.skip && x.layout !== "cover" && x.layout !== "references")) {
      const snap = await slideSnapshot(sb, d.project_id, s);
      const title = (s.title || s.kicker || "Slide").replace(/\[\[[^\]]+\]\]/g, "").trim().slice(0, 300) || "Slide";
      const { data } = await sb.from("knowledge_items").insert({ org_id: c.org.id, kind: "slide", title, body: slideTexts(s).map((t) => t.text).join("\n").replace(/\[\[[^\]]+\]\]/g, "").slice(0, 20000), slide: snap, origin, created_by: c.userId }).select("id").single();
      if (data) { made.push(data.id); slides++; }
    }
    const keys = Object.keys(citeOrder(spec));
    if (keys.length) {
      const { data: recs } = await sb.from("records").select("id,key,data").eq("project_id", d.project_id).in("key", keys);
      const { data: ev } = await sb.from("evidence").select("record_id,claim,passage").eq("project_id", d.project_id).eq("review", "Accepted").in("record_id", (recs ?? []).map((r) => r.id)).limit(60);
      for (const e of ev ?? []) {
        const r = (recs ?? []).find((x) => x.id === e.record_id);
        const { data: dup } = await sb.from("knowledge_items").select("id").eq("org_id", c.org.id).eq("kind", "claim").eq("body", e.claim).limit(1);
        if (dup?.length || !r) continue;
        const { data } = await sb.from("knowledge_items").insert({ org_id: c.org.id, kind: "claim", title: e.claim.slice(0, 120), body: e.claim, passage: e.passage.slice(0, 4000),
          source: (r.data as { source?: string }).source === "library" ? null : r.data, origin, created_by: c.userId }).select("id").single();
        if (data) { made.push(data.id); claims++; }
      }
    }
    for (const id of made) {
      await sb.from("knowledge_events").insert({ item_id: id, kind: "created", actor_name: who(c.email), detail: { from_version: version } });
      if (approver) {
        const r = await sb.rpc("set_knowledge_status", { p_item: id, p_status: "approved", p_code: code, p_expires: null });
        if (!r.error) await sb.from("knowledge_events").insert({ item_id: id, kind: "approved", actor_name: who(c.email), detail: { code, from_version: version } });
      }
    }
    return { ok: true, data: { slides, claims, approved: approver } };
  } catch (e) { return fail(e); }
}
