import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";

export type Perm = "viewAll" | "create" | "agents" | "edit" | "approveMed" | "approveMlr" | "export" | "paid" | "users" | "brand" | "templates" | "integ" | "prompts";

export type Ctx = {
  userId: string;
  email: string;
  org: { id: string; name: string; tagline: string; brand_main: string; brand_accent: string; brand_on_slides: boolean };
  role: { key: string; name: string; permissions: Perm[] };
  can: (p: Perm) => boolean;
};

/** The signed-in user, their organisation and role. Sends them to sign in or set up an organisation if needed. */
// cache(): the layout, the page and its helpers share one lookup per request instead of each asking Supabase again.
export const getCtx = cache(async (): Promise<Ctx> => {
  const sb = await supabaseServer();
  // getClaims checks the signed session token without a round trip to Supabase Auth when the project uses signing keys.
  const { data: cl } = await sb.auth.getClaims();
  const claims = cl?.claims as { sub?: string; email?: string } | undefined;
  if (!claims?.sub) redirect("/login");
  const u = { user: { id: claims.sub, email: claims.email } };
  const { data: m } = await sb
    .from("members")
    .select("org_id, orgs(id,name,tagline,brand_main,brand_accent,brand_on_slides), roles(key,name,permissions)")
    .eq("user_id", u.user.id)
    .limit(1)
    .maybeSingle();
  if (!m) redirect("/setup");
  const org = m.orgs as unknown as Ctx["org"];
  const role = m.roles as unknown as Ctx["role"];
  return { userId: u.user.id, email: u.user.email ?? "", org, role, can: (p) => role.permissions.includes(p) };
});
