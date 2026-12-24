import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

type Rec = { title: string; journal: string; year: number | null; authors: { family: string }[]; publication_types: string[]; url: string; extra?: { found_in?: string[]; preprint?: boolean } };

export default async function Evidence({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const { id } = await params;
  const { s } = await searchParams;
  const sb = await supabaseServer();
  let q = sb.from("records").select("id,key,data,screen,screen_reason,access").eq("project_id", id).limit(300);
  if (s) q = q.eq("screen", s);
  const { data } = await q;
  const { data: counts } = await sb.from("records").select("screen").eq("project_id", id);
  const n = (k: string) => (counts ?? []).filter((x) => x.screen === k).length;
  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{counts?.length ?? 0}</b><span>unique records</span></div>
        <div className="kpi"><b>{n("include")}</b><span>kept by the screen</span></div>
        <div className="kpi"><b style={{ color: "var(--warn)" }}>{n("borderline")}</b><span>borderline, for Claude or you</span></div>
        <div className="kpi"><b>{n("exclude")}</b><span>excluded</span></div>
      </div>
      <div className="seg" style={{ marginBottom: 12 }}>
        {[["", "All"], ["include", "Kept"], ["borderline", "Borderline"], ["exclude", "Excluded"]].map(([k, l]) => <Link key={k} className={(s ?? "") === k ? "on" : ""} href={`/p/${id}/evidence${k ? `?s=${k}` : ""}`} style={{ padding: "8px 12px", textDecoration: "none", color: "inherit", borderRadius: 10 }}>{l}</Link>)}
      </div>
      <div className="scroll"><table className="t"><thead><tr><th>Source</th><th>Design</th><th>Access</th><th>Screen</th></tr></thead><tbody>
        {(data ?? []).map((r) => { const d = r.data as Rec; return (
          <tr key={r.id}>
            <td><b>{d.title}</b><br /><span className="note">{d.authors?.[0]?.family ?? ""}{d.authors?.length > 1 ? " et al" : ""} · {d.journal} {d.year ?? ""} · found in {(d.extra?.found_in ?? []).join(", ")}{d.url ? <> · <a href={d.url} target="_blank" rel="noreferrer">open</a></> : null}</span></td>
            <td>{(d.publication_types ?? []).slice(0, 2).join(", ")}{d.extra?.preprint ? " · preprint" : ""}</td>
            <td><span className={"chip " + (r.access === "free_full_text" ? "g" : r.access === "paid" ? "c" : "")}>{{ free_full_text: "Full text, free", abstract_only: "Abstract only", paid: "Paid", unknown: "Unknown" }[r.access as string] ?? r.access}</span></td>
            <td><span className={"chip " + (r.screen === "include" ? "g" : r.screen === "borderline" ? "w" : "")}>{r.screen}</span>{r.screen_reason ? <div className="note">{r.screen_reason}</div> : null}</td>
          </tr>); })}
      </tbody></table></div>
    </>
  );
}
