import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

async function createOrg(fd: FormData) {
  "use server";
  const sb = await supabaseServer();
  const { error } = await sb.rpc("create_org", { p_name: String(fd.get("name") ?? "") });
  if (error) throw new Error(error.message);
  redirect("/projects");
}

export default function Setup() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--panel)" }}>
      <form action={createOrg} style={{ width: "min(460px,100%)", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 18, padding: 28, display: "grid", gap: 12 }}>
        <h2>Set up your organisation</h2>
        <p className="note" style={{ margin: 0 }}>You become its Head / Admin. You can rename roles, invite people and add your logo and colours next.</p>
        <label className="f">Organisation name<input type="text" name="name" required minLength={2} /></label>
        <button className="pri">Create organisation</button>
      </form>
    </main>
  );
}
