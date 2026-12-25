import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine, engineWithKey } from "@/lib/engine";
import { Submit } from "@/components/Submit";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

type M = { key: string; id: string; name?: string; free: boolean; est_usd?: number };
type Routes = { tasks: Record<string, { label: string; default: M; allowed: M[]; free_models_allowed: boolean }> };

type Credits = { key: "none" | "org" | "engine"; ok?: boolean; error?: string; usage?: number | null; limit?: number | null; limit_remaining?: number | null; is_free_tier?: boolean };

export default async function Models({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const c = await getCtx();
  if (!c.can("integ")) redirect("/settings/libraries");
  const { ok, err: kerr } = await searchParams;
  let credits: Credits | null = null;
  try { credits = await engine<Credits>("/llm/credits"); } catch { credits = null; }

  async function saveKey(fd: FormData) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/settings/models");
    const key = String(fd.get("key") ?? "").trim();
    let q = "";
    try {
      if (!/^sk-or-[\w-]{10,}$/.test(key)) throw new Error("That doesn't look like an OpenRouter key. It starts with sk-or-.");
      const t = await engineWithKey<Credits>("/llm/credits", key);
      if (!t.ok) throw new Error(`OpenRouter didn't accept the key (${t.error ?? "no answer"}).`);
      const sb = await supabaseServer();
      let id = (await sb.from("library_connections").select("id").eq("org_id", c.org.id).eq("provider", "openrouter").maybeSingle()).data?.id as string | undefined;
      if (!id) {
        const { data, error } = await sb.from("library_connections").insert({ org_id: c.org.id, name: "OpenRouter (AI models)", url: "https://openrouter.ai/api/v1", header_name: "Authorization", kind: "apikey", provider: "openrouter" }).select("id").single();
        if (error || !data) throw new Error(error?.message ?? "Not saved");
        id = data.id;
      }
      const r = await sb.rpc("set_library_secret", { p_conn: id, p_secret: key });
      if (r.error) throw new Error(r.error.message);
      await sb.from("library_connections").update({ enabled: true }).eq("id", id);
      await sb.rpc("log_audit", { p_org: c.org.id, p_action: "ai.key", p_target: "openrouter", p_detail: {} });
      q = `ok=${encodeURIComponent(`Saved. Every AI step now uses your organisation's key${t.limit_remaining != null ? `, with $${Number(t.limit_remaining).toFixed(2)} left on it` : ""}.`)}`;
    } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
    revalidatePath("/settings/models");
    redirect(`/settings/models?${q}`);
  }
  async function dropKey() {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/settings/models");
    const sb = await supabaseServer();
    await sb.from("library_connections").delete().eq("org_id", c.org.id).eq("provider", "openrouter");
    redirect(`/settings/models?ok=${encodeURIComponent("Removed. AI steps use the engine's own key, if it has one.")}`);
  }

  const sb = await supabaseServer();
  const [{ data: ms }, { data: calls }] = await Promise.all([
    sb.from("model_settings").select("routes,limit_per_run_usd,ask_before_run,confidential_to_free").eq("org_id", c.org.id).maybeSingle(),
    sb.from("model_calls").select("task,model,cost_usd,ok,at").eq("org_id", c.org.id).order("at", { ascending: false }).limit(25),
  ]);
  let routes: Routes | null = null, err = "";
  try { routes = await engine<Routes>("/llm/routes"); } catch (e) { err = (e as Error).message; }
  const chosen = (ms?.routes ?? {}) as Record<string, string>;

  async function save(fd: FormData) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) throw new Error("Not allowed");
    const r = await engine<Routes>("/llm/routes");
    const out: Record<string, string> = {};
    for (const [k, t] of Object.entries(r.tasks)) { const v = String(fd.get(k) ?? ""); if (v && t.allowed.some((m) => m.key === v)) out[k] = v; }
    const sb = await supabaseServer();
    await sb.from("model_settings").upsert({ org_id: c.org.id, routes: out, limit_per_run_usd: Number(fd.get("limit") ?? 5), ask_before_run: fd.get("ask") === "on" });
    revalidatePath("/settings/models");
  }

  return (
    <>
      <div className="head"><div><h3 style={{ margin: "0 0 4px" }}>Models and credits</h3><span className="note">These are your organisation&apos;s defaults. Anyone who can run AI can pick another allowed model at each AI button; free models never appear for confidential projects.</span></div></div>
      {ok && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)" }}>{ok}</div>}
      {kerr && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)" }}>{kerr}</div>}
      <div className="box aikey">
        <div className="aikey-top">
          <div><h3 style={{ margin: 0 }}>AI key</h3>
            <p className="note" style={{ margin: "4px 0 0" }}>LuminaMed reaches Claude and the other models through OpenRouter. Add your organisation&apos;s key here, and nobody needs to touch Vercel. It&apos;s kept in Vault and never shown again.</p></div>
          {credits && credits.key !== "none" && credits.ok && (
            <div className="credits"><span className="note">{credits.key === "org" ? "Your key" : "The engine's key"}</span>
              <b>{credits.limit_remaining != null ? `$${Number(credits.limit_remaining).toFixed(2)} left` : `$${Number(credits.usage ?? 0).toFixed(2)} used`}</b>
              <span className="note">{credits.limit != null ? `of $${Number(credits.limit).toFixed(2)}` : "no spending limit set"}</span></div>)}
        </div>
        {credits?.key === "none" && <p className="tip">No AI key yet, so the agents can&apos;t run. Add one below.</p>}
        {credits && credits.key !== "none" && !credits.ok && <p className="err">{credits.key === "org" ? "Your saved key" : "The engine's key"} isn&apos;t working: {credits.error}. It may have run out of credit, or been revoked.</p>}
        <form action={saveKey} className="wrapb" style={{ marginTop: 10 }}>
          <input type="password" name="key" autoComplete="off" placeholder={credits?.key === "org" ? "Paste a new key to replace the saved one" : "sk-or-v1-…"} aria-label="OpenRouter API key" style={{ flex: 1, minWidth: 260 }} />
          <Submit className="pri" busy="Checking the key…">Test and save</Submit>
        </form>
        <p className="note" style={{ margin: "6px 0 0" }}>Get a key and add credit at openrouter.ai, under Keys. We check it with OpenRouter before saving.</p>
        {credits?.key === "org" && <form action={dropKey} style={{ marginTop: 8 }}><Submit className="sm danger" busy="Removing…" confirm="Remove your organisation's AI key?">Remove the saved key</Submit></form>}
      </div>
      {err ? <div className="pend">The engine isn&apos;t reachable yet: {err}</div> : (
        <form action={save} className="box rt">
          {Object.entries(routes!.tasks).map(([k, t]) => (
            <div className="mcard" key={k}>
              <div><b>{t.label}</b><div className="note">{t.free_models_allowed ? "Free models allowed for public data" : "Quality-critical: Claude only"}</div></div>
              <select name={k} defaultValue={chosen[k] ?? ""} aria-label={`Model for ${t.label}`}>
                <option value="">Recommended: {t.default.name ?? t.default.id}</option>
                {t.allowed.map((m) => <option key={m.key} value={m.key}>{m.name ?? m.id} · {m.free ? "free" : `about $${(m.est_usd ?? 0).toFixed(2)} a run`}</option>)}
              </select>
            </div>
          ))}
          <label className="tog"><input type="checkbox" name="ask" defaultChecked={ms?.ask_before_run ?? true} /> Ask before each run, with the models and the estimated cost</label>
          <label className="f" style={{ maxWidth: 260 }}>Stop paid calls in one run above (USD)<input type="number" name="limit" min={0} step={1} defaultValue={Number(ms?.limit_per_run_usd ?? 5)} /></label>
          <button className="pri">Save</button>
        </form>
      )}
      <div className="box"><h3>Recent model calls</h3>
        {(calls ?? []).length ? <table className="t"><thead><tr><th>Task</th><th>Model</th><th>Cost</th><th>Result</th></tr></thead><tbody>{(calls ?? []).map((x, i) => <tr key={i}><td>{x.task}</td><td>{x.model}</td><td>${Number(x.cost_usd).toFixed(4)}</td><td>{x.ok ? "OK" : "Failed check, retried"}</td></tr>)}</tbody></table> : <p className="note">No calls yet.</p>}
      </div>
    </>
  );
}
