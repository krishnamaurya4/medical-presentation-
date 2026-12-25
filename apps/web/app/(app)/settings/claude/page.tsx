import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { NewKey } from "./NewKey";

/** Each person makes their own key. Claude then sees exactly the projects that person can see in LuminaMed, read-only. */
export default async function ConnectClaude() {
  const c = await getCtx();
  const sb = await supabaseServer();
  const { data: keys } = await sb.from("api_tokens").select("id,name,prefix,last_used_at,expires_at,created_at").eq("user_id", c.userId).order("created_at", { ascending: false });
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;

  async function create(_: unknown, fd: FormData): Promise<{ key?: string; error?: string }> {
    "use server";
    const sb = await supabaseServer();
    const { data, error } = await sb.rpc("create_api_token", { p_name: String(fd.get("name") ?? "Claude").trim() || "Claude" });
    if (error) return { error: error.message };
    revalidatePath("/settings/claude");
    return { key: data as string };
  }
  async function revoke(id: string) {
    "use server";
    const sb = await supabaseServer();
    await sb.from("api_tokens").delete().eq("id", id);
    redirect("/settings/claude");
  }

  return (
    <>
      <div className="head"><div><h3 style={{ margin: "0 0 4px" }}>Claude access: ask Claude about your projects</h3><span className="note">Ask Claude about your LuminaMed projects: their briefs, evidence, decks and search logs. Claude can read, never change anything, and sees only the projects you can see here.</span></div></div>
      <div className="box">
        <h3>1. Make a key</h3>
        <NewKey action={create} base={base} />
      </div>
      <div className="box">
        <h3>2. Add it to Claude</h3>
        <p style={{ marginTop: 0 }}><b>Claude Code</b>, in a terminal:</p>
        <pre style={{ whiteSpace: "pre-wrap", background: "var(--panel)", padding: 10, borderRadius: 10, fontSize: 13 }}>{`claude mcp add --transport http luminamed ${base}/api/mcp --header "Authorization: Bearer YOUR_KEY"`}</pre>
        <p><b>Claude on the web or desktop app</b>: Settings &gt; Connectors &gt; Add custom connector. Name it LuminaMed and paste this address, with your key at the end:</p>
        <pre style={{ whiteSpace: "pre-wrap", background: "var(--panel)", padding: 10, borderRadius: 10, fontSize: 13 }}>{`${base}/api/mcp/YOUR_KEY`}</pre>
        <p className="note">Anyone with that address can read what you can read, so don&apos;t share it. Remove the key below if it leaks. Keys expire after 180 days.</p>
        <p style={{ marginBottom: 0 }}><b>Then ask things like:</b> “List my LuminaMed projects”, “What evidence does Diabetes 1 have on cardiovascular death?”, “Summarise the Diabetes 1 deck for a cardiologist and list every number with its source”, “Which slides cite sources that aren&apos;t in the kept evidence?”</p>
      </div>
      <div className="box">
        <h3>Your keys</h3>
        {(keys ?? []).length ? (keys ?? []).map((k) => (
          <div key={k.id} className="flag">
            <div><b>{k.name}</b> <span className="note">{k.prefix}… · made {new Date(k.created_at).toLocaleDateString("en-GB")} · {k.last_used_at ? `last used ${new Date(k.last_used_at).toLocaleString("en-GB")}` : "not used yet"} · expires {new Date(k.expires_at).toLocaleDateString("en-GB")}</span></div>
            <form action={revoke.bind(null, k.id)}><button className="sm">Remove</button></form>
          </div>
        )) : <p className="note">No keys yet.</p>}
      </div>
    </>
  );
}
