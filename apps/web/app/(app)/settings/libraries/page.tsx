import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { engine } from "@/lib/engine";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

type Test = { server: string; tools: { name: string; description: string }[] };

/** Admins connect libraries that offer an MCP server, such as a licensed database. Keys go to Supabase Vault. */
export default async function Libraries({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const c = await getCtx();
  if (!c.can("integ")) redirect("/projects");
  const { ok, err } = await searchParams;
  const sb = await supabaseServer();
  const { data: rows } = await sb.from("library_connections").select("id,name,url,header_name,has_secret,enabled,created_at").eq("org_id", c.org.id).order("created_at");

  async function add(fd: FormData) {
    "use server";
    const c = await getCtx();
    if (!c.can("integ")) redirect("/projects");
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
    const sb = await supabaseServer();
    await sb.from("library_connections").update({ enabled: on }).eq("id", id);
    revalidatePath("/settings/libraries");
  }

  async function remove(id: string) {
    "use server";
    const sb = await supabaseServer();
    await sb.from("library_connections").delete().eq("id", id);
    revalidatePath("/settings/libraries");
  }

  return (
    <>
      <div className="head"><div><h2>Libraries</h2><span className="note">PubMed, Europe PMC, ClinicalTrials.gov and Crossref are built in. Connect other libraries here if they offer an MCP server, for example a database your company licenses.</span></div></div>
      {ok && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)" }}>{ok}</div>}
      {err && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)" }}>{err}</div>}
      <div className="box">
        <h3>Connected libraries</h3>
        {(rows ?? []).length ? (rows ?? []).map((r) => (
          <div key={r.id} className="flag">
            <div><b>{r.name}</b> {r.enabled ? <span className="chip g">On</span> : <span className="chip">Off</span>} {r.has_secret && <span className="chip t">Key saved</span>}
              <div className="note">{r.url}</div></div>
            <div style={{ display: "flex", gap: 6 }}>
              <form action={test.bind(null, r.id)}><button className="sm">Test</button></form>
              <form action={toggle.bind(null, r.id, !r.enabled)}><button className="sm">{r.enabled ? "Turn off" : "Turn on"}</button></form>
              <form action={remove.bind(null, r.id)}><button className="sm">Remove</button></form>
            </div>
          </div>
        )) : <p className="note">None yet.</p>}
      </div>
      <form action={add} className="box" style={{ display: "grid", gap: 10, maxWidth: 720 }}>
        <h3>Connect a library</h3>
        <label className="f">Name<input type="text" name="name" required minLength={2} maxLength={60} placeholder="Embase (company licence)" /></label>
        <label className="f">MCP server address<input type="text" name="url" required placeholder="https://mcp.example.com/mcp" /></label>
        <div className="row2" style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
          <label className="f">Key header<input type="text" name="header" defaultValue="Authorization" /></label>
          <label className="f">Key or token (if the library needs one)<input type="password" name="secret" autoComplete="off" placeholder="Bearer ..." /></label>
        </div>
        <p className="note" style={{ margin: 0 }}>We test the connection before saving. The key is stored in Supabase Vault, is never shown again, and is only sent to that library from the engine. The explore agent sends search terms from the brief to each library you turn on.</p>
        <div><button className="pri">Test and connect</button></div>
      </form>
    </>
  );
}
