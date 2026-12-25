"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { signedUrl } from "@/lib/files";
import type { Theme } from "@/lib/deck";
import { applyTemplate } from "@/lib/template-apply";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export type Analysis = {
  size: [number, number]; colors: Record<string, string>; fonts: { heading: string; body: string }; theme: Theme;
  use: Record<string, { index: number; name: string }>; logo: string | null; layouts: { index: number; name: string }[];
  examples: { slides: number; titles: string[]; title_words: number | null; title_case: string | null; lines_per_slide: number | null };
  warnings: string[]; style: string;
};
export type { Choice } from "@/lib/template-apply";

/** Back to the project's Template step, or to the Templates page when there's no project. */
const back = (id: string, q: string) => redirect(id ? `/p/${id}/template?${q}` : `/templates?${q}`);

/** Reads an uploaded PowerPoint template and keeps it for the whole organisation. */
export async function addOwn(projectId: string, fd: FormData) {
  const c = await getCtx();
  let q = "";
  try {
    if (!c.can("edit")) throw new Error("Your role can't add templates.");
    const path = String(fd.get("path") ?? "");
    if (!path.startsWith(`${c.org.id}/templates/`) || !/\.pptx$/.test(path)) throw new Error("Upload a .pptx file first. If yours is a .potx, open it in PowerPoint and save it as .pptx.");
    const a = await engine<Analysis>("/template/analyze", { url: await signedUrl(path) });
    const name = (String(fd.get("name") ?? "").trim() || String(fd.get("path_name") ?? "").replace(/\.pptx$/i, "") || "Company template").slice(0, 120);
    const sb = await supabaseServer();
    const { data, error } = await sb.from("deck_templates").insert({ org_id: c.org.id, name, file_path: path, analysis: a, created_by: c.userId }).select("id").single();
    if (error || !data) throw new Error(error?.message ?? "Not saved");
    await sb.rpc("log_audit", { p_org: c.org.id, p_action: "template.add", p_target: data.id, p_detail: { name } });
    q = `added=${data.id}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath(projectId ? `/p/${projectId}/template` : "/templates");
  back(projectId, q);
}

/** Applies a template to the project: the agents follow its slide plan, and the deck takes its look. */
export async function chooseTemplate(projectId: string, choice: { kind: "builtin"; key: string } | { kind: "own"; id: string }) {
  let q = "";
  try {
    const picked = await applyTemplate(projectId, choice);
    q = `ok=${encodeURIComponent(`Using "${picked.name}". The agents follow its slide plan, and the slides take its look.`)}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath(projectId ? `/p/${projectId}` : "/templates", "layout");
  back(projectId, q);
}

export async function removeOwn(projectId: string, id: string) {
  await getCtx();
  const sb = await supabaseServer();
  const { data: t } = await sb.from("deck_templates").select("file_path").eq("id", id).single();
  const { error, count } = await sb.from("deck_templates").delete({ count: "exact" }).eq("id", id);
  if (!error && count && t) await sb.storage.from("files").remove([t.file_path]);
  revalidatePath(projectId ? `/p/${projectId}/template` : "/templates");
  back(projectId, error || !count ? `err=${encodeURIComponent(error?.message ?? "Only the person who added it, or an admin, can remove it.")}` : "ok=Removed.");
}

export async function renameOwn(projectId: string, id: string, fd: FormData) {
  await getCtx();
  const name = String(fd.get("name") ?? "").trim().slice(0, 120);
  const sb = await supabaseServer();
  const { error, count } = name ? await sb.from("deck_templates").update({ name }, { count: "exact" }).eq("id", id) : { error: null, count: 0 };
  if (!error && count) {
    const { data: ps } = await sb.from("projects").select("id,brief").eq("brief->template->>id", id);
    for (const p of ps ?? []) await sb.from("projects").update({ brief: { ...(p.brief as object), template: { kind: "own", id, name } } }).eq("id", p.id);
  }
  revalidatePath(projectId ? `/p/${projectId}` : "/templates", "layout");
  back(projectId, error || !count ? `err=${encodeURIComponent(error?.message ?? "Give it a name. Your role may not be able to rename it.")}` : `ok=${encodeURIComponent(`Renamed to "${name}".`)}`);
}

/** From the Templates page: a new project that starts with this template, opened on its Brief step. */
export async function startWithTemplate(choice: { kind: "builtin"; key: string } | { kind: "own"; id: string }, name: string) {
  const c = await getCtx();
  if (!c.can("create")) redirect("/templates?err=" + encodeURIComponent("Your role can't create projects."));
  const sb = await supabaseServer();
  const { data, error } = await sb.from("projects").insert({ org_id: c.org.id, name: name.slice(0, 140), industry: "Pharma",
    brief: { objective: "", audience: "", country: "India", cutoff: new Date().toISOString().slice(0, 10), approved: "" } }).select("id").single();
  if (error || !data) redirect("/templates?err=" + encodeURIComponent(error?.message ?? "Not created"));
  await applyTemplate(data.id, choice);
  redirect(`/p/${data.id}/brief`);
}
