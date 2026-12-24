import LoginForm from "./LoginForm";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; e?: string }> }) {
  const { next, e } = await searchParams;
  const notice = e === "link" ? "That link has expired or was opened in another browser. Ask for a new one." : undefined;
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--panel)" }}>
      <div className="box" style={{ width: "min(420px,100%)", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 18, padding: 28, boxShadow: "var(--sh)" }}>
        <h2 style={{ marginBottom: 4 }}>LuminaMed AI</h2>
        <p className="note" style={{ marginTop: 0, marginBottom: 18 }}>Research to presentation for medical affairs</p>
        <LoginForm next={next ?? "/projects"} notice={notice} />
      </div>
    </main>
  );
}
