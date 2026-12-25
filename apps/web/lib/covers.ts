import "server-only";
import type { Deck, Slide } from "./deck";
import { supabaseServer } from "./supabase/server";

/** The first slide of each project's deck, for previews in lists. Reads only that slide, not the whole deck. */
export async function covers(projectIds: string[]): Promise<Record<string, Deck>> {
  if (!projectIds.length) return {};
  const sb = await supabaseServer();
  const { data } = await sb.from("decks").select("project_id,cover:spec->slides->0,theme:spec->theme,client:spec->>client,n:spec->slides").in("project_id", projectIds.slice(0, 120));
  const out: Record<string, Deck> = {};
  for (const d of data ?? []) {
    const cover = d.cover as Slide | null;
    if (!cover) continue;
    out[d.project_id] = { title: "", client: (d.client as string) ?? "", theme: d.theme as Deck["theme"], slides: [{ ...cover, layout: cover.layout === "cover" || cover.layout === "section" ? cover.layout : cover.layout }], draft: false };
    (out[d.project_id] as Deck & { count?: number }).count = Array.isArray(d.n) ? (d.n as unknown[]).length : 0;
  }
  return out;
}
