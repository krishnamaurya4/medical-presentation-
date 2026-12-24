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

/** Sends a reset link. Says the same thing whether or not the email has an account, so nobody can test which emails are registered. */
export async function requestReset(_: AuthState, fd: FormData): Promise<AuthState> {
  const email = String(fd.get("email") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter the email you signed up with." };
  const sb = await supabaseServer();
  const origin = (await headers()).get("origin") ?? "";
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/callback?next=/reset` });
  if (error && /rate|seconds|too many/i.test(error.message)) return { error: "Too many requests. Wait a minute, then try again." };
  return { ok: "If that email has an account, a reset link is on its way. Open it in this same browser." };
}

/** Sets a new password for the signed-in user. The reset link signs them in for this. */
export async function setNewPassword(_: AuthState, fd: FormData): Promise<AuthState> {
  const pw = String(fd.get("password") ?? ""), again = String(fd.get("again") ?? "");
  if (pw.length < 8) return { error: "Use at least 8 characters." };
  if (pw !== again) return { error: "The two passwords don't match." };
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return { error: "The reset link has expired. Ask for a new one from the sign-in page." };
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) return { error: /different|same/i.test(error.message) ? "Choose a password you haven't used here before." : error.message };
  redirect("/projects");
}

export async function signOut() {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  redirect("/login");
}
