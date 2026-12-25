"use server";
import { engine } from "@/lib/engine";
import { addFileToProject, type Attached } from "@/lib/attach";
import { signedUrl } from "@/lib/files";
import { useInProject, live, type Item } from "@/lib/knowledge";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { applyTemplate } from "@/lib/template-apply";

type Ok<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
export type { Attached } from "@/lib/attach";

/** A file attached in the chat becomes an included source of the project, with its text, so the agents can cite it. */
export async function attachFile(projectId: string, path: string, name: string): Promise<Ok<Attached>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) throw new Error("Your role can't add files to this project.");
    if (!path.startsWith(`${c.org.id}/projects/${projectId}/`)) throw new Error("Upload the file again.");
    return { ok: true, data: await addFileToProject(projectId, path, name) };
  } catch (e) { return fail(e); }
}

/** An attached PowerPoint used as the company's own template, for this project and every later one. */
export async function attachAsTemplate(projectId: string, path: string, name: string): Promise<Ok<{ name: string }>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) throw new Error("Your role can't add templates.");
    if (!path.startsWith(`${c.org.id}/projects/${projectId}/`) || !path.endsWith(".pptx")) throw new Error("Attach a .pptx file.");
    const a = await engine<Record<string, unknown>>("/template/analyze", { url: await signedUrl(path) });
    const sb = await supabaseServer();
    const tname = name.replace(/\.pptx$/i, "").slice(0, 120) || "Company template";
    const { data, error } = await sb.from("deck_templates").insert({ org_id: c.org.id, name: tname, file_path: path, analysis: a, created_by: c.userId }).select("id").single();
    if (error || !data) throw new Error(error?.message ?? "Not saved");
    await applyTemplate(projectId, { kind: "own", id: data.id });
    return { ok: true, data: { name: tname } };
  } catch (e) { return fail(e); }
}

export type LibPick = { id: string; kind: string; title: string; approval_code: string | null };
export async function libraryItems(q: string): Promise<Ok<LibPick[]>> {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    let query = sb.from("knowledge_items").select("id,kind,title,approval_code,status,expires_on").eq("org_id", c.org.id).eq("status", "approved").neq("kind", "slide").order("updated_at", { ascending: false }).limit(40);
    if (q.trim()) query = query.textSearch("fts", q.trim().slice(0, 200), { type: "websearch", config: "english" });
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return { ok: true, data: ((data ?? []) as Item[]).filter((k) => live(k)).map((k) => ({ id: k.id, kind: k.kind, title: k.title, approval_code: k.approval_code })) };
  } catch (e) { return fail(e); }
}

export async function attachLibrary(projectId: string, ids: string[]): Promise<Ok<{ id: string; title: string; kind: string; key: string }[]>> {
  try {
    const c = await getCtx();
    if (!c.can("edit")) throw new Error("Your role can't change this project.");
    return { ok: true, data: await useInProject(await supabaseServer(), projectId, ids.slice(0, 30), c.email.split("@")[0]) };
  } catch (e) { return fail(e); }
}
