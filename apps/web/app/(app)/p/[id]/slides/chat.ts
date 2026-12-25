"use server";
import { engine } from "@/lib/engine";
import type { Deck } from "@/lib/deck";
import { LIB_KEYS } from "@/lib/libraries";
import { getCtx } from "@/lib/org";
import { extractCore, makePlanCore, routing, runSearchCore, screenCore } from "@/lib/research";
import { supabaseServer } from "@/lib/supabase/server";
import { forAgents, useInProject } from "@/lib/knowledge";
import { applyTemplate, templateForAgents } from "@/lib/template-apply";
import { renameProject } from "@/app/(app)/projects/actions";

/** The chat beside the slides. The browser calls send, then step until done; each call is short so nothing times out,
 *  and the person sees every step as it happens. Deck changes go back to the editor, so Undo and autosave work as usual. */
export type Line = { role: "user" | "assistant" | "step" | "question" | "error"; text: string; options?: string[]; at: string };
export type ChatOut = { ok: true; display: Line[]; deck: Deck | null; done: boolean } | { ok: false; error: string };
type Msg = { role: string; content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string };
type Pending = { id: string; name: string; args: Record<string, unknown> };
type Row = { messages: Msg[]; display: Line[]; pending?: Pending[] };

const now = () => new Date().toISOString();
const BRIEF_KEYS = ["objective", "audience", "country", "cutoff", "approved", "products", "scope", "slides"];

async function ctx(deckId: string) {
  const c = await getCtx();
  if (!c.can("edit") || !c.can("agents")) throw new Error("Your role can't use the chat to change decks. Ask an admin for edit and agent access.");
  const sb = await supabaseServer();
  const { data: d } = await sb.from("decks").select("id,project_id,spec,projects(name,brief,status,confidential)").eq("id", deckId).single();
  if (!d) throw new Error("Deck not found, or your role can't open it.");
  const p = d.projects as unknown as { name: string; brief: Record<string, unknown>; status: string; confidential: boolean };
  const saved = (d.spec ?? {}) as { theme?: Deck["theme"]; template?: unknown };
  return { c, sb, projectId: d.project_id as string, project: p, saved };
}

async function load(sb: Awaited<ReturnType<typeof supabaseServer>>, deckId: string): Promise<Row> {
  const { data } = await sb.from("deck_chats").select("messages,display").eq("deck_id", deckId).maybeSingle();
  const m = (data?.messages ?? []) as Msg[] & { pending?: Pending[] };
  const last = (data?.messages as { _pending?: Pending[] }[] | undefined)?.at?.(-1);
  return { messages: m.filter((x) => !("_pending" in x)) as Msg[], display: (data?.display ?? []) as Line[], pending: last?._pending ?? [] };
}

async function store(sb: Awaited<ReturnType<typeof supabaseServer>>, deckId: string, userId: string, row: Row) {
  const messages = [...row.messages.slice(-120), ...(row.pending?.length ? [{ _pending: row.pending }] : [])];
  await sb.from("deck_chats").upsert({ deck_id: deckId, messages, display: row.display.slice(-200), updated_by: userId, updated_at: now() });
}

/** The model only needs recent turns; cut at a person's message so tool calls and their results stay together. */
function recent(m: Msg[]) {
  if (m.length <= 50) return m;
  const cut = m.findIndex((x, i) => i >= m.length - 50 && x.role === "user");
  return cut > 0 ? m.slice(cut) : m.slice(-50);
}

async function context(sb: Awaited<ReturnType<typeof supabaseServer>>, projectId: string) {
  const [{ data: recs }, { data: ev }] = await Promise.all([
    sb.from("records").select("id,key,screen,data").eq("project_id", projectId).neq("screen", "exclude").limit(400),
    sb.from("evidence").select("record_id,claim,passage,numbers,review,model").eq("project_id", projectId).neq("review", "Rejected").limit(600),
  ]);
  const byId = new Map((recs ?? []).map((r) => [r.id, r.key]));
  const sources = (recs ?? []).map((r) => { const d = r.data as { title?: string; abstract?: string; year?: number; journal?: string; publication_types?: string[] };
    return { key: r.key, screen: r.screen, title: d.title ?? "", year: d.year, journal: d.journal ?? "", type: (d.publication_types ?? [])[0] ?? "", abstract: (d.abstract ?? "").slice(0, 2500) }; });
  const evidence = (ev ?? []).map((e) => ({ key: byId.get(e.record_id) ?? "", claim: e.claim, passage: e.passage, numbers: e.numbers, review: e.review,
    ...(e.model === "library" && e.review === "Accepted" ? { approved_wording: true } : {}) })).filter((e) => e.key);
  return { sources, evidence };
}

const LABEL: Record<string, string> = { update_brief: "Brief agent: saving the brief", make_search_plan: "Planning agent: making the search plan", run_search: "Research agent: searching the libraries",
  screen_sources: "Screening agent: screening the sources", extract_evidence: "Evidence agent: extracting findings with exact passages",
  use_knowledge: "Knowledge agent: adding library items to the project", set_template: "Design agent: applying the template", rename_project: "Planning agent: naming the project" };
