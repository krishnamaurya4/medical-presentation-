"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/org";
import { extractCore, screenCore } from "@/lib/research";
import { supabaseServer } from "@/lib/supabase/server";

const back = (id: string, q: string) => redirect(`/p/${id}/evidence${q}`);

/** A person moves a source in or out. Their decision is kept over the rule-based screen. */
export async function setScreen(id: string, recordId: string, screen: "include" | "exclude" | "borderline") {
  const c = await getCtx();
  if (!c.can("edit")) throw new Error("Your role can't change screening.");
  const sb = await supabaseServer();
  await sb.from("records").update({ screen, screen_reason: `Set by ${c.email.split("@")[0]}` }).eq("id", recordId).eq("project_id", id);
  revalidatePath(`/p/${id}/evidence`);
}

export async function reviewFinding(id: string, evidenceId: string, review: "Accepted" | "Rejected" | "Waiting") {
  const c = await getCtx();
  if (!c.can("edit")) throw new Error("Your role can't review findings.");
  const sb = await supabaseServer();
  await sb.from("evidence").update({ review }).eq("id", evidenceId).eq("project_id", id);
  revalidatePath(`/p/${id}/evidence`);
}

export async function screenWithAi(id: string) {
  let q = "";
  try { const r = await screenCore(id); q = `?ok=${encodeURIComponent(r.screened ? `Claude screened ${r.screened} sources: ${r.include} kept, ${r.exclude} excluded.` : "Nothing was waiting to be screened.")}`; }
  catch (e) { q = `?err=${encodeURIComponent((e instanceof Error ? e.message : String(e)).slice(0, 400))}`; }
  revalidatePath(`/p/${id}/evidence`);
  back(id, q);
}

export async function extractFindings(id: string) {
  let q = "";
  try { const r = await extractCore(id, { max: 8 }); q = `?ok=${encodeURIComponent(r.extracted ? `Extracted ${r.findings} findings from ${r.extracted} sources.${r.failed?.length ? ` ${r.failed.length} couldn't be read.` : ""} Review them below.` : String(r.note))}`; }
  catch (e) { q = `?err=${encodeURIComponent((e instanceof Error ? e.message : String(e)).slice(0, 400))}`; }
  revalidatePath(`/p/${id}/evidence`);
  back(id, q);
}
