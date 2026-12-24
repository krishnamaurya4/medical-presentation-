import "server-only";
import { engine } from "./engine";
import { supabaseServer } from "./supabase/server";

export type ModelOpt = { key: string; id: string; name: string; free: boolean; est_usd: number; note?: string };
export type TaskModels = { label: string; default: ModelOpt; allowed: ModelOpt[]; free_models_allowed: boolean };
export type ModelChoices = { tasks: Record<string, TaskModels>; chosen: Record<string, string> };

/** The models each task may use, and the organisation's defaults. Null when the engine can't be reached. */
export async function modelChoices(orgId: string): Promise<ModelChoices | null> {
  try {
    const sb = await supabaseServer();
    const [r, { data }] = await Promise.all([
      engine<{ tasks: Record<string, TaskModels> }>("/llm/routes"),
      sb.from("model_settings").select("routes").eq("org_id", orgId).maybeSingle(),
    ]);
    return { tasks: r.tasks, chosen: (data?.routes ?? {}) as Record<string, string> };
  } catch {
    return null;
  }
}
