import { ResetForm } from "./ResetForm";

/** Reached from the reset email (signed in by the link), or by a signed-in user who wants to change their password. */
export default function Reset() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--panel)" }}>
      <div className="box" style={{ width: "min(420px,100%)", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 18, padding: 28, boxShadow: "var(--sh)" }}>
        <h2 style={{ marginBottom: 4 }}>Set a new password</h2>
        <p className="note" style={{ marginTop: 0, marginBottom: 18 }}>At least 8 characters.</p>
        <ResetForm />
      </div>
    </main>
  );
}
