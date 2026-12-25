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
  redirect(`/p/${data.id}/brief`);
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
