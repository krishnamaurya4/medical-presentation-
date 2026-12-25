import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { Submit } from "@/components/Submit";
import { API_BASE, CATALOG, KEYED } from "@/lib/catalog";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

type Test = { server: string; tools: { name: string; description: string }[] };

/** Admins connect libraries that offer an MCP server, such as a licensed database. Keys go to Supabase Vault. */
export default async function Libraries({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const c = await getCtx();
  const admin = c.can("integ");
  const { ok, err } = await searchParams;
  const sb = await supabaseServer();
  const { data: rows } = await sb.from("library_connections").select("id,name,url,header_name,has_secret,enabled,created_at,kind,provider").eq("org_id", c.org.id).order("created_at");
  const byProvider = new Map((rows ?? []).filter((r) => r.provider).map((r) => [r.provider as string, r]));
  const mcpRows = (rows ?? []).filter((r) => r.kind === "mcp");

  /** Save a licensed library's API key: checked with a one-result search first, then kept in Vault. */
  async function saveKey(provider: string, fd: FormData) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/settings/libraries");
    const entry = KEYED.find((x) => x.key === provider);
    const key = String(fd.get("key") ?? "").trim();
    let msg = "";
    try {
      if (!entry || !key) throw new Error("Paste the key first.");
      const t = await engine<{ failed: string[]; log: { searches: { total: number }[] } }>("/search", { queries: [{ library: provider, query: "diabetes", max_results: 1 }], keys: { [provider]: key } });
      if (t.failed.length) throw new Error(`${entry.name} didn't accept the key: ${t.failed[0].split(": ").slice(1).join(": ").slice(0, 200)}`);
      const sb = await supabaseServer();
      let id = (await sb.from("library_connections").select("id").eq("org_id", c.org.id).eq("provider", provider).maybeSingle()).data?.id as string | undefined;
      if (!id) {
        const { data, error } = await sb.from("library_connections").insert({ org_id: c.org.id, name: entry.name.slice(0, 60), url: API_BASE[provider], header_name: "Authorization", kind: "apikey", provider }).select("id").single();
        if (error || !data) throw new Error(error?.message ?? "Not saved");
        id = data.id;
      }
      const r = await sb.rpc("set_library_secret", { p_conn: id, p_secret: key });
      if (r.error) throw new Error(r.error.message);
      await sb.from("library_connections").update({ enabled: true }).eq("id", id);
      await sb.rpc("log_audit", { p_org: c.org.id, p_action: "library.key", p_target: provider, p_detail: {} });
      msg = `ok=${encodeURIComponent(`${entry.name} is connected. A test search found ${t.log.searches[0]?.total ?? 0} results. It now shows on each project's Research step.`)}`;
    } catch (e) {
      msg = `err=${encodeURIComponent((e as Error).message)}`;
    }
    redirect(`/settings/libraries?${msg}`);
  }

  async function add(fd: FormData) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/settings/libraries");
    const name = String(fd.get("name") ?? "").trim(), url = String(fd.get("url") ?? "").trim();
    const header = String(fd.get("header") ?? "").trim() || "Authorization", secret = String(fd.get("secret") ?? "").trim();
    let msg = "";
    try {
      const t = await engine<Test>("/mcp/test", { name, url, header, secret });
      const sb = await supabaseServer();
      const { data, error } = await sb.from("library_connections").insert({ org_id: c.org.id, name, url, header_name: header }).select("id").single();
      if (error || !data) throw new Error(error?.message ?? "Not saved");
      if (secret) { const r = await sb.rpc("set_library_secret", { p_conn: data.id, p_secret: secret }); if (r.error) throw new Error(r.error.message); }
      await sb.rpc("log_audit", { p_org: c.org.id, p_action: "library.connect", p_target: name, p_detail: { url, tools: t.tools.length } });
      msg = `ok=${encodeURIComponent(`${name} connected. It offers ${t.tools.length} tool${t.tools.length === 1 ? "" : "s"}: ${t.tools.slice(0, 6).map((x) => x.name).join(", ")}.`)}`;
    } catch (e) {
      msg = `err=${encodeURIComponent(`Not connected: ${(e as Error).message}`)}`;
    }
    redirect(`/settings/libraries?${msg}`);
  }

  async function test(id: string) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/projects");
    const sb = await supabaseServer();
    let msg = "";
    try {
      const { data } = await sb.rpc("library_connection_for_test", { p_conn: id });
      const x = (data ?? [])[0];
      if (!x) throw new Error("not found");
      const t = await engine<Test>("/mcp/test", { name: x.name, url: x.url, header: x.header, secret: x.secret });
      msg = `ok=${encodeURIComponent(`${x.name} works. Tools: ${t.tools.slice(0, 8).map((y) => y.name).join(", ") || "none"}.`)}`;
    } catch (e) {
      msg = `err=${encodeURIComponent((e as Error).message)}`;
    }
    redirect(`/settings/libraries?${msg}`);
  }

  async function toggle(id: string, on: boolean) {
    "use server";
    if (!(await getCtx()).can("integ")) return;
    const sb = await supabaseServer();
    await sb.from("library_connections").update({ enabled: on }).eq("id", id);
    revalidatePath("/settings/libraries");
  }

  async function remove(id: string) {
    "use server";
    if (!(await getCtx()).can("integ")) return;
    const sb = await supabaseServer();
    await sb.from("library_connections").delete().eq("id", id);
    revalidatePath("/settings/libraries");
  }

  const status = (key: string, method: string) => {
    if (method === "builtin") return <span className="chip g">Built in · ready</span>;
    const r = byProvider.get(key) ?? mcpRows.find((x) => x.name.toLowerCase().startsWith(key));
    if (r && r.enabled) return <span className="chip g">Connected</span>;
    if (r) return <span className="chip">Turned off</span>;
    return <span className="chip w">{method === "apikey" ? "Needs your API key" : "Connect through MCP"}</span>;
  };
  return (
    <>
      <div className="head"><div><h3 style={{ margin: "0 0 4px" }}>Libraries and connectors</h3>
        <span className="note">Every library LuminaMed can search, by category. Built-in libraries work now. Licensed ones work once {admin ? "you add" : "an admin adds"} your organisation&apos;s API key. Anything else connects through the provider&apos;s MCP server.</span></div></div>
      {ok && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", marginBottom: 14 }}>{ok}</div>}
      {err && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)", marginBottom: 14 }}>{err}</div>}
      {CATALOG.map((cat) => (
        <section key={cat.name} style={{ marginBottom: 22 }}>
          <h3 style={{ margin: "0 0 2px" }}>{cat.name}</h3><p className="note" style={{ margin: "0 0 10px" }}>{cat.about}</p>
          <div className="libgrid">
            {cat.items.map((x) => (
              <div key={x.key} className="libcard">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}><b>{x.name}</b>{status(x.key, x.method)}</div>
                <p className="note" style={{ margin: "4px 0 0" }}>{x.about}</p>
                {x.method === "apikey" && admin && (
                  <details style={{ marginTop: 8 }}><summary>{byProvider.has(x.key) ? "Change the key" : "Add the API key"}</summary>
                    <form action={saveKey.bind(null, x.key)} style={{ display: "grid", gap: 6, marginTop: 8 }}>
                      <input type="password" name="key" autoComplete="off" placeholder={x.keyHelp} aria-label={`${x.name} API key`} />
                      <span className="note">{x.keyHelp}. {x.keyUrl && <>Get one at <a href={x.keyUrl} target="_blank" rel="noreferrer">{x.keyUrl.replace("https://", "")}</a>.</>} We test it with one search, then keep it in Vault. It&apos;s never shown again.</span>
                      <div><Submit className="sm pri" busy="Testing the key…">Test and save</Submit></div>
                    </form>
                  </details>)}
                {x.method === "mcp" && (
                  <p className="note" style={{ margin: "8px 0 0" }}>{x.note ? `${x.note} ` : ""}{admin ? <>Add its MCP address under <a href="#mcp">Connect through MCP</a> below.</> : "Ask an admin to connect it."}</p>)}
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="box" style={{ marginBottom: 14 }}>
        <h3>About signing in</h3>
        <p className="note" style={{ margin: 0 }}>Publishers like Elsevier, Wiley and Springer Nature don&apos;t let other apps sign in with a person&apos;s username. Instead they give API keys tied to your organisation&apos;s subscription, usually through your librarian or the publisher&apos;s developer portal. MCP servers that ask you to sign in through the provider&apos;s own page aren&apos;t supported yet.</p>
      </div>
      <div className="box">
        <h3>Your MCP connections</h3>
        {mcpRows.length ? mcpRows.map((r) => (
          <div key={r.id} className="flag">
            <div><b>{r.name}</b> {r.enabled ? <span className="chip g">On</span> : <span className="chip">Off</span>} {r.has_secret && <span className="chip t">Key saved</span>}
              <div className="note">{r.url}</div></div>
            {admin && <div style={{ display: "flex", gap: 6 }}>
              <form action={test.bind(null, r.id)}><button className="sm">Test</button></form>
              <form action={toggle.bind(null, r.id, !r.enabled)}><button className="sm">{r.enabled ? "Turn off" : "Turn on"}</button></form>
              <form action={remove.bind(null, r.id)}><button className="sm">Remove</button></form>
            </div>}
          </div>
        )) : <p className="note">None yet.</p>}
      </div>
      {admin && <form action={add} id="mcp" className="box" style={{ display: "grid", gap: 10, maxWidth: 720 }}>
        <h3>Connect through MCP</h3>
        <label className="f">Name<input type="text" name="name" required minLength={2} maxLength={60} placeholder="Embase (company licence)" /></label>
        <label className="f">MCP server address<input type="text" name="url" required placeholder="https://mcp.example.com/mcp" /></label>
        <div className="row2" style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
          <label className="f">Key header<input type="text" name="header" defaultValue="Authorization" /></label>
          <label className="f">Key or token (if the library needs one)<input type="password" name="secret" autoComplete="off" placeholder="Bearer ..." /></label>
        </div>
        <p className="note" style={{ margin: 0 }}>We test the connection before saving. The key is stored in Supabase Vault, is never shown again, and is only sent to that library from the engine. The explore agent sends search terms from the brief to each library you turn on.</p>
        <div><Submit className="pri" busy="Testing…">Test and connect</Submit></div>
      </form>}
    </>
  );
}
