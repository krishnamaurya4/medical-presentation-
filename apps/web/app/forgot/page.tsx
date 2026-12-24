import { ForgotForm } from "./ForgotForm";

export default function Forgot() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--panel)" }}>
      <div className="box" style={{ width: "min(420px,100%)", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 18, padding: 28, boxShadow: "var(--sh)" }}>
        <h2 style={{ marginBottom: 4 }}>Reset your password</h2>
        <p className="note" style={{ marginTop: 0, marginBottom: 18 }}>Enter your work email. We'll send you a link to set a new password.</p>
        <ForgotForm />
      </div>
    </main>
  );
}
