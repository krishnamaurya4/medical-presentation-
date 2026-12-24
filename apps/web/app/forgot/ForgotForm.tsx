"use client";
import Link from "next/link";
import { useActionState } from "react";
import { requestReset, type AuthState } from "../login/actions";

export function ForgotForm() {
  const [state, act, pending] = useActionState<AuthState, FormData>(requestReset, null);
  return (
    <form action={act} style={{ display: "grid", gap: 12 }}>
      <label className="f">Work email<input type="email" name="email" required autoComplete="email" /></label>
      {state?.error && <p className="note" style={{ color: "var(--coral)", margin: 0 }}>{state.error}</p>}
      {state?.ok && <p className="note" style={{ color: "var(--good)", margin: 0 }}>{state.ok}</p>}
      <button className="pri" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
      <Link href="/login" className="note" style={{ textAlign: "center" }}>Back to sign in</Link>
    </form>
  );
}
