"use server";
import { redirect } from "next/navigation";
import { starterDeck } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

/** Start from one message: a new project with the message as its objective, a starter deck, and the chat ready to run. */
export async function startChat(fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create projects.");
  const text = String(fd.get("text") ?? "").trim().slice(0, 4000);
  if (text.length < 10) redirect("/home?err=" + encodeURIComponent("Tell Claude a little more about the deck you need."));
  const extra = ["audience", "country", "slides"].map((k) => [k, String(fd.get(k) ?? "").trim()]).filter(([, v]) => v);
  const first = text.split(/[.\n]/)[0].replace(/^(please\s+)?(make|build|create|prepare)\s+(me\s+)?(a|an)?\s*/i, "").trim();
  const name = (first.charAt(0).toUpperCase() + first.slice(1)).slice(0, 70) || "New deck";
  const sb = await supabaseServer();
  const brief = { objective: text.slice(0, 600), country: "", audience: "", approved: "", ...Object.fromEntries(extra), cutoff: new Date().toISOString().slice(0, 10) };
  const { data: p, error } = await sb.from("projects").insert({ org_id: c.org.id, name, industry: String(fd.get("industry") ?? "Pharma"), brief, status: "Research", confidential: true }).select("id").single();
  if (error || !p) throw new Error(error?.message ?? "The project couldn't be made.");
  const spec = starterDeck(name, brief as Record<string, string>, c.org.brand_on_slides ? c.org.name : "Client");
  const { data: d } = await sb.from("decks").insert({ project_id: p.id, spec }).select("id").single();
  if (d) {
    await sb.from("deck_versions").insert({ deck_id: d.id, version: 1, spec, note: "Starter deck", created_by: c.userId });
    const msg = [text, ...extra.map(([k, v]) => `${k[0].toUpperCase() + k.slice(1)}: ${v}`)].join("\n");
    await sb.from("deck_chats").insert({ deck_id: d.id, messages: [{ role: "user", content: msg }], display: [{ role: "user", text: msg, at: new Date().toISOString() }], updated_by: c.userId });
  }
  redirect(`/p/${p.id}/chat?go=1`);
}
