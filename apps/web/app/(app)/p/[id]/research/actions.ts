"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

type Plan = { concepts: { name: string; terms: string[]; mesh?: string[] }[]; pubmed: string; europepmc?: string; ctgov?: string;
  include_types?: string[]; years?: (number | null)[]; questions?: string[] };

/** The organisation's model defaults, with the person's pick for this run on top. The engine ignores a pick that the task doesn't allow. */
async function routing(orgId: string, pick: Record<string, string> = {}) {
  const sb = await supabaseServer();
  const { data } = await sb.from("model_settings").select("routes,limit_per_run_usd").eq("org_id", orgId).maybeSingle();
  const routes = { ...((data?.routes ?? {}) as Record<string, string>) };
  for (const [k, v] of Object.entries(pick)) if (/^[a-z0-9-]{1,40}$/.test(v)) routes[k] = v;
  return { routes, limit_usd: Number(data?.limit_per_run_usd ?? 5) };
}

export async function makePlan(id: string, fd: FormData) {
  let err = "";
  try { await makePlanInner(id, String(fd.get("model") ?? "")); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  redirect(`/p/${id}/research${err ? `?err=${encodeURIComponent(err.slice(0, 400))}` : ""}`);
}

async function makePlanInner(id: string, model: string) {
  const c = await getCtx();
  if (!c.can("agents")) throw new Error("Your role can't run agents.");
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const r = await engine<{ plan: Plan; calls: { task: string; model: string; cost_usd: number; ok: boolean }[] }>(
    "/research/plan", { brief: p?.brief ?? {}, confidential: p?.confidential ?? true, ...(await routing(c.org.id, { terms: model })) });
  await sb.from("projects").update({ brief: { ...(p?.brief ?? {}), plan: r.plan }, status: "Research" }).eq("id", id);
  await sb.rpc("log_model_calls", { p_project: id, p_calls: r.calls });
  revalidatePath(`/p/${id}/research`);
}

export async function runSearch(id: string, fd: FormData) {
  let err = "";
  try { await runSearchInner(id, fd); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  redirect(`/p/${id}/research${err ? `?err=${encodeURIComponent(err.slice(0, 400))}` : "?ran=1"}`);
}

async function runSearchInner(id: string, fd: FormData) {
  const c = await getCtx();
  if (!c.can("agents")) throw new Error("Your role can't run agents.");
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief").eq("id", id).single();
  const plan = (p?.brief as { plan?: Plan })?.plan;
  if (!plan) throw new Error("Make the search plan first.");
  const libs = ["pubmed", "europepmc", "ctgov"].filter((l) => fd.get(l) === "on");
  const q: Record<string, string | undefined> = { pubmed: String(fd.get("q_pubmed") ?? plan.pubmed), europepmc: String(fd.get("q_europepmc") ?? plan.europepmc ?? ""), ctgov: String(fd.get("q_ctgov") ?? plan.ctgov ?? "") };
  const [y0, y1] = plan.years ?? [];
  const r = await engine<{ log: { searches: { library: string; query: string; total: number; retrieved: number }[] }; records: { key?: string; access: string }[]; screen: { include: string[]; borderline: string[]; exclude: string[] } | null; failed: string[] }>(
    "/search", {
      queries: libs.filter((l) => q[l]).map((l) => ({ library: l, query: q[l], max_results: 200, date_from: y0 ? String(y0) : null, date_to: y1 ? String(y1) : null })),
      year_from: y0 ?? null, year_to: y1 ?? null, include_types: plan.include_types ?? [],
      concept_groups: plan.concepts.map((x) => [...x.terms, ...(x.mesh ?? [])]),
    });
  const round = Date.now();
  await sb.from("searches").insert(r.log.searches.map((s) => ({ project_id: id, library: s.library, query: s.query, total: s.total, retrieved: s.retrieved, round: Math.floor(round / 1000) })));
  const keyOf = (rec: Record<string, string>) => (rec.doi ? rec.doi.toLowerCase() : rec.pmid ? `pmid:${rec.pmid}` : rec.nct_id ? `nct:${rec.nct_id}` : `${rec.source}:${rec.source_id}`);
  const status = (k: string) => (r.screen?.include.includes(k) ? "include" : r.screen?.exclude.includes(k) ? "exclude" : "borderline");
  const rows = r.records.map((rec) => { const k = keyOf(rec as unknown as Record<string, string>); return { project_id: id, key: k, data: rec, screen: status(k), access: rec.access }; });
  for (let i = 0; i < rows.length; i += 200) await sb.from("records").upsert(rows.slice(i, i + 200), { onConflict: "project_id,key" });
  revalidatePath(`/p/${id}/research`);
  revalidatePath(`/p/${id}/evidence`);
}


/** The explore agent: searches the chosen libraries, proposes sources, and the engine keeps only ones it can verify. */
export async function runExplore(id: string, fd: FormData) {
  let msg = "";
  try { msg = `ok=${encodeURIComponent(await exploreInner(id, fd))}`; } catch (e) { msg = `err=${encodeURIComponent((e instanceof Error ? e.message : String(e)).slice(0, 400))}`; }
  redirect(`/p/${id}/research?${msg}`);
}

async function exploreInner(id: string, fd: FormData): Promise<string> {
  const c = await getCtx();
  if (!c.can("agents")) throw new Error("Your role can't run agents.");
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const plan = (p?.brief as { plan?: Plan })?.plan;
  const builtins = ["search_pubmed", "search_europepmc", "search_ctgov"].filter((b) => fd.get(b) === "on");
  const picked = new Set(fd.getAll("lib").map(String));
  let connections: { name: string; url: string; header: string; secret: string }[] = [];
  if (picked.size) {
    const { data, error } = await sb.rpc("library_connections_for_run", { p_project: id });
    if (error) throw new Error(error.message);
    connections = (data ?? []).filter((x: { name: string }) => picked.has(x.name));
  }
  if (!builtins.length && !connections.length) throw new Error("Pick at least one library to search.");
  const brief = { ...((p?.brief ?? {}) as Record<string, unknown>) }; delete brief.plan;
  const r = await engine<{ records: { key?: string; access: string }[]; unverified: unknown[]; log: { tool: string; args: unknown; ok: boolean; total: number | null }[];
    summary: string; warnings: string[]; screen: { include: string[]; borderline: string[]; exclude: string[] } | null; calls: { task: string; model: string; cost_usd: number; ok: boolean }[]; spent_usd: number }>(
    "/research/explore", {
      brief, confidential: p?.confidential ?? true, ...(await routing(c.org.id, { explore: String(fd.get("model") ?? "") })),
      connections, builtins, concept_groups: (plan?.concepts ?? []).map((x) => [...x.terms, ...(x.mesh ?? [])]),
    });
  const round = Math.floor(Date.now() / 1000);
  if (r.log.length) await sb.from("searches").insert(r.log.map((l) => ({ project_id: id, library: `agent: ${l.tool}`.slice(0, 80), query: JSON.stringify(l.args).slice(0, 2000), total: l.total ?? 0, retrieved: l.ok ? 1 : 0, round })));
  const keyOf = (rec: Record<string, string>) => (rec.doi ? rec.doi.toLowerCase() : rec.pmid ? `pmid:${rec.pmid}` : rec.nct_id ? `nct:${rec.nct_id}` : `${rec.source}:${rec.source_id}`);
  const status = (k: string) => (r.screen?.include.includes(k) ? "include" : r.screen?.exclude.includes(k) ? "exclude" : "borderline");
  const { data: existing } = await sb.from("records").select("key").eq("project_id", id);
  const have = new Set((existing ?? []).map((x) => x.key));
  const rows = r.records.map((rec) => { const k = keyOf(rec as unknown as Record<string, string>); return { project_id: id, key: k, data: rec, screen: status(k), screen_reason: "Found by the explore agent", access: rec.access }; })
    .filter((x) => !have.has(x.key));
  if (rows.length) await sb.from("records").insert(rows);
  await sb.rpc("log_model_calls", { p_project: id, p_calls: r.calls });
  revalidatePath(`/p/${id}/evidence`);
  const warn = r.warnings.length ? ` Note: ${r.warnings.join("; ")}.` : "";
  return `The explore agent ran ${r.log.length} searches and found ${r.records.length} verified sources, ${rows.length} of them new. ` +
    `${r.unverified.length ? `${r.unverified.length} suggestions couldn't be verified in PubMed, Crossref or ClinicalTrials.gov, so they were left out. ` : ""}` +
    `Cost about $${r.spent_usd.toFixed(2)}.${warn}`;
}
