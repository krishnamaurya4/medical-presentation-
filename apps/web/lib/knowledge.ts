import "server-only";
import type { Deck, Slide } from "./deck";
import { citeOrder } from "./deck";
import { supabaseServer } from "./supabase/server";

type SB = Awaited<ReturnType<typeof supabaseServer>>;
export type Kind = "claim" | "slide" | "reference" | "document" | "brand_rule" | "note";
export type Item = {
  id: string; kind: Kind; title: string; body: string; passage: string; source: Rec | null; slide: { slide: Slide; records: { key: string; data: Rec }[] } | null;
  avoid: string[]; product: string; area: string; tags: string[]; status: "draft" | "approved" | "retired"; approval_code: string | null;
  approved_at: string | null; expires_on: string | null; origin: Record<string, unknown>; created_at: string; updated_at: string;
};
export type Rec = { source: string; source_id: string; title: string; authors?: { family: string; given?: string }[]; journal?: string; year?: number | null;
  volume?: string; issue?: string; pages?: string; doi?: string; pmid?: string; nct_id?: string; abstract?: string; url?: string; publication_types?: string[] };

export const COLS = "id,kind,title,body,passage,source,slide,avoid,product,area,tags,status,approval_code,approved_at,expires_on,origin,created_at,updated_at";

/** The key a record is stored and cited under, the same way the engine makes it. */
export function recKey(r: Rec): string {
  return (r.doi ?? "").toLowerCase() || (r.pmid ? `pmid:${r.pmid}` : "") || (r.nct_id ? `nct:${r.nct_id}` : `${r.source}:${r.source_id}`);
}
export const libKey = (id: string) => `library:${id.slice(0, 8)}`;
export const live = (k: Pick<Item, "status" | "expires_on">) => k.status === "approved" && (!k.expires_on || k.expires_on >= new Date().toISOString().slice(0, 10));

/** A record that cites the library item itself, for a claim or document with no published reference. */
function ownRecord(k: Item, orgName: string): Rec {
  return { source: "library", source_id: k.id.slice(0, 8), title: k.title, journal: `${orgName} knowledge library${k.approval_code ? `, ${k.approval_code}` : ""}`,
    year: Number((k.approved_at ?? k.created_at).slice(0, 4)), abstract: `${k.body}\n${k.passage}`.slice(0, 12000), publication_types: [k.kind === "document" ? "Data on file" : "Approved claim"] };
}

/** Approved, unexpired items (and the project's own picks) for the agents. */
export async function forAgents(sb: SB, orgId: string, projectId: string) {
  const [{ data: items }, { data: picked }] = await Promise.all([
    sb.from("knowledge_items").select("id,kind,title,body,passage,source,avoid,product,area,tags,status,approval_code,expires_on,created_at").eq("org_id", orgId).eq("status", "approved").order("updated_at", { ascending: false }).limit(400),
    sb.from("project_knowledge").select("item_id").eq("project_id", projectId),
  ]);
  const mine = new Set((picked ?? []).map((p) => p.item_id));
  return (items ?? []).filter((k) => live(k as Item)).map((k) => {
    const src = k.source as Rec | null;
    return { id: k.id, kind: k.kind, title: k.title, body: String(k.body).slice(0, k.kind === "document" ? 3000 : 1200), avoid: k.avoid, product: k.product, area: k.area, tags: k.tags,
      approval_code: k.approval_code, expires_on: k.expires_on, in_project: mine.has(k.id), key: src ? recKey(src) : libKey(k.id),
      reference: src ? [src.title, src.journal, src.year].filter(Boolean).join(", ") : "" };
  });
}

/** Words the company's approved brand rules ban, for the deck check. */
export async function bannedWords(sb: SB, orgId: string): Promise<string[]> {
  const { data } = await sb.from("knowledge_items").select("avoid,status,expires_on").eq("org_id", orgId).eq("kind", "brand_rule").eq("status", "approved");
  return [...new Set((data ?? []).filter((r) => live(r as Item)).flatMap((r) => r.avoid as string[]))].slice(0, 200);
}

/**
 * Adds library items to a project so a deck can cite them. A claim becomes accepted evidence with its approved wording,
 * a reference or document an included source, a slide's cited records included sources. Returns each item's cite key.
 */
export async function useInProject(sb: SB, projectId: string, ids: string[], actor: string): Promise<{ id: string; title: string; kind: string; key: string }[]> {
  const { data: p } = await sb.from("projects").select("org_id,orgs(name)").eq("id", projectId).single();
  if (!p) throw new Error("Project not found.");
  const orgName = (p.orgs as unknown as { name: string })?.name ?? "Company";
  const { data: items, error } = await sb.from("knowledge_items").select(COLS).eq("org_id", p.org_id).in("id", ids.slice(0, 30));
  if (error) throw new Error(error.message);
  const out: { id: string; title: string; kind: string; key: string }[] = [];
  for (const k of (items ?? []) as Item[]) {
    if (k.status === "retired") continue;
    await sb.from("project_knowledge").upsert({ project_id: projectId, item_id: k.id }, { onConflict: "project_id,item_id", ignoreDuplicates: true });
    let key = "";
    const recs: { key: string; data: Rec }[] = [];
    if (k.kind === "claim" || k.kind === "reference" || k.kind === "document") { const r = k.source ?? ownRecord(k, orgName); key = recKey(r); recs.push({ key, data: r }); }
    if (k.kind === "slide" && k.slide) recs.push(...k.slide.records);
    for (const r of recs) {
      await sb.from("records").upsert({ project_id: projectId, key: r.key, data: r.data, screen: "include", screen_reason: `From the knowledge library (${k.title.slice(0, 80)})` }, { onConflict: "project_id,key" });
    }
    if (k.kind === "claim" && key) {
      const { data: rec } = await sb.from("records").select("id").eq("project_id", projectId).eq("key", key).single();
      const { data: has } = await sb.from("evidence").select("id").eq("project_id", projectId).eq("record_id", rec!.id).eq("claim", k.body).limit(1);
      if (!has?.length) await sb.from("evidence").insert({ project_id: projectId, record_id: rec!.id, claim: k.body.slice(0, 2000), passage: (k.passage || k.body).slice(0, 4000),
        numbers: (k.body.match(/\d+(?:\.\d+)?%?/g) ?? []).slice(0, 20), review: live(k) ? "Accepted" : "Waiting", model: "library" });
    }
    await sb.from("knowledge_events").insert({ item_id: k.id, kind: "used", actor_name: actor, detail: { project_id: projectId } });
    out.push({ id: k.id, title: k.title, kind: k.kind, key });
  }
  return out;
}

/** Snapshot a slide with the records it cites, so it can be reused in any project. */
export async function slideSnapshot(sb: SB, projectId: string, slide: Slide): Promise<{ slide: Slide; records: { key: string; data: Rec }[] }> {
  const keys = Object.keys(citeOrder({ title: "", slides: [slide] } as unknown as Deck));
  const { data } = keys.length ? await sb.from("records").select("key,data").eq("project_id", projectId).in("key", keys) : { data: [] };
  return { slide, records: (data ?? []).map((r) => ({ key: r.key, data: r.data as Rec })) };
}
