import "server-only";
import { engine } from "./engine";
import { LIB_KEYS, LIBS, libName, type Plan } from "./libraries";
import { getCtx } from "./org";
import { supabaseServer } from "./supabase/server";

/** Research steps shared by the research page and the chat. Each runs with the signed-in person's own access. */
type Call = { task: string; model: string; cost_usd: number; ok: boolean };

export async function routing(orgId: string, pick: Record<string, string> = {}) {
  const sb = await supabaseServer();
  const { data } = await sb.from("model_settings").select("routes,limit_per_run_usd").eq("org_id", orgId).maybeSingle();
  const routes = { ...((data?.routes ?? {}) as Record<string, string>) };
  for (const [k, v] of Object.entries(pick)) if (v && /^[a-z0-9-]{1,40}$/.test(v)) routes[k] = v;
  return { routes, limit_usd: Number(data?.limit_per_run_usd ?? 5) };
}

async function agentCtx() {
  const c = await getCtx();
  if (!c.can("agents")) throw new Error("Your role can't run agents.");
  return c;
}

export const keyOf = (rec: Record<string, string>) =>
  rec.doi ? rec.doi.toLowerCase() : rec.pmid ? `pmid:${rec.pmid}` : rec.nct_id ? `nct:${rec.nct_id}` : `${rec.source}:${rec.source_id}`;
export const conceptGroups = (plan?: Plan) => (plan?.concepts ?? []).map((x) => [...x.terms, ...(x.mesh ?? [])]);

export async function makePlanCore(id: string, model = ""): Promise<Plan> {
  const c = await agentCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const r = await engine<{ plan: Plan; calls: Call[] }>("/research/plan", { brief: p?.brief ?? {}, confidential: p?.confidential ?? true, ...(await routing(c.org.id, { terms: model })) });
  await sb.from("projects").update({ brief: { ...(p?.brief ?? {}), plan: r.plan }, status: "Research" }).eq("id", id);
  await sb.rpc("log_model_calls", { p_project: id, p_calls: r.calls });
  return r.plan;
}

export async function runSearchCore(id: string, libs: string[], custom: Record<string, string> = {}) {
  await agentCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief").eq("id", id).single();
  const plan = (p?.brief as { plan?: Plan })?.plan;
  if (!plan && !Object.values(custom).some((v) => v.trim())) throw new Error("Make the search plan first, or type your own query for a library.");
  const q: Record<string, string> = Object.fromEntries(LIBS.map((l) => [l.key, String(custom[l.key] ?? (plan ? l.query(plan) : "")).trim()]));
  let use = libs.filter((l) => LIB_KEYS.includes(l) && q[l]);
  if (!use.length) throw new Error("Tick at least one library and give it a query.");
  // Licensed libraries: the organisation's keys come from Vault for this one search and are never stored or shown.
  const keys: Record<string, string> = {};
  const skipped: string[] = [];
  if (use.some((l) => LIBS.find((x) => x.key === l)?.keyed)) {
    const { data: conns } = await sb.rpc("library_connections_for_run", { p_project: id });
    for (const c of (conns ?? []) as { kind: string; provider: string; secret: string }[]) if (c.kind === "apikey" && c.secret) keys[c.provider] = c.secret;
    skipped.push(...use.filter((l) => LIBS.find((x) => x.key === l)?.keyed && !keys[l]).map(libName));
    use = use.filter((l) => !LIBS.find((x) => x.key === l)?.keyed || keys[l]);
    if (!use.length) throw new Error("Add the API key for that library on the Libraries page first.");
  }
  const [y0, y1] = plan?.years ?? [];
  const r = await engine<{ log: { searches: { library: string; query: string; total: number; retrieved: number }[] }; records: { access: string }[];
    screen: { include: string[]; borderline: string[]; exclude: string[] } | null; failed: string[] }>("/search", {
    queries: use.map((l) => ({ library: l, query: q[l], max_results: 200, date_from: y0 ? String(y0) : null, date_to: y1 ? String(y1) : null })),
    year_from: y0 ?? null, year_to: y1 ?? null, include_types: plan?.include_types ?? [], concept_groups: conceptGroups(plan), keys,
  });
  const round = Math.floor(Date.now() / 1000);
  if (r.log.searches.length) await sb.from("searches").insert(r.log.searches.map((s) => ({ project_id: id, library: s.library, query: s.query, total: s.total, retrieved: s.retrieved, round })));
  const status = (k: string) => (r.screen?.include.includes(k) ? "include" : r.screen?.exclude.includes(k) ? "exclude" : "borderline");
  const { data: existing } = await sb.from("records").select("key,screen,screen_reason").eq("project_id", id);
  const had = new Map((existing ?? []).map((x) => [x.key, x]));
  // A person's or a model's earlier screening decision is kept; only new sources get the rule-based status.
  const rows = r.records.map((rec) => { const k = keyOf(rec as unknown as Record<string, string>); const old = had.get(k);
    return { project_id: id, key: k, data: rec, screen: old && old.screen_reason ? old.screen : status(k), access: rec.access }; });
  for (let i = 0; i < rows.length; i += 200) await sb.from("records").upsert(rows.slice(i, i + 200), { onConflict: "project_id,key" });
  const counts = { include: 0, borderline: 0, exclude: 0 } as Record<string, number>;
  rows.forEach((x) => (counts[x.screen] = (counts[x.screen] ?? 0) + 1));
  return { searches: r.log.searches.map((s) => ({ library: libName(s.library), query: s.query, found: s.total })), sources: rows.length,
    new_sources: rows.filter((x) => !had.has(x.key)).length, screen: counts,
    failed: [...r.failed.map((f) => libName(f.split(":")[0])), ...skipped.map((x) => `${x} (no API key yet)`)] };
}

