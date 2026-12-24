"use client";
import { useActionState } from "react";

export function NewKey({ action, base }: { action: (s: unknown, fd: FormData) => Promise<{ key?: string; error?: string }>; base: string }) {
  const [state, act, pending] = useActionState(action, {});
  return (
    <form action={act} style={{ display: "grid", gap: 10, maxWidth: 640 }}>
      <label className="f">What it's for<input type="text" name="name" maxLength={60} placeholder="Claude on my laptop" /></label>
      <div><button className="pri" disabled={pending}>{pending ? "Making…" : "Make a key"}</button></div>
      {state?.error && <p className="err">{state.error}</p>}
      {state?.key && (
        <div style={{ border: "1px solid var(--line)", borderRadius: 12, padding: 12, background: "var(--panel)" }}>
          <b>Copy your key now. It won&apos;t be shown again.</b>
          <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", fontSize: 13, margin: "8px 0" }}>{state.key}</pre>
          <button type="button" className="sm" onClick={() => navigator.clipboard?.writeText(state.key!)}>Copy key</button>{" "}
          <button type="button" className="sm" onClick={() => navigator.clipboard?.writeText(`${base}/api/mcp/${state.key}`)}>Copy connector address</button>
        </div>
      )}
    </form>
  );
}
