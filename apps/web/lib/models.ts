import "server-only";
import { unstable_cache } from "next/cache";
import { engine } from "./engine";

// The list of models changes only when the engine is redeployed, so pages share one copy for an hour
// instead of waking the engine on every page load.
const routes = unstable_cache(() => engine<{ tasks: Record<string, TaskModels> }>("/llm/routes", undefined, { signal: AbortSignal.timeout(8000) }), ["llm-routes-v2"], { revalidate: 3600 });
import { supabaseServer } from "./supabase/server";

export type ModelOpt = { key: string; id: string; name: string; free: boolean; est_usd: number; note?: string };
export type TaskModels = { label: string; default: ModelOpt; allowed: ModelOpt[]; free_models_allowed: boolean };
export type ModelChoices = { tasks: Record<string, TaskModels>; chosen: Record<string, string> };

/** The models each task may use, and the organisation's defaults. Null when the engine can't be reached. */
export async function modelChoices(orgId: string): Promise<ModelChoices | null> {
  try {
    const sb = await supabaseServer();
    const [r, { data }] = await Promise.all([
      routes(),
      sb.from("model_settings").select("routes").eq("org_id", orgId).maybeSingle(),
    ]);
    return { tasks: r.tasks, chosen: (data?.routes ?? {}) as Record<string, string> };
  } catch {
    return null;
  }
}
