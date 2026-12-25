"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { LIB_KEYS, LIBS, type Plan } from "@/lib/libraries";
import { makePlanCore, routing, runSearchCore } from "@/lib/research";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";


export async function makePlan(id: string, fd: FormData) {
  let err = "";
  try { await makePlanInner(id, String(fd.get("model") ?? "")); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  redirect(`/p/${id}/research${err ? `?err=${encodeURIComponent(err.slice(0, 400))}` : ""}`);
}

async function makePlanInner(id: string, model: string) {
  await makePlanCore(id, model);
  revalidatePath(`/p/${id}/research`);
}

export async function runSearch(id: string, fd: FormData) {
  let msg = "";
  try { msg = `ok=${encodeURIComponent(await runSearchInner(id, fd))}`; } catch (e) { msg = `err=${encodeURIComponent((e instanceof Error ? e.message : String(e)).slice(0, 400))}`; }
  redirect(`/p/${id}/research?${msg}`);
}

async function runSearchInner(id: string, fd: FormData): Promise<string> {
  const libs = LIB_KEYS.filter((l) => fd.get(l) === "on");
  const custom = Object.fromEntries(LIBS.map((l) => [l.key, String(fd.get(`q_${l.key}`) ?? "")]).filter(([, v]) => v.trim()));
  const r = await runSearchCore(id, libs, custom);
  revalidatePath(`/p/${id}/research`);
  revalidatePath(`/p/${id}/evidence`);
  return `Searches finished (${r.searches.map((s) => `${s.library} ${s.found}`).join(", ") || "nothing found"}). ${r.sources} sources after merging duplicates, ${r.new_sources} new, are on the Evidence tab.` +
    (r.failed.length ? ` These libraries didn't answer, so try them again later: ${r.failed.join(", ")}.` : "");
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
  const builtins = ["search_pubmed", "search_europepmc", "search_ctgov", "search_openalex", "search_semanticscholar", "search_preprints"].filter((b) => fd.get(b) === "on");
  const picked = new Set(fd.getAll("lib").map(String));
  let connections: { name: string; url: string; header: string; secret: string }[] = [];
  if (picked.size) {
    const { data, error } = await sb.rpc("library_connections_for_run", { p_project: id });
    if (error) throw new Error(error.message);
    connections = (data ?? []).filter((x: { name: string; kind: string }) => x.kind === "mcp" && picked.has(x.name));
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
