import { redirect } from "next/navigation";
import { Submit } from "@/components/Submit";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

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

export default async function Brief({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; err?: string }> }) {
  const { id } = await params;
  const { saved, err } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("brief,confidential").eq("id", id).single();
  const brief = (p?.brief ?? {}) as Record<string, string>;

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
  );
}
