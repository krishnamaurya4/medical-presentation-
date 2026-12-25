"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { getCtx } from "@/lib/org";
import { useInProject, type Kind, type Rec } from "@/lib/knowledge";
import { supabaseServer } from "@/lib/supabase/server";

const KINDS: Kind[] = ["claim", "slide", "reference", "document", "brand_rule", "note"];
const who = (e: string) => e.split("@")[0].slice(0, 60);
const back = (q: string) => redirect(`/knowledge?${q}`);
const list = (v: FormDataEntryValue | null) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 40);

/** Finds a reference by DOI or PMID through PubMed, so its details are right. */
async function lookup(id: string): Promise<Rec | null> {
  const v = id.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  if (!v) return null;
  const q = /^\d{5,9}$/.test(v) ? `${v}[uid]` : /^10\.\d{4,9}\//.test(v) ? `"${v}"[doi]` : "";
  if (!q) throw new Error("Give a DOI (10.…) or a PubMed ID (digits only).");
  const r = await engine<{ records: Rec[] }>("/search", { queries: [{ library: "pubmed", query: q, max_results: 2 }] });
  const hit = r.records[0];
  if (!hit) throw new Error(`PubMed found nothing for ${v}.`);
  return hit;
}

async function readPdf(f: File): Promise<{ text: string; title: string; doi: string; pages: number }> {
  const base = process.env.ENGINE_URL?.trim();
  if (!base) throw new Error("The web app doesn't know where the engine is (ENGINE_URL).");
  const fd = new FormData();
  fd.append("file", f, f.name || "upload.pdf");
  const r = await fetch(base.replace(/\/$/, "") + "/pdf/read", { method: "POST", body: fd, headers: { "x-service-token": (process.env.ENGINE_TOKEN ?? "").trim() }, cache: "no-store" });
  if (!r.ok) throw new Error(`The engine couldn't read the PDF (${r.status}).`);
  return r.json();
}