const AGENT: Record<string, string> = { update_brief: "Brief agent", make_search_plan: "Planning agent", run_search: "Research agent", screen_sources: "Screening agent", extract_evidence: "Evidence agent", use_knowledge: "Knowledge agent", set_template: "Design agent", rename_project: "Planning agent" };

/** Runs one research tool with the person's own access and returns what the model should know. */
async function runTool(projectId: string, p: Pending, model: string): Promise<{ result: unknown; line: string }> {
  const a = p.args ?? {};
  switch (p.name) {
    case "rename_project": {
      const r = await renameProject(projectId, String(a.name ?? ""));
      if (!r.ok) throw new Error(r.error ?? "Not renamed");
      return { result: { renamed_to: String(a.name ?? "").trim() }, line: `renamed the project to "${String(a.name ?? "").trim().slice(0, 80)}"` };
    }
    case "set_template": {
      const k = String(a.key ?? "");
      const picked = await applyTemplate(projectId, k.startsWith("own:") ? { kind: "own", id: k.slice(4) } : { kind: "builtin", key: k });
      return { result: { template: picked.name, note: "Saved. The deck's look changed; follow this template's slide plan when writing." }, line: `set the template to ${picked.name}` };
    }
    case "use_knowledge": {
      const sb = await supabaseServer();
      const c = await getCtx();
      const ids = ((a.ids as string[]) ?? []).map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20);
      if (!ids.length) throw new Error("Give the ids from search_knowledge.");
      const got = await useInProject(sb, projectId, ids, c.email.split("@")[0]);
      return { result: got.map((g) => ({ id: g.id, kind: g.kind, title: g.title, cite_key: g.key || null })), line: `added ${got.length} library item${got.length === 1 ? "" : "s"} to the project` };
    }
    case "update_brief": {
      const sb = await supabaseServer();
      const { data } = await sb.from("projects").select("brief").eq("id", projectId).single();
      const f = Object.fromEntries(Object.entries((a.fields ?? {}) as Record<string, unknown>).filter(([k]) => BRIEF_KEYS.includes(k)).map(([k, v]) => [k, String(v).slice(0, 1000)]));
      if (!Object.keys(f).length) return { result: `Nothing saved. Fields: ${BRIEF_KEYS.join(", ")}`, line: "Nothing to save in the brief" };
      const { error } = await sb.from("projects").update({ brief: { ...(data?.brief ?? {}), ...f } }).eq("id", projectId);
      if (error) throw new Error(error.message);
      return { result: { saved: f }, line: `Saved the brief: ${Object.keys(f).join(", ")}` };
    }
    case "make_search_plan": {
      const plan = await makePlanCore(projectId, "");
      return { result: { questions: plan.questions, concepts: plan.concepts.map((c) => c.name), pubmed: plan.pubmed, drugs: plan.drugs, targets: plan.targets },
        line: `Made the search plan: ${plan.concepts.map((c) => c.name).join(", ")}` };
    }
    case "run_search": {
      const libs = ((a.libraries as string[]) ?? []).filter((l) => LIB_KEYS.includes(l));
      const r = await runSearchCore(projectId, libs.length ? libs : ["pubmed", "europepmc", "openalex", "ctgov"], (a.queries ?? {}) as Record<string, string>);
      return { result: r, line: `Searched ${r.searches.map((s) => `${s.library} (${s.found})`).join(", ")}: ${r.sources} sources, ${r.screen.include ?? 0} included, ${r.screen.borderline ?? 0} borderline` +
        (r.failed.length ? `. Didn't answer: ${r.failed.join(", ")}` : "") };
    }
    case "screen_sources": {
      const r = await screenCore(projectId, "");
      return { result: r, line: r.screened ? `Screened ${r.screened} sources: ${r.include} in, ${r.exclude} out` : "Nothing waiting to be screened" };
    }
    case "extract_evidence": {
      const r = await extractCore(projectId, { max: Number(a.max_sources ?? 8) || 8, keys: (a.keys as string[]) ?? undefined, model });
      return { result: r, line: r.extracted ? `Extracted ${r.findings} findings from ${r.extracted} sources` : String(r.note) };
    }
  }
  return { result: "Unknown tool", line: "" };
}

export async function chatLoad(deckId: string): Promise<{ display: Line[] }> {
  const sb = await supabaseServer();
  return { display: (await load(sb, deckId)).display };
}

export async function chatClear(deckId: string): Promise<{ ok: boolean }> {
  const { c, sb } = await ctx(deckId);
  await store(sb, deckId, c.userId, { messages: [], display: [] });
  return { ok: true };
}

