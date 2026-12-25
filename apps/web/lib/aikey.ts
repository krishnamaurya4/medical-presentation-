import "server-only";
import { cache } from "react";
import { getCtx } from "./org";
import { supabaseServer } from "./supabase/server";

/** The organisation's own OpenRouter key, if an admin added one under Integrations. Read once per request, server-side only. */
export const orgAiKey = cache(async (): Promise<string> => {
  try {
    const c = await getCtx();
    const sb = await supabaseServer();
    const { data } = await sb.rpc("org_ai_key", { p_org: c.org.id });
    return typeof data === "string" ? data : "";
  } catch { return ""; }
});
