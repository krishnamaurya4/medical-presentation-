"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export async function createProject(fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create projects.");
  const sb = await supabaseServer();
  const name = String(fd.get("name") ?? "").trim();
  if (name.length < 3) throw new Error("Give the project a name.");
  const { data, error } = await sb.from("projects").insert({
    org_id: c.org.id, name, industry: String(fd.get("industry") ?? "Pharma"), study: String(fd.get("study") ?? ""),
    team: String(fd.get("team") ?? ""), folder_id: (fd.get("folder") as string) || null,
    brief: { objective: "", audience: "", country: "India", cutoff: new Date().toISOString().slice(0, 10), approved: "" },
  }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/p/${data.id}/template`);
}

export async function createFolder(fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create folders.");
  const sb = await supabaseServer();
  await sb.from("folders").insert({ org_id: c.org.id, name: String(fd.get("name") ?? "").trim() || "New folder", parent_id: (fd.get("parent") as string) || null });
  revalidatePath("/projects");
}

/** A sample project with sources, findings, a search log and a finished draft deck, to see every screen working. */
export async function createDemo() {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create projects.");
  const { DEMO_BRIEF, demoDeck, demoFindings, demoRecords, demoSearches } = await import("@/lib/demo");
  const sb = await supabaseServer();
  const { data: p, error } = await sb.from("projects").insert({ org_id: c.org.id, name: "Demo: SGLT2 heart and kidney deck (sample data)", industry: "Pharma",
    study: "SGLT2 inhibitors", status: "Writing", brief: DEMO_BRIEF, confidential: true }).select("id").single();
  if (error || !p) throw new Error(error?.message ?? "The demo project couldn't be made.");
  const round = Math.floor(Date.now() / 1000);
  await sb.from("searches").insert(demoSearches.map((s) => ({ ...s, project_id: p.id, round })));
  const { data: recs } = await sb.from("records").insert(demoRecords().map((r) => ({ ...r, project_id: p.id }))).select("id,key");
  const byKey = new Map((recs ?? []).map((r) => [r.key, r.id]));
  await sb.from("evidence").insert(demoFindings().map((f, i) => ({ project_id: p.id, record_id: byKey.get(f.key), claim: f.claim, passage: f.passage, numbers: f.numbers,
    review: i % 3 === 2 ? "Waiting" : "Accepted", model: "demo" })).filter((x) => x.record_id));
  const spec = demoDeck(c.org.brand_on_slides ? c.org.name : "Client");
  const { data: deck } = await sb.from("decks").insert({ project_id: p.id, spec }).select("id").single();
  if (deck) await sb.from("deck_versions").insert({ deck_id: deck.id, version: 1, spec, note: "Demo deck", created_by: c.userId });
  redirect(`/p/${p.id}/slides`);
}

// ---------------- Rename, edit, duplicate, archive and delete
const STATUSES = ["Draft", "Research", "Writing", "Medical review", "MLR review", "Approved", "Archived"];
const INDUSTRIES = ["Pharma", "CRO", "CME", "Hospital"];
export type Res = { ok: boolean; error?: string };
const bad = (e: unknown): Res => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

async function log(orgId: string, action: string, target: string, detail: Record<string, unknown> = {}) {
  const sb = await supabaseServer();
  await sb.rpc("log_audit", { p_org: orgId, p_action: action, p_target: target, p_detail: detail });
}

/** Renames a project, and its deck title too when the deck still carries the old name. */
export async function renameProject(id: string, name: string): Promise<Res> {
  try {
    const c = await getCtx();
    const n = name.trim().replace(/\s+/g, " ").slice(0, 140);
    if (n.length < 2) throw new Error("Give it a name of at least 2 characters.");
    const sb = await supabaseServer();
    const { data: old } = await sb.from("projects").select("name").eq("id", id).single();
    const { error, count } = await sb.from("projects").update({ name: n, updated_at: new Date().toISOString() }, { count: "exact" }).eq("id", id);
    if (error) throw new Error(error.message);
    if (!count) throw new Error("Your role can't rename this project.");
    const { data: d } = await sb.from("decks").select("id,spec").eq("project_id", id).maybeSingle();
    if (d && old && ((d.spec as { title?: string }).title ?? "") === old.name) await sb.from("decks").update({ spec: { ...(d.spec as object), title: n } }).eq("id", d.id);
    await log(c.org.id, "project.rename", id, { from: old?.name, to: n });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) { return bad(e); }
}

export async function updateProject(id: string, fd: FormData): Promise<Res> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 140);
    if (fd.has("name")) { if (name.length < 2) throw new Error("Give it a name of at least 2 characters."); patch.name = name; }
    const ind = String(fd.get("industry") ?? ""); if (INDUSTRIES.includes(ind)) patch.industry = ind;
    const st = String(fd.get("status") ?? ""); if (STATUSES.includes(st)) patch.status = st;
    if (fd.has("study")) patch.study = String(fd.get("study")).trim().slice(0, 140);
    if (fd.has("team")) patch.team = String(fd.get("team")).trim().slice(0, 80);
    if (fd.has("folder")) patch.folder_id = String(fd.get("folder")) || null;
    const { error, count } = await sb.from("projects").update(patch, { count: "exact" }).eq("id", id);
    if (error) throw new Error(error.message);
    if (!count) throw new Error("Your role can't change this project.");
    await log(c.org.id, "project.edit", id, patch);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) { return bad(e); }
}

export async function setStatus(id: string, status: string): Promise<Res> {
  const fd = new FormData(); fd.set("status", status);
  return updateProject(id, fd);
}

/** A copy with the brief, sources, findings and slides, as a new draft. Versions, approvals and comments stay with the original. */
export async function duplicateProject(id: string): Promise<Res & { id?: string }> {
  try {
    const c = await getCtx();
    if (!c.can("create")) throw new Error("Your role can't create projects.");
    const sb = await supabaseServer();
    const { data: p } = await sb.from("projects").select("*").eq("id", id).single();
    if (!p) throw new Error("Project not found.");
    const { data: np, error } = await sb.from("projects").insert({ org_id: p.org_id, folder_id: p.folder_id, name: `${p.name} (copy)`.slice(0, 140), industry: p.industry,
      study: p.study, team: p.team, status: "Draft", brief: p.brief, confidential: p.confidential }).select("id").single();
    if (error || !np) throw new Error(error?.message ?? "Not copied");
    const { data: recs } = await sb.from("records").select("id,key,data,screen,screen_reason,access").eq("project_id", id).limit(2000);
    const map = new Map<string, string>();
    for (let i = 0; i < (recs ?? []).length; i += 200) {
      const chunk = (recs ?? []).slice(i, i + 200);
      const { data: ins } = await sb.from("records").insert(chunk.map(({ id: _x, ...r }) => ({ ...r, project_id: np.id }))).select("id,key");
      for (const r of ins ?? []) { const o = chunk.find((x) => x.key === r.key); if (o) map.set(o.id, r.id); }
    }
    const { data: ev } = await sb.from("evidence").select("record_id,claim,passage,numbers,review,model").eq("project_id", id).limit(3000);
    const rows = (ev ?? []).filter((e) => map.has(e.record_id)).map((e) => ({ ...e, record_id: map.get(e.record_id), project_id: np.id }));
    for (let i = 0; i < rows.length; i += 300) await sb.from("evidence").insert(rows.slice(i, i + 300));
    const { data: d } = await sb.from("decks").select("spec,cite_style").eq("project_id", id).maybeSingle();
    if (d) {
      const { data: nd } = await sb.from("decks").insert({ project_id: np.id, spec: d.spec, cite_style: d.cite_style }).select("id").single();
      if (nd) await sb.from("deck_versions").insert({ deck_id: nd.id, version: 1, spec: d.spec, note: `Copied from "${p.name}"`, created_by: c.userId });
    }
    const { data: pk } = await sb.from("project_knowledge").select("item_id").eq("project_id", id);
    if (pk?.length) await sb.from("project_knowledge").insert(pk.map((x) => ({ project_id: np.id, item_id: x.item_id })));
    await log(c.org.id, "project.duplicate", np.id, { from: id });
    revalidatePath("/", "layout");
    return { ok: true, id: np.id };
  } catch (e) { return bad(e); }
}

/** Deletes a project and everything in it. The person types the project's name to confirm. */
export async function deleteProject(id: string, typed: string): Promise<Res> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    const { data: p } = await sb.from("projects").select("name").eq("id", id).single();
    if (!p) throw new Error("Project not found.");
    if (typed.trim() !== p.name.trim()) throw new Error("The name you typed doesn't match, so nothing was deleted.");
    const { error, count } = await sb.from("projects").delete({ count: "exact" }).eq("id", id);
    if (error) throw new Error(error.message);
    if (!count) throw new Error("Your role can't delete this project.");
    await log(c.org.id, "project.delete", id, { name: p.name });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) { return bad(e); }
}

export async function renameFolder(id: string, fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't change folders.");
  const sb = await supabaseServer();
  const name = String(fd.get("name") ?? "").trim().slice(0, 80);
  if (name) await sb.from("folders").update({ name }).eq("id", id);
  revalidatePath("/projects");
}

/** Deletes a folder. Its projects stay, outside any folder. */
export async function deleteFolder(id: string) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't change folders.");
  const sb = await supabaseServer();
  await sb.from("folders").delete().eq("id", id);
  revalidatePath("/projects");
  redirect("/projects");
}
