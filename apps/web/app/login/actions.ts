"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseServer } from "@/lib/supabase/server";

export type AuthState = { error?: string; ok?: string } | null;

const safeNext = (n: FormDataEntryValue | null) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/projects");

export async function signIn(_: AuthState, fd: FormData): Promise<AuthState> {
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithPassword({ email: String(fd.get("email") ?? ""), password: String(fd.get("password") ?? "") });
  if (error) return { error: "That email and password don't match an account." };
  redirect(safeNext(fd.get("next")));
}

export async function signUp(_: AuthState, fd: FormData): Promise<AuthState> {
  const sb = await supabaseServer();
  const origin = (await headers()).get("origin") ?? "";
  const { error } = await sb.auth.signUp({
    email: String(fd.get("email") ?? ""), password: String(fd.get("password") ?? ""),
    options: { emailRedirectTo: `${origin}/auth/callback?next=/setup` },
  });
  if (error) return { error: error.message };
  return { ok: "Check your email to confirm your account, then sign in." };
}

export async function signOut() {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  redirect("/login");
}
