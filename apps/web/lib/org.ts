import "server-only";
import { redirect } from "next/navigation";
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
export async function getCtx(): Promise<Ctx> {
  const sb = await supabaseServer();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) redirect("/login");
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
}
