import Link from "next/link";
import { Submit } from "@/components/Submit";
import { libName } from "@/lib/libraries";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { extractFindings, reviewFinding, screenWithAi, setScreen } from "./actions";

export const maxDuration = 300;

type Rec = { title: string; journal: string; year: number | null; authors: { family: string }[]; publication_types: string[]; url: string; source?: string; extra?: { found_in?: string[]; preprint?: boolean } };

export default async function Evidence({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; ok?: string; err?: string }> }) {
  const { id } = await params;
  const { s, ok, err } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  let q = sb.from("records").select("id,key,data,screen,screen_reason,access").eq("project_id", id).order("screen").limit(300);
  if (s) q = q.eq("screen", s);
  const [{ data }, { data: counts }, { data: ev }] = await Promise.all([
    q, sb.from("records").select("screen").eq("project_id", id),
    sb.from("evidence").select("id,record_id,claim,passage,numbers,review,model").eq("project_id", id).order("created_at").limit(400),
  ]);
  const n = (k: string) => (counts ?? []).filter((x) => x.screen === k).length;
  const byRec = new Map<string, NonNullable<typeof ev>>();
  (ev ?? []).forEach((e) => byRec.set(e.record_id, [...(byRec.get(e.record_id) ?? []), e]));
  const edit = c.can("edit"), agents = c.can("agents");
  const waiting = n("borderline") + n("pending");
  return (
    <>
      {err && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)", marginBottom: 14 }}><b>That didn&apos;t work.</b> {err}</div>}
      {ok && !err && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", marginBottom: 14 }}>{ok}</div>}
      <div className="kpis">
        <div className="kpi"><b>{counts?.length ?? 0}</b><span>unique sources</span></div>
        <div className="kpi"><b>{n("include")}</b><span>kept</span></div>
        <div className="kpi"><b style={{ color: "var(--warn)" }}>{waiting}</b><span>borderline, for Claude or you</span></div>
        <div className="kpi"><b>{(ev ?? []).filter((e) => e.review !== "Rejected").length}</b><span>findings with exact passages</span></div>
      </div>
      {agents && (
        <div className="box" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
          <form action={screenWithAi.bind(null, id)}><Submit className={waiting ? "pri sm" : "sm"} disabled={!waiting} busy="Screening… about a minute">Screen {waiting || ""} borderline with Claude</Submit></form>
          <form action={extractFindings.bind(null, id)}><Submit className={n("include") ? "pri sm" : "sm"} disabled={!n("include")} busy="Extracting… 1 to 3 minutes">Extract findings from kept sources</Submit></form>
          <span className="note">Claude gives a reason for every decision. Each finding keeps the exact passage it came from, and a passage that isn&apos;t in the source is rejected.</span>
        </div>
      )}
      <div className="seg" style={{ marginBottom: 12 }}>
        {[["", "All"], ["include", "Kept"], ["borderline", "Borderline"], ["exclude", "Excluded"]].map(([k, l]) => <Link key={k} className={(s ?? "") === k ? "on" : ""} href={`/p/${id}/evidence${k ? `?s=${k}` : ""}`} style={{ padding: "8px 12px", textDecoration: "none", color: "inherit", borderRadius: 10 }}>{l}</Link>)}
      </div>
      {!(data ?? []).length && <div className="empty" style={{ padding: 24 }}>No sources here yet. Run the searches on the Research step, or ask the chat on the Slides step to do it.</div>}
      <div className="evl">
        {(data ?? []).map((r) => { const d = r.data as Rec; const found = d.extra?.found_in?.length ? d.extra.found_in : d.source ? [d.source] : [];
          const f = byRec.get(r.id) ?? [];
          return (
          <div key={r.id} className="evr">
            <div className="evh">
              <div style={{ minWidth: 0 }}>
                <b>{d.title}</b>
                <div className="note">{d.authors?.[0]?.family ?? ""}{d.authors?.length > 1 ? " et al" : ""} · {d.journal} {d.year ?? ""}{found.length ? ` · from ${found.map(libName).join(", ")}` : ""}
                  {" · "}{(d.publication_types ?? []).slice(0, 1).join(", ")}{d.extra?.preprint ? " · preprint" : ""}
                  {" · "}{{ free_full_text: "free full text", abstract_only: "abstract only", paid: "paid access", unknown: "access unknown" }[r.access as string] ?? r.access}
                  {d.url ? <> · <a href={d.url} target="_blank" rel="noreferrer">open</a></> : null}</div>
              </div>
              <div className="evs">
                <span className={"chip " + (r.screen === "include" ? "g" : r.screen === "exclude" ? "" : "w")}>{{ include: "Kept", exclude: "Excluded", borderline: "Borderline", pending: "Not screened" }[r.screen as string] ?? r.screen}</span>
                {edit && <div className="wrapb">
                  {r.screen !== "include" && <form action={setScreen.bind(null, id, r.id, "include")}><button className="sm">Keep</button></form>}
                  {r.screen !== "exclude" && <form action={setScreen.bind(null, id, r.id, "exclude")}><button className="sm">Exclude</button></form>}
                </div>}
              </div>
            </div>
            {r.screen_reason && <div className="note" style={{ marginTop: 4 }}>Why: {r.screen_reason}</div>}
            {f.length > 0 && <div className="fnd">{f.map((e) => (
              <div key={e.id} className={"fi2" + (e.review === "Rejected" ? " rej" : "")}>
                <div><b>{e.claim}</b><blockquote>“{e.passage}”</blockquote></div>
                <div className="evs">
                  <span className={"chip " + (e.review === "Accepted" ? "g" : e.review === "Rejected" ? "c" : "w")}>{e.review === "Waiting" ? "To review" : e.review}</span>
                  {edit && <div className="wrapb">
                    {e.review !== "Accepted" && <form action={reviewFinding.bind(null, id, e.id, "Accepted")}><button className="sm">Accept</button></form>}
                    {e.review !== "Rejected" && <form action={reviewFinding.bind(null, id, e.id, "Rejected")}><button className="sm">Reject</button></form>}
                  </div>}
                </div>
              </div>))}</div>}
          </div>); })}
      </div>
    </>
  );
}
