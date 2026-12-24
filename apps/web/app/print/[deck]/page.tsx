import { notFound } from "next/navigation";
import { SlideView } from "@/components/SlideView";
import type { Deck } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { buildReferences } from "@/lib/refs";
import { supabaseServer } from "@/lib/supabase/server";
import { AutoPrint } from "./AutoPrint";

export const maxDuration = 60;

/** PDF export: every slide at 16:9, one per page, printed by the browser as vector PDF. Same draft rule as PowerPoint. */
export default async function Print({ params }: { params: Promise<{ deck: string }> }) {
  const { deck } = await params;
  const c = await getCtx();
  if (!c.can("export")) return <p style={{ padding: 24 }}>Your role can't export.</p>;
  const sb = await supabaseServer();
  const { data: d } = await sb.from("decks").select("id,spec,version,project_id").eq("id", deck).maybeSingle();
  if (!d) notFound();
  const [{ data: mlr }, { data: saved }] = await Promise.all([
    sb.from("approvals").select("id").eq("deck_id", deck).eq("step", "mlr").eq("decision", "approved").eq("version", d.version).limit(1),
    sb.from("deck_versions").select("spec").eq("deck_id", deck).eq("version", d.version).maybeSingle(),
  ]);
  const approved = !!mlr?.length && !!saved && JSON.stringify(saved.spec) === JSON.stringify(d.spec);
  const base = d.spec as Deck;
  let references = base.references ?? {};
  try { references = await buildReferences(d.project_id, base); } catch { /* keep stored references */ }
  const spec: Deck = { ...base, references, draft: !approved };
  await sb.rpc("log_audit", { p_org: c.org.id, p_action: "export.pdf", p_target: deck, p_detail: { version: d.version, draft: spec.draft } });
  return (
    <div className="printdeck">
      <div className="noprint" style={{ padding: "12px 16px", display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
        <b>{spec.title}</b><span className="note">Choose “Save as PDF” in the print window. Set margins to none and turn on background graphics.</span>
        <AutoPrint />
      </div>
      {spec.slides.map((s, i) => s.skip ? null : <div key={s.id ?? i} className="pg"><SlideView deck={spec} index={i} /></div>)}
    </div>
  );
}