export async function addItem(fd: FormData) {
  const c = await getCtx();
  let q = "";
  try {
    if (!c.can("edit")) throw new Error("Your role can't add to the library.");
    const kind = String(fd.get("kind")) as Kind;
    if (!KINDS.includes(kind) || kind === "slide") throw new Error("Pick what kind of item it is.");
    let title = String(fd.get("title") ?? "").trim().slice(0, 300);
    let body = String(fd.get("body") ?? "").trim();
    const passage = String(fd.get("passage") ?? "").trim().slice(0, 4000);
    let source: Rec | null = null;
    const ref = String(fd.get("ref") ?? "").trim();
    if (ref && (kind === "claim" || kind === "reference")) source = await lookup(ref);
    const file = fd.get("file");
    if (kind === "document" && file instanceof File && file.size) {
      if (file.size > 25 * 1024 * 1024) throw new Error("The PDF is over 25 MB.");
      const pdf = await readPdf(file);
      body = pdf.text.slice(0, 200000);
      title ||= pdf.title || file.name.replace(/\.pdf$/i, "");
      if (pdf.doi && !source) { try { source = await lookup(pdf.doi); } catch {} }
    }
    if (kind === "reference" && source) { title ||= source.title.slice(0, 300); body ||= (source.abstract ?? "").slice(0, 20000); }
    if (!title) throw new Error("Give it a title.");
    if (!body && kind !== "reference") throw new Error(kind === "claim" ? "Write the claim's wording." : kind === "document" ? "Upload a PDF or paste the text." : "Write the text.");
    if (kind === "claim" && !source && !passage) throw new Error("A claim needs its reference (DOI or PubMed ID) or the passage that supports it.");
    const expires = String(fd.get("expires") ?? "").trim();
    const sb = await supabaseServer();
    const { data, error } = await sb.from("knowledge_items").insert({ org_id: c.org.id, kind, title, body, passage, source, avoid: kind === "brand_rule" ? list(fd.get("avoid")) : [],
      product: String(fd.get("product") ?? "").trim().slice(0, 120), area: String(fd.get("area") ?? "").trim().slice(0, 120), tags: list(fd.get("tags")).slice(0, 12),
      expires_on: /^\d{4}-\d{2}-\d{2}$/.test(expires) ? expires : null, created_by: c.userId }).select("id").single();
    if (error || !data) throw new Error(error?.message ?? "Not saved");
    await sb.from("knowledge_events").insert({ item_id: data.id, kind: "created", actor_name: who(c.email), detail: { kind, title } });
    q = `ok=${encodeURIComponent(`Added "${title.slice(0, 80)}" as a draft. ${c.can("approveMed") || c.can("approveMlr") ? "Approve it below so the agents can use it." : "A medical or MLR reviewer approves it before the agents use it."}`)}&open=${data.id}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath("/knowledge");
  back(q);
}

export async function setStatus(id: string, status: "approved" | "retired" | "draft", fd: FormData) {
  const c = await getCtx();
  let q = "";
  try {
    const sb = await supabaseServer();
    const code = String(fd.get("code") ?? "").trim().slice(0, 80);
    const exp = String(fd.get("expires") ?? "").trim();
    const r = await sb.rpc("set_knowledge_status", { p_item: id, p_status: status, p_code: code || null, p_expires: /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : null });
    if (r.error) throw new Error(r.error.message);
    await sb.from("knowledge_events").insert({ item_id: id, kind: status === "approved" ? "approved" : status === "retired" ? "retired" : "restored", actor_name: who(c.email), detail: { code: code || null, expires: exp || null } });
    q = `ok=${encodeURIComponent(status === "approved" ? "Approved. The agents can use it now." : status === "retired" ? "Retired. The agents won't use it any more." : "Back to draft.")}&open=${id}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath("/knowledge");
  back(q);
}

export async function editItem(id: string, fd: FormData) {
  const c = await getCtx();
  let q = "";
  try {
    const sb = await supabaseServer();
    const { data: old } = await sb.from("knowledge_items").select("status,title,body").eq("id", id).single();
    const patch = { title: String(fd.get("title") ?? "").trim().slice(0, 300), body: String(fd.get("body") ?? "").trim(), passage: String(fd.get("passage") ?? "").trim().slice(0, 4000),
      product: String(fd.get("product") ?? "").trim().slice(0, 120), area: String(fd.get("area") ?? "").trim().slice(0, 120), tags: list(fd.get("tags")).slice(0, 12),
      ...(fd.has("avoid") ? { avoid: list(fd.get("avoid")) } : {}) };
    if (!patch.title) throw new Error("Give it a title.");
    const { error } = await sb.from("knowledge_items").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    await sb.from("knowledge_events").insert({ item_id: id, kind: "edited", actor_name: who(c.email), detail: { title_was: old?.title !== patch.title ? old?.title : undefined, wording_changed: old?.body !== patch.body } });
    q = `ok=${encodeURIComponent(old?.status === "approved" && old.body !== patch.body ? "Saved. The wording changed, so it's a draft again and needs approval." : "Saved.")}&open=${id}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath("/knowledge");
  back(q);
}

export async function removeItem(id: string) {
  await getCtx();
  let q = "";
  try {
    const sb = await supabaseServer();
    const { error, count } = await sb.from("knowledge_items").delete({ count: "exact" }).eq("id", id);
    if (error) throw new Error(error.message);
    if (!count) throw new Error("Only a draft you added can be deleted. Retire an approved item instead, so its history stays.");
    q = "ok=Deleted.";
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  revalidatePath("/knowledge");
  back(q);
}

export async function addToProject(ids: string[], projectId: string) {
  const c = await getCtx();
  const sb = await supabaseServer();
  const r = await useInProject(sb, projectId, ids, who(c.email));
  revalidatePath(`/p/${projectId}`, "layout");
  return r;
}

export async function useFromForm(id: string, fd: FormData) {
  let q = "";
  try {
    const p = String(fd.get("project") ?? "");
    if (!/^[0-9a-f-]{36}$/.test(p)) throw new Error("Pick a project.");
    const r = await addToProject([id], p);
    q = `ok=${encodeURIComponent(r.length ? `Added to the project.${r[0].key ? ` Slides cite it as [[${r[0].key}]].` : ""}` : "It's retired, so it wasn't added.")}&open=${id}`;
  } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
  back(q);
}

