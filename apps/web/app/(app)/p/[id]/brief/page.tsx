import { redirect } from "next/navigation";
import { Submit } from "@/components/Submit";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { live, useInProject, type Item } from "@/lib/knowledge";

export const maxDuration = 300;

const FIELDS: [string, string, string][] = [
  ["objective", "Objective", "Scientific exchange on cardiovascular outcomes of SGLT2 inhibitors and GLP-1 receptor agonists"],
  ["audience", "Audience", "Cardiologists in India, via MSLs"],
  ["country", "Country", "India"],
  ["cutoff", "Evidence cut-off", ""],
  ["approved", "Approved indications in that country", "Type 2 diabetes; heart failure; chronic kidney disease"],
  ["products", "Products and comparators", "empagliflozin, dapagliflozin, liraglutide, semaglutide"],
  ["scope", "Scope rules", "Approved indications only; Indian real-world data if available"],
  ["slides", "Number of slides", "9"],
];

const KN: Record<string, string> = { claim: "Claim", slide: "Slide", reference: "Reference", document: "Document", brand_rule: "Brand rule", note: "Note" };

export default async function Brief({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; err?: string; kq?: string; kok?: string }> }) {
  const { id } = await params;
  const { saved, err, kq = "", kok } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const brief = (p?.brief ?? {}) as Record<string, string>;

  // Knowledge library: what this project already uses, and approved items that match the brief or a search.
  const { data: picked } = await sb.from("project_knowledge").select("item_id,knowledge_items(id,kind,title,status,expires_on,approval_code)").eq("project_id", id);
  const pickedIds = new Set((picked ?? []).map((x) => x.item_id));
  const words = (kq.trim() || [brief.products, brief.objective].filter(Boolean).join(" ")).replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/[\s,;]+/).filter((w) => w.length > 3).slice(0, 12);
  let sq = sb.from("knowledge_items").select("id,kind,title,status,expires_on,approval_code,product").eq("org_id", c.org.id).eq("status", "approved").limit(25);
  if (words.length) sq = sq.textSearch("fts", words.map((w) => w.replace(/^-+/, "")).join(" or "), { type: "websearch", config: "english" });
  const { data: found } = await sq.order("updated_at", { ascending: false });
  const offer = ((found ?? []) as Item[]).filter((k) => live(k) && !pickedIds.has(k.id));

  async function addKn(fd: FormData) {
    "use server";
    const c = await getCtx();
    const ids = fd.getAll("item").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 30);
    let q = "";
    try {
      if (!ids.length) throw new Error("Tick the items to add.");
      const r = await useInProject(await supabaseServer(), id, ids, c.email.split("@")[0]);
      q = `kok=${encodeURIComponent(`Added ${r.length} item${r.length === 1 ? "" : "s"}. Approved claims are now accepted evidence with their approved wording, and references are included sources.`)}`;
    } catch (e) { q = `err=${encodeURIComponent((e as Error).message)}`; }
    redirect(`/p/${id}/brief?${q}#knowledge`);
  }
  async function dropKn(itemId: string) {
    "use server";
    const sb = await supabaseServer();
    await sb.from("project_knowledge").delete().eq("project_id", id).eq("item_id", itemId);
    redirect(`/p/${id}/brief?kok=${encodeURIComponent("Removed from the project. Evidence it added stays until you reject it on the Evidence step.")}#knowledge`);
  }

  async function save(fd: FormData) {
    "use server";
    const sb = await supabaseServer();
    const { data: cur } = await sb.from("projects").select("brief").eq("id", id).single();
    const b: Record<string, unknown> = { ...((cur?.brief ?? {}) as Record<string, unknown>) }; // keeps the search plan
    FIELDS.forEach(([k]) => (b[k] = String(fd.get(k) ?? "").trim()));
    const { error } = await sb.from("projects").update({ brief: b, confidential: fd.get("confidential") === "on" }).eq("id", id);
    redirect(`/p/${id}/brief?${error ? `err=${encodeURIComponent(error.message)}` : `saved=${Date.now()}`}`);
  }

  return (
    <>
    <form action={save} className="box" style={{ display: "grid", gap: 12, maxWidth: 820 }}>
      {saved && !err && <p role="status" className="chip g" style={{ margin: 0, justifySelf: "start" }}>Brief saved</p>}
      {err && <p role="alert" className="err" style={{ margin: 0 }}>Not saved: {err}</p>}
      <p className="note" style={{ margin: 0 }}>The agents work only inside this brief. Changing it later asks which steps to run again.</p>
      {FIELDS.map(([k, l, ph]) => (
        <label className="f" key={k}>{l}
          {k === "objective" || k === "scope"
            ? <textarea name={k} rows={2} defaultValue={brief[k] ?? ""} placeholder={ph} style={{ font: "15px/1.5 Inter,sans-serif", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }} />
            : <input type={k === "cutoff" ? "date" : "text"} name={k} defaultValue={brief[k] ?? ""} placeholder={ph} />}
        </label>
      ))}
      <label className="tog"><input type="checkbox" name="confidential" defaultChecked={p?.confidential ?? true} /> This project holds confidential data. Free AI models are never used for it.</label>
      <div><Submit className="pri" disabled={!c.can("edit")} busy="Saving…">Save brief</Submit></div>
    </form>
    <section id="knowledge" className="box" style={{ maxWidth: 820 }}>
      <h3 style={{ marginBottom: 4 }}>From your knowledge library</h3>
      <p className="note" style={{ marginTop: 0 }}>The agents search your <a href="/knowledge">knowledge library</a> on their own. Items you add here come first: approved claims become accepted evidence with their approved wording, and brand rules apply to every deck.</p>
      {kok && <p role="status" className="chip g" style={{ margin: "0 0 8px" }}>{kok}</p>}
      {(picked ?? []).length > 0 && <div style={{ marginBottom: 10 }}>{(picked ?? []).map((x) => { const k = x.knowledge_items as unknown as Item; return k && (
        <div key={x.item_id} className="evrow" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="chip t">{KN[k.kind]}</span><b>{k.title}</b>{!live(k) && <span className="chip c">{k.status === "retired" ? "Retired" : k.status === "draft" ? "Not approved" : "Past its date"}</span>}
          {c.can("edit") && <form action={dropKn.bind(null, x.item_id)} style={{ marginLeft: "auto" }}><Submit className="sm" busy="Removing…">Remove</Submit></form>}
        </div>); })}</div>}
      <form action={`/p/${id}/brief#knowledge`} className="wrapb" style={{ marginBottom: 8 }}>
        <input type="search" name="kq" defaultValue={kq} placeholder="Search the library" style={{ flex: 1 }} aria-label="Search the library" /><button className="sm">Search</button>
      </form>
      {offer.length ? (
        <form action={addKn}>
          <p className="note" style={{ margin: "0 0 4px" }}>{kq ? `Approved items matching "${kq}":` : "Approved items that match this brief:"}</p>
          {offer.map((k) => <label key={k.id} className="tog" style={{ display: "flex", gap: 8, padding: "4px 0" }}><input type="checkbox" name="item" value={k.id} />
            <span><span className="chip t">{KN[k.kind]}</span> {k.title}{k.approval_code ? <span className="note"> · {k.approval_code}</span> : null}</span></label>)}
          <div style={{ marginTop: 8 }}><Submit className="sm pri" disabled={!c.can("edit")} busy="Adding…">Add to this project</Submit></div>
        </form>
      ) : <p className="note">{kq ? "No approved items match." : "No approved items match this brief yet."}</p>}
    </section>
    </>
  );
}
