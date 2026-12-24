import { revalidatePath } from "next/cache";
import { Editor, type Appr, type Cmt, type Rec, type Ver } from "@/components/editor/Editor";
import type { Line } from "./chat";
import { starterDeck, type Deck } from "@/lib/deck";
import { modelChoices } from "@/lib/models";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

// Research runs and AI calls can take a few minutes.
export const maxDuration = 300;

export default async function Slides({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const { id } = await params;
  const start = Math.max(0, Number((await searchParams).s ?? 0) || 0);
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: p }, { data: d }] = await Promise.all([
    sb.from("projects").select("name,brief,confidential").eq("id", id).single(),
    sb.from("decks").select("id,spec,version,updated_at").eq("project_id", id).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  async function create() {
    "use server";
    const sb = await supabaseServer();
    const ctx = await getCtx();
    if (!ctx.can("edit")) return;
    const spec = starterDeck(p?.name ?? "Deck", (p?.brief ?? {}) as Record<string, string>, ctx.org.brand_on_slides ? ctx.org.name : "Client");
    const { data: deck } = await sb.from("decks").insert({ project_id: id, spec }).select("id").single();
    if (deck) await sb.from("deck_versions").insert({ deck_id: deck.id, version: 1, spec, note: "Starter deck", created_by: ctx.userId });
    revalidatePath(`/p/${id}/slides`);
  }

  if (!d) return (
    <form action={create} className="box"><p style={{ marginTop: 0 }}>No deck yet. Start one, then build it from the evidence.</p><button className="pri" disabled={!c.can("edit")}>Start the deck</button></form>
  );

  const [{ data: recs }, { data: cm }, { data: vs }, { data: ap }, { data: chat }] = await Promise.all([
    sb.from("records").select("key,data").eq("project_id", id).eq("screen", "include").limit(500),
    sb.from("comments").select("id,slide_id,body,resolved,created_at,author_id").eq("deck_id", d.id).order("created_at"),
    sb.from("deck_versions").select("version,note,created_at").eq("deck_id", d.id).order("version", { ascending: false }).limit(30),
    sb.from("approvals").select("version,step,decision,note,approval_code,at").eq("deck_id", d.id).order("at", { ascending: false }).limit(50),
    sb.from("deck_chats").select("display").eq("deck_id", d.id).maybeSingle(),
  ]);
  const models = c.can("agents") ? await modelChoices(c.org.id) : null;
  const records: Rec[] = (recs ?? []).map((r) => {
    const x = r.data as { title?: string; authors?: { family?: string }[]; year?: number | string; journal?: string };
    const a = x.authors?.[0];
    return { key: r.key, title: x.title ?? r.key, first: a ? `${a.family ?? ""}${(x.authors?.length ?? 0) > 1 ? " et al" : ""}` : "", year: String(x.year ?? ""), journal: x.journal ?? "" };
  });
  const comments: Cmt[] = (cm ?? []).map((x) => ({ id: x.id, slide_id: x.slide_id, body: x.body, resolved: !!x.resolved, created_at: x.created_at, mine: x.author_id === c.userId }));

  return (
    <Editor key={d.id} deckId={d.id} initial={d.spec as Deck} updatedAt={d.updated_at ?? ""} version={d.version} start={start}
      records={records} comments={comments} chat={(chat?.display ?? []) as Line[]} models={models} confidential={p?.confidential ?? true} versions={(vs ?? []) as Ver[]} approvals={(ap ?? []) as Appr[]}
      perms={{ edit: c.can("edit"), agents: c.can("agents"), export: c.can("export"), med: c.can("approveMed"), mlr: c.can("approveMlr") }} />
  );
}