export async function chatSend(deckId: string, text: string, deck: Deck, model = ""): Promise<ChatOut> {
  try {
    const { c, sb } = await ctx(deckId);
    const row = await load(sb, deckId);
    const t = text.trim().slice(0, 4000);
    if (!t) return { ok: false, error: "Write a message first." };
    // An unanswered question or an interrupted step: close its tool calls so the conversation stays valid.
    for (const p of row.pending ?? []) row.messages.push({ role: "tool", tool_call_id: p.id, content: p.name === "ask_user" ? "Asked. The person's answer follows." : "Not run: the person sent a new message first." });
    row.pending = [];
    row.messages.push({ role: "user", content: t });
    row.display.push({ role: "user", text: t, at: now() });
    await store(sb, deckId, c.userId, row);
    return await chatStep(deckId, deck, model);
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
}

export async function chatStep(deckId: string, deck: Deck, model = ""): Promise<ChatOut> {
  try {
    const { c, sb, projectId, project, saved } = await ctx(deckId);
    // A template chosen on the Template step, or in this chat, wins over an older copy of the deck in the browser.
    if (saved.template && JSON.stringify(saved.template) !== JSON.stringify((deck as { template?: unknown }).template)) deck = { ...deck, theme: saved.theme, template: saved.template } as Deck;
    const row = await load(sb, deckId);
    // 1. Research tools the model asked for last time run now, one call each, with the person's access.
    if (row.pending?.length) {
      const rest: Pending[] = [];
      const p_ran = row.pending.map((x) => x.name);
      for (const p of row.pending) {
        if (p.name === "ask_user") {
          const q = String(p.args?.question ?? "").slice(0, 500);
          const opts = ((p.args?.options as string[]) ?? []).map((o) => String(o).slice(0, 60)).slice(0, 5);
          row.display.push({ role: "question", text: q, options: opts, at: now() });
          rest.push(p); // answered by the person's next message
          continue;
        }
        row.display.push({ role: "step", text: `${LABEL[p.name] ?? p.name}…`, at: now() });
        try {
          const { result, line } = await runTool(projectId, p, model);
          row.display[row.display.length - 1] = { role: "step", text: `${AGENT[p.name] ?? "Agent"}: ${line || p.name}`, at: now() };
          row.messages.push({ role: "tool", tool_call_id: p.id, content: JSON.stringify(result).slice(0, 5000) });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          row.display[row.display.length - 1] = { role: "error", text: `${(LABEL[p.name] ?? p.name).replace(/^\w+ agent: /, "")} didn't work: ${msg.slice(0, 300)}`, at: now() };
          row.messages.push({ role: "tool", tool_call_id: p.id, content: `Failed: ${msg.slice(0, 500)}` });
        }
      }
      row.pending = rest;
      await store(sb, deckId, c.userId, row);
      let restyled: Deck | null = null;
      if (p_ran.includes("set_template") || p_ran.includes("rename_project")) {
        // The template or the name changed in the database; the browser's copy takes them so its next save keeps them.
        const { data: d2 } = await sb.from("decks").select("spec").eq("id", deckId).single();
        const sp = (d2?.spec ?? {}) as { theme?: Deck["theme"]; template?: unknown; title?: string };
        restyled = { ...deck, theme: sp.theme ?? deck.theme, template: sp.template, title: sp.title ?? deck.title } as Deck;
      }
      return { ok: true, display: row.display, deck: restyled, done: rest.length > 0 };
    }
    // 2. Otherwise one model step: deck tools run in the engine; research tools come back as pending.
    const { sources, evidence } = await context(sb, projectId);
    const r = await engine<{ messages: Msg[]; deck: Deck | null; pending: Pending[]; reply: string | null; actions: string[];
      calls: { task: string; model: string; cost_usd: number; ok: boolean }[] }>("/agent/step", {
      messages: recent(row.messages), deck, project: { name: project.name, status: project.status, brief: project.brief },
      sources, evidence, knowledge: await forAgents(sb, c.org.id, projectId), template: await templateForAgents(c.org.id, project.brief ?? {}), brief: {}, confidential: project.confidential ?? true, ...(await routing(c.org.id, { agent: model, write: model })),
    });
    row.messages.push(...r.messages);
    for (const a of r.actions) row.display.push({ role: "step", text: a, at: now() });
    const said = r.messages.filter((m) => m.role === "assistant" && m.content && m.tool_calls?.length).map((m) => m.content!.trim()).filter(Boolean);
    for (const s of said) row.display.push({ role: "assistant", text: s.slice(0, 3000), at: now() });
    if (r.reply) row.display.push({ role: "assistant", text: r.reply.slice(0, 6000), at: now() });
    row.pending = r.pending;
    await store(sb, deckId, c.userId, row);
    await sb.rpc("log_model_calls", { p_project: projectId, p_calls: r.calls });
    if (r.deck) await sb.from("deck_events").insert({ deck_id: deckId, kind: "chat", actor_name: c.email.split("@")[0].slice(0, 60), detail: { actions: r.actions.slice(0, 20) } });
    return { ok: true, display: row.display, deck: r.deck, done: !r.pending.length };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
}
