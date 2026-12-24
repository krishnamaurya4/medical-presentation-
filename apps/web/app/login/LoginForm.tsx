"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signIn, signUp, type AuthState } from "./actions";

export default function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [state, act, pending] = useActionState<AuthState, FormData>(mode === "in" ? signIn : signUp, null);
  return (
    <form action={act} style={{ display: "grid", gap: 12 }}>
      <input type="hidden" name="next" value={next} />
      <label className="f">Work email<input type="email" name="email" required autoComplete="email" /></label>
      <label className="f">Password<input type="password" name="password" required minLength={8} autoComplete={mode === "in" ? "current-password" : "new-password"} /></label>
      {mode === "in" && <Link href="/forgot" className="note" style={{ justifySelf: "end", marginTop: -6 }}>Forgot your password?</Link>}
      {notice && !state && <p className="note" style={{ color: "var(--coral)", margin: 0 }}>{notice}</p>}
      {state?.error && <p className="note" style={{ color: "var(--coral)", margin: 0 }}>{state.error}</p>}
      {state?.ok && <p className="note" style={{ color: "var(--good)", margin: 0 }}>{state.ok}</p>}
      <button className="pri" disabled={pending}>{mode === "in" ? "Sign in" : "Create account"}</button>
      <button type="button" className="sm" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
      </button>
    </form>
  );
}
