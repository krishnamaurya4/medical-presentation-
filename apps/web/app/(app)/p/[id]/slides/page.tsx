import { revalidatePath } from "next/cache";
import { SlideView } from "@/components/SlideView";
import { starterDeck, type Deck } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export default async function Slides({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const { id } = await params;
  const cur = Math.max(0, Number((await searchParams).s ?? 0) || 0);
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: p }, { data: d }] = await Promise.all([
    sb.from("projects").select("name,brief").eq("id", id).single(),
    sb.from("decks").select("id,spec,version").eq("project_id", id).maybeSingle(),
  ]);

  async function create() {
    "use server";
    const sb = await supabaseServer();
    const ctx = await getCtx();
    const spec = starterDeck(p?.name ?? "Deck", (p?.brief ?? {}) as Record<string, string>, ctx.org.brand_on_slides ? ctx.org.name : "Client");
    const { data: deck } = await sb.from("decks").insert({ project_id: id, spec }).select("id").single();
    if (deck) await sb.from("deck_versions").insert({ deck_id: deck.id, version: 1, spec, note: "Starter deck", created_by: ctx.userId });
    revalidatePath(`/p/${id}/slides`);
  }

  if (!d) return (
    <form action={create} className="box"><p style={{ marginTop: 0 }}>No deck yet. Start one, then build it from the evidence.</p><button className="pri" disabled={!c.can("edit")}>Start the deck</button></form>
  );
  const deck = d.spec as Deck;
  const i = Math.min(cur, deck.slides.length - 1);
  return (
    <div className="ed" style={{ gridTemplateColumns: "150px minmax(0,1fr)" }}>
      <div className="thumbs">
        {deck.slides.map((_, k) => (
          <a key={k} href={`?s=${k}`} className={"gcell" + (k === i ? " on" : "")} style={{ display: "block", position: "relative" }}><span className="n">{k + 1}</span><SlideView deck={deck} index={k} /></a>
        ))}
      </div>
      <div className="stage">
        <div className="toolbar">
          <span className="chip t">Version {d.version}</span><span className="sp" />
          {c.can("export") && <><a className="sm" href={`/api/export/${d.id}?fmt=pptx`}><button className="sm pri">Export PowerPoint</button></a><a href={`/api/export/${d.id}?fmt=pdf`}><button className="sm">Export PDF</button></a></>}
        </div>
        <div className="canvas"><SlideView deck={deck} index={i} /></div>
        {deck.slides[i].notes && <div className="notes"><b>Speaker notes · slide {i + 1}</b>{deck.slides[i].notes}</div>}
        <span className="note">The full editor from the prototype (text editing, themes, charts, images, citations) is the next step of this build.</span>
      </div>
    </div>
  );
}