/** Claude screens borderline and unscreened sources against the brief, with a reason for each. */
export async function screenCore(id: string, model = "", limit = 60) {
  const c = await agentCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const plan = (p?.brief as { plan?: Plan })?.plan;
  const { data: recs } = await sb.from("records").select("id,key,data").eq("project_id", id).in("screen", ["borderline", "pending"]).limit(limit);
  if (!recs?.length) return { screened: 0, include: 0, exclude: 0, note: "Nothing is waiting to be screened." };
  const brief = { ...((p?.brief ?? {}) as Record<string, unknown>) }; delete brief.plan;
  const r = await engine<{ decisions: Record<string, { decision: string; reason: string }>; calls: Call[] }>("/research/screen", {
    brief: { ...brief, questions: plan?.questions ?? [] }, records: recs.map((x) => x.data), concept_groups: conceptGroups(plan),
    confidential: p?.confidential ?? true, ...(await routing(c.org.id, { screen: model })),
  });
  let inc = 0, exc = 0;
  for (const x of recs) {
    const d = r.decisions[x.key];
    if (!d) continue;
    const screen = d.decision === "include" ? "include" : d.decision === "exclude" ? "exclude" : "borderline";
    if (screen === "include") inc++; else if (screen === "exclude") exc++;
    await sb.from("records").update({ screen, screen_reason: `AI: ${d.reason}`.slice(0, 300) }).eq("id", x.id);
  }
  await sb.rpc("log_model_calls", { p_project: id, p_calls: r.calls });
  return { screened: recs.length, include: inc, exclude: exc, still_borderline: recs.length - inc - exc };
}

/** Findings with exact passages from included sources that have none yet. The engine rejects passages not in the source. */
export async function extractCore(id: string, opts: { max?: number; keys?: string[]; model?: string } = {}) {
  const c = await agentCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const brief = (p?.brief ?? {}) as Record<string, unknown> & { plan?: Plan };
  const question = (brief.plan?.questions ?? []).join(" ") || String(brief.objective ?? "");
  const [{ data: recs }, { data: ev }] = await Promise.all([
    sb.from("records").select("id,key,data").eq("project_id", id).eq("screen", "include").limit(300),
    sb.from("evidence").select("record_id").eq("project_id", id),
  ]);
  const done = new Set((ev ?? []).map((e) => e.record_id));
  const want = new Set(opts.keys ?? []);
  const todo = (recs ?? []).filter((r) => !done.has(r.id) && (!want.size || want.has(r.key)) && ((r.data as { abstract?: string }).abstract ?? "").length > 200)
    .slice(0, Math.max(1, Math.min(opts.max ?? 8, 12)));
  if (!todo.length) return { extracted: 0, findings: 0, note: "Every included source with an abstract already has findings, or none is included yet." };
  const rt = await routing(c.org.id, { extract: opts.model ?? "" });
  let findings = 0; const failed: string[] = []; const calls: Call[] = [];
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(todo.slice(i, i + 4).map(async (r) => {
      const d = r.data as { title?: string; abstract?: string };
      try {
        const out = await engine<{ evidence: { findings: { claim: string; passage: string; numbers?: string[] }[]; model: string }; calls: Call[] }>("/research/extract", {
          brief: {}, question, record: r.data, text: `${d.title ?? ""}\n\n${d.abstract ?? ""}`, confidential: p?.confidential ?? true, ...rt });
        calls.push(...out.calls);
        const rows = (out.evidence.findings ?? []).map((f) => ({ project_id: id, record_id: r.id, claim: f.claim.slice(0, 1000), passage: f.passage.slice(0, 3000),
          numbers: (f.numbers ?? []).map(String).slice(0, 20), model: out.evidence.model }));
        if (rows.length) { await sb.from("evidence").insert(rows); findings += rows.length; }
      } catch (e) { failed.push(`${r.key}: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`); }
    }));
  }
  await sb.rpc("log_model_calls", { p_project: id, p_calls: calls });
  return { extracted: todo.length - failed.length, findings, failed, note: "Findings wait for a person's review on the Evidence tab; they can be used in drafts now." };
}
