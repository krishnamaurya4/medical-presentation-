"use client";
import { useActionState } from "react";
import { setNewPassword, type AuthState } from "../login/actions";

export function ResetForm() {
  const [state, act, pending] = useActionState<AuthState, FormData>(setNewPassword, null);
  return (
    <form action={act} style={{ display: "grid", gap: 12 }}>
      <label className="f">New password<input type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
      <label className="f">Type it again<input type="password" name="again" required minLength={8} autoComplete="new-password" /></label>
      {state?.error && <p className="note" style={{ color: "var(--coral)", margin: 0 }}>{state.error}</p>}
      <button className="pri" disabled={pending}>{pending ? "Saving…" : "Save new password"}</button>
    </form>
  );
}
