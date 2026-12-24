import { ModelSelect } from "@/components/ModelSelect";
import { modelChoices } from "@/lib/models";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { makePlan, runExplore, runSearch } from "./actions";

// Research runs and AI calls can take a few minutes.
export const maxDuration = 300;

export default async function Research({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; ran?: string; ok?: string }> }) {
  const { id } = await params;
  const { err, ran, ok } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: p }, { data: searches }, { count }] = await Promise.all([
    sb.from("projects").select("brief,confidential").eq("id", id).single(),
    sb.from("searches").select("library,query,total,retrieved,ran_at").eq("project_id", id).order("ran_at", { ascending: false }).limit(20),
    sb.from("records").select("id", { count: "exact", head: true }).eq("project_id", id),
  ]);
  const plan = (p?.brief as { plan?: { concepts: { name: string; terms: string[]; mesh?: string[] }[]; pubmed: string; europepmc?: string; ctgov?: string; questions?: string[]; years?: number[] } })?.plan;
  const can = c.can("agents");
  const choices = can ? await modelChoices(c.org.id) : null;
  const { data: libs } = await sb.from("library_connections").select("name").eq("org_id", c.org.id).eq("enabled", true).order("created_at");
  return (
    <>
    {err && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)", marginBottom: 14 }}><b>That didn&apos;t work.</b> <span>{err}</span></div>}
    {ok && !err && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", marginBottom: 14 }}>{ok}</div>}
    {ran && !err && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", marginBottom: 14 }}>Searches finished. The sources are on the Evidence tab.</div>}
    <div className="rv">
      <div>
        <div className="box">
          <h3>1. Search plan</h3>
          <p className="note" style={{ marginTop: -6 }}>Claude turns the brief into concepts, MeSH terms and one query per library. You can edit each query before it runs.</p>
          <form action={makePlan.bind(null, id)} style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
            <div style={{ minWidth: 260 }}><ModelSelect choices={choices} task="terms" confidential={p?.confidential ?? true} /></div>
            <button className={plan ? "sm" : "pri"} disabled={!can}>{plan ? "Make a new plan" : "Make the search plan"}</button>
          </form>
          {plan && (
            <>
              <h4 style={{ margin: "14px 0 6px" }}>Evidence questions</h4>
              <ul style={{ margin: 0 }}>{(plan.questions ?? []).map((q, i) => <li key={i}>{q}</li>)}</ul>
              <h4 style={{ margin: "14px 0 6px" }}>Concepts</h4>
              {plan.concepts.map((x, i) => <p key={i} style={{ margin: "0 0 6px" }}><b>{x.name}:</b> {[...x.terms, ...(x.mesh ?? []).map((m) => m + " [MeSH]")].join(", ")}</p>)}
            </>
          )}
        </div>
        {plan && (
          <form action={runSearch.bind(null, id)} className="box" style={{ display: "grid", gap: 10 }}>
            <h3>2. Run the searches</h3>
            {(["pubmed", "europepmc", "ctgov"] as const).map((l) => (
              <label className="f" key={l}>
                <span><input type="checkbox" name={l} defaultChecked /> {{ pubmed: "PubMed", europepmc: "Europe PMC", ctgov: "ClinicalTrials.gov" }[l]}</span>
                <textarea name={`q_${l}`} rows={3} defaultValue={plan[l] ?? ""} style={{ font: "13px/1.5 ui-monospace,Menlo,monospace", border: "1px solid var(--line)", borderRadius: 10, padding: 8 }} />
              </label>
            ))}
            <p className="note" style={{ margin: 0 }}>Searches run in Python through each library&apos;s own API. Duplicates are merged and clear matches are screened in code; borderline records are screened by Claude on the Evidence tab.</p>
            <div><button className="pri" disabled={!can}>Run searches</button></div>
          </form>
        )}
        <form action={runExplore.bind(null, id)} className="box" style={{ display: "grid", gap: 10 }}>
          <h3>3. Explore with AI (optional)</h3>
          <p className="note" style={{ margin: 0 }}>An AI agent runs its own searches across the libraries you tick, follows leads, and suggests sources. Every suggestion is checked against PubMed, Crossref or ClinicalTrials.gov before it&apos;s added, and every search it ran goes in the search log.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
            {([["search_pubmed", "PubMed"], ["search_europepmc", "Europe PMC"], ["search_ctgov", "ClinicalTrials.gov"]] as const).map(([k, l]) => <label key={k}><input type="checkbox" name={k} defaultChecked /> {l}</label>)}
            {(libs ?? []).map((l) => <label key={l.name}><input type="checkbox" name="lib" value={l.name} defaultChecked /> {l.name}</label>)}
          </div>
          {!(libs ?? []).length && c.can("integ") && <p className="note" style={{ margin: 0 }}>To add your own licensed libraries, go to Libraries in the side menu.</p>}
          <div style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
            <div style={{ minWidth: 260 }}><ModelSelect choices={choices} task="explore" confidential={p?.confidential ?? true} /></div>
            <button className="pri" disabled={!can}>Run the explore agent</button>
          </div>
          <p className="note" style={{ margin: 0 }}>Takes 1 to 4 minutes. It costs more than the plain searches, usually under a dollar with Claude Sonnet.</p>
        </form>
      </div>
      <div className="box">
        <h3>Search log</h3>
        <p className="note" style={{ marginTop: -6 }}>{count ?? 0} unique records kept so far. Every query is saved exactly as sent, so a reviewer can rerun it.</p>
        {(searches ?? []).length ? (searches ?? []).map((s, i) => (
          <div className="flag" key={i} style={{ display: "block" }}>
            <b>{s.library}</b> <span className="note">{s.total} found · {s.retrieved} retrieved · {new Date(s.ran_at).toLocaleString("en-GB")}</span>
            <pre style={{ whiteSpace: "pre-wrap", font: "12.5px/1.5 ui-monospace,Menlo,monospace", background: "var(--panel)", borderRadius: 8, padding: 8, margin: "6px 0 0" }}>{s.query}</pre>
          </div>
        )) : <p className="note">No searches yet.</p>}
      </div>
    </div>
    </>
  );
}
