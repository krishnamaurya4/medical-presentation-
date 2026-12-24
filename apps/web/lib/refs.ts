import "server-only";
import { citeOrder, type Deck } from "./deck";
import { engine } from "./engine";
import { supabaseServer } from "./supabase/server";

/** Formatted references for the sources a deck cites, in the deck's style. Keys with no record stay as their key. */
export async function buildReferences(projectId: string, deck: Deck, style?: string): Promise<Record<string, [string, boolean][]>> {
  const keys = Object.keys(citeOrder(deck));
  if (!keys.length) return {};
  const sb = await supabaseServer();
  const { data: recs } = await sb.from("records").select("key,data").eq("project_id", projectId).in("key", keys);
  if (!recs?.length) return {};
  const r = await engine<{ refs: { key: string; runs: [string, boolean][] }[] }>("/cite", { records: recs.map((x) => x.data), style: style ?? deck.cite_style ?? "AMA" });
  const runs = new Map(r.refs.map((x) => [x.key.toLowerCase(), x.runs]));
  const out: Record<string, [string, boolean][]> = {};
  for (const x of recs) { const v = runs.get(x.key.toLowerCase()); if (v) out[x.key] = v; }
  return out;
}
