"use client";
import { useActionState, useState } from "react";
import { signIn, signUp, type AuthState } from "./actions";

export default function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [state, act, pending] = useActionState<AuthState, FormData>(mode === "in" ? signIn : signUp, null);
  return (
    <form action={act} style={{ display: "grid", gap: 12 }}>
      <input type="hidden" name="next" value={next} />
      <label className="f">Work email<input type="email" name="email" required autoComplete="email" /></label>
      <label className="f">Password<input type="password" name="password" required minLength={8} autoComplete={mode === "in" ? "current-password" : "new-password"} /></label>
      {state?.error && <p className="note" style={{ color: "var(--coral)", margin: 0 }}>{state.error}</p>}
      {state?.ok && <p className="note" style={{ color: "var(--good)", margin: 0 }}>{state.ok}</p>}
      <button className="pri" disabled={pending}>{mode === "in" ? "Sign in" : "Create account"}</button>
      <button type="button" className="sm" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
      </button>
    </form>
  );
}
