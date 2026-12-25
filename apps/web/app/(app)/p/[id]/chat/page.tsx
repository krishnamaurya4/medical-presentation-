import { FullChat } from "@/components/FullChat";
import { starterDeck, type Deck } from "@/lib/deck";
import { modelChoices } from "@/lib/models";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import type { Line } from "../slides/chat";

export const maxDuration = 300;

export default async function Chat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ go?: string }> }) {
  const { id } = await params;
  const { go } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: p }, { data: found }] = await Promise.all([
    sb.from("projects").select("name,brief,confidential").eq("id", id).single(),
    sb.from("decks").select("id,spec,updated_at").eq("project_id", id).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  let d = found;
  if (!d && c.can("edit")) {
    const spec = starterDeck(p?.name ?? "Deck", (p?.brief ?? {}) as Record<string, string>, c.org.brand_on_slides ? c.org.name : "Client");
    const { data: deck } = await sb.from("decks").insert({ project_id: id, spec }).select("id,spec,updated_at").single();
    if (deck) await sb.from("deck_versions").insert({ deck_id: deck.id, version: 1, spec, note: "Starter deck", created_by: c.userId });
    d = deck;
  }
  if (!d) return <div className="box">No deck yet. Someone with edit access can start it.</div>;
  if (!(c.can("edit") && c.can("agents"))) return <div className="box">Your role can view this project but not use the chat. Ask an admin for edit and agent access.</div>;
  const [{ data: chat }, models] = await Promise.all([sb.from("deck_chats").select("display").eq("deck_id", d.id).maybeSingle(), modelChoices(c.org.id)]);
  const lines = (chat?.display ?? []) as Line[];
  return <FullChat orgId={c.org.id} projectId={id} deckId={d.id} deck={d.spec as Deck} updatedAt={d.updated_at ?? ""} lines={lines}
    go={go === "1" && lines.length > 0 && lines[lines.length - 1].role === "user"} models={models} confidential={p?.confidential ?? true} />;
}
