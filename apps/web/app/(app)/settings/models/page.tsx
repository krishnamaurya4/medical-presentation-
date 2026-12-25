import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

type M = { key: string; id: string; name?: string; free: boolean; est_usd?: number };
type Routes = { tasks: Record<string, { label: string; default: M; allowed: M[]; free_models_allowed: boolean }> };

export default async function Models() {
  const c = await getCtx();
  if (!c.can("integ")) redirect("/projects");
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
      <div className="head"><div><a href="/home" className="back">← Home</a><h2>Models and credits</h2><span className="note">These are your organisation&apos;s defaults. Anyone who can run AI can pick another allowed model at each AI button; free models never appear for confidential projects.</span></div></div>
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
