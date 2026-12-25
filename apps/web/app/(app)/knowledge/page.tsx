import { FileUpload } from "@/components/FileUpload";
import { Submit } from "@/components/Submit";
import { SlideView } from "@/components/SlideView";
import { COLS, live, type Item } from "@/lib/knowledge";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { addItem, editItem, removeItem, setStatus, useFromForm } from "./actions";

export const maxDuration = 300;

const KIND: Record<string, [string, string]> = {
  claim: ["Approved claims", "Claim wording your medical and MLR teams approved, with its reference and supporting passage."],
  slide: ["Approved slides", "Slides from approved decks, with the sources they cite."],
  reference: ["References", "Papers, labels and guidelines your team relies on."],
  document: ["Documents", "Data on file, SmPCs, guidelines and other PDFs, read into text."],
  brand_rule: ["Brand rules", "How to write about your products, and words never to use. The agents follow these and the checks flag them."],
  note: ["Notes", "Meeting notes, field insights and anything else the team should know."],
};
const ONE: Record<string, string> = { claim: "Claim", slide: "Slide", reference: "Reference", document: "Document", brand_rule: "Brand rule", note: "Note" };

/** The company's knowledge library: what the agents reuse. Like Genspark's Second Brain, but with approval, expiry and an audit trail. */
export default async function Knowledge({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; status?: string; ok?: string; err?: string; open?: string }> }) {
  const c = await getCtx();
  const { q = "", kind = "", status = "", ok, err, open } = await searchParams;
  const approver = c.can("approveMed") || c.can("approveMlr");
  const sb = await supabaseServer();
  let query = sb.from("knowledge_items").select(COLS).eq("org_id", c.org.id).order("updated_at", { ascending: false }).limit(200);
  if (kind && KIND[kind]) query = query.eq("kind", kind);
  if (status === "approved" || status === "draft" || status === "retired") query = query.eq("status", status);
  if (q.trim()) query = query.textSearch("fts", q.trim().slice(0, 200), { type: "websearch", config: "english" });
  const [{ data: rows, error }, { data: counts }, { data: projects }] = await Promise.all([
    query,
    sb.from("knowledge_items").select("kind,status").eq("org_id", c.org.id).limit(5000),
    sb.from("projects").select("id,name").eq("org_id", c.org.id).order("updated_at", { ascending: false }).limit(50),
  ]);
  const items = (rows ?? []) as Item[];
  const ids = items.map((i) => i.id);
  const { data: evs } = ids.length ? await sb.from("knowledge_events").select("item_id,kind,actor_name,at,detail").in("item_id", ids).order("at", { ascending: false }).limit(600) : { data: [] };
  const n = (k?: string, s?: string) => (counts ?? []).filter((x) => (!k || x.kind === k) && (!s || x.status === s)).length;
  const today = new Date().toISOString().slice(0, 10);
  const href = (p: Record<string, string>) => "/knowledge?" + new URLSearchParams(Object.fromEntries(Object.entries({ q, kind, status, ...p }).filter(([, v]) => v))).toString();
  const chip = (i: Item) => i.status === "retired" ? <span className="chip">Retired</span> : i.status === "draft" ? <span className="chip w">Draft, not for use yet</span>
    : i.expires_on && i.expires_on < today ? <span className="chip c">Expired {i.expires_on}</span> : <span className="chip g">Approved{i.approval_code ? ` · ${i.approval_code}` : ""}</span>;
  return (
    <>
      <div className="head"><div><a href="/home" className="back">← Home</a><h2>Knowledge library</h2>
        <span className="note">Your company&apos;s memory for decks: approved claims, approved slides, references, documents, brand rules and notes. The agents search it first, reuse approved wording as it is, and follow every brand rule. Only approved, unexpired items reach the agents.</span></div></div>
      {ok && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", marginBottom: 14 }}>{ok}</div>}
      {(err || error) && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)", marginBottom: 14 }}>{err ?? error?.message}</div>}

      <div className="kbtop">
        <form className="kbsearch" action="/knowledge">
          <input type="search" name="q" defaultValue={q} placeholder="Search claims, slides, references, documents…" aria-label="Search the library" />
          {kind && <input type="hidden" name="kind" value={kind} />}{status && <input type="hidden" name="status" value={status} />}
          <button className="pri">Search</button>
        </form>
        <div className="wrapb">
          <a className={"chip" + (!kind ? " t" : "")} href={href({ kind: "" })}>All {n()}</a>
          {Object.entries(KIND).map(([k, [lab]]) => <a key={k} className={"chip" + (kind === k ? " t" : "")} href={href({ kind: k })}>{lab} {n(k)}</a>)}
        </div>
        <div className="wrapb">
          {[["", "Any status"], ["approved", `Approved ${n(kind || undefined, "approved")}`], ["draft", `Drafts ${n(kind || undefined, "draft")}`], ["retired", "Retired"]].map(([s, lab]) =>
            <a key={s} className={"chip" + (status === s ? " t" : "")} href={href({ status: s })}>{lab}</a>)}
        </div>
      </div>
      {kind && <p className="note" style={{ margin: "4px 0 12px" }}>{KIND[kind]?.[1]}</p>}

      {c.can("edit") && (
        <details className="box kbadd" open={!items.length && !q}>
          <summary><b>Add to the library</b></summary>
          <form action={addItem} className="kbform">
            <label className="f">What is it
              <select name="kind" defaultValue={kind && kind !== "slide" ? kind : "claim"}>
                <option value="claim">Approved claim</option><option value="reference">Reference</option><option value="document">Document (PDF)</option>
                <option value="brand_rule">Brand rule</option><option value="note">Note</option>
              </select></label>
            <label className="f">Title<input type="text" name="title" placeholder="For example: DAPA-HF primary endpoint" /></label>
            <label className="f wide">Wording or text<textarea name="body" rows={3} placeholder="The exact claim wording, the rule, or the note. For a document, leave this empty and upload the PDF." /></label>
            <label className="f">Reference: DOI or PubMed ID<input type="text" name="ref" placeholder="10.1056/NEJMoa1911303 or 31535829" /></label>
            <label className="f">Supporting passage<input type="text" name="passage" placeholder="The exact sentence from the source, for claims" /></label>
            <FileUpload orgId={c.org.id} folder="documents" accept="application/pdf" exts={["pdf"]} label="PDF (documents), up to 50 MB" autoSubmit={false} />
            <label className="f">Words to avoid (brand rules)<input type="text" name="avoid" placeholder="breakthrough, cure, game changer" /></label>
            <label className="f">Product<input type="text" name="product" placeholder="Brand or molecule" /></label>
            <label className="f">Therapy area<input type="text" name="area" placeholder="Heart failure" /></label>
            <label className="f">Tags<input type="text" name="tags" placeholder="Comma separated" /></label>
            <label className="f">Use until<input type="date" name="expires" /></label>
            <div className="wide"><Submit className="pri" busy="Adding…">Add as a draft</Submit>
              <span className="note" style={{ marginLeft: 10 }}>We look the reference up in PubMed so its details are right. A medical or MLR reviewer approves it before the agents use it.</span></div>
          </form>
        </details>
      )}

      {!items.length && <p className="note">{q ? `Nothing in the library matches "${q}".` : "Nothing here yet. Add approved claims and brand rules first: they help every deck. In a deck, you can also save any slide here, and add an approved version's slides and claims in one go."}</p>}
      <div className="kblist">
        {items.map((i) => {
          const ev = (evs ?? []).filter((e) => e.item_id === i.id);
          return (
            <details key={i.id} className="kbitem" open={open === i.id}>
              <summary>
                <span className="chip t">{ONE[i.kind]}</span><b>{i.title}</b>{chip(i)}
                {(i.product || i.area) && <span className="note">{[i.product, i.area].filter(Boolean).join(" · ")}</span>}
              </summary>
              <div className="kbbody">
                {i.kind === "slide" && i.slide?.slide && <div className="gcell" style={{ maxWidth: 420 }}><SlideView deck={{ title: "", client: "", slides: [i.slide.slide] } as never} index={0} /></div>}
                {i.kind !== "slide" && i.body && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{i.kind === "document" ? i.body.slice(0, 1200) + (i.body.length > 1200 ? "…" : "") : i.body}</p>}
                {i.kind === "document" && <p className="note">{i.body.length.toLocaleString()} characters of text read from the PDF.</p>}
                {i.passage && <p className="note">Supporting passage: “{i.passage}”</p>}
                {i.source && <p className="note">Reference: {[i.source.title, i.source.journal, i.source.year, i.source.doi ? `doi:${i.source.doi}` : i.source.pmid ? `PMID ${i.source.pmid}` : ""].filter(Boolean).join(". ")}</p>}
                {i.slide && <p className="note">Cites {i.slide.records.length} source{i.slide.records.length === 1 ? "" : "s"}{i.origin?.version ? `, from version ${String(i.origin.version)} of a deck` : ""}.</p>}
                {i.avoid.length > 0 && <p className="note">Never use: {i.avoid.join(", ")}</p>}
                {i.tags.length > 0 && <p className="note">Tags: {i.tags.join(", ")}</p>}
                <p className="note">{i.approved_at ? `Approved ${new Date(i.approved_at).toLocaleDateString("en-GB")}` : "Not approved"}{i.expires_on ? ` · use until ${i.expires_on}` : ""}{!live(i) && i.status === "approved" ? " · past its date, so the agents don't use it" : ""}</p>

                <div className="wrapb">
                  {approver && i.status !== "approved" && (
                    <form action={setStatus.bind(null, i.id, "approved")} className="wrapb">
                      <input type="text" name="code" placeholder="Approval code, such as MLR-2026-014" aria-label="Approval code" style={{ minWidth: 220 }} />
                      <input type="date" name="expires" defaultValue={i.expires_on ?? ""} aria-label="Use until" />
                      <Submit className="sm pri" busy="Approving…">Approve</Submit>
                    </form>)}
                  {approver && i.status === "approved" && <form action={setStatus.bind(null, i.id, "retired")}><Submit className="sm" busy="Retiring…">Retire</Submit></form>}
                  {approver && i.status === "retired" && <form action={setStatus.bind(null, i.id, "draft")}><Submit className="sm" busy="Restoring…">Bring back as a draft</Submit></form>}
                  {i.status !== "retired" && c.can("edit") && (projects ?? []).length > 0 && (
                    <form action={useFromForm.bind(null, i.id)} className="wrapb">
                      <select name="project" aria-label="Project" defaultValue=""><option value="" disabled>Use in a project…</option>{(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <Submit className="sm" busy="Adding…">Add</Submit>
                    </form>)}
                  {i.status === "draft" && <form action={removeItem.bind(null, i.id)}><Submit className="sm danger" busy="Deleting…" confirm="Delete this draft from the library?">Delete draft</Submit></form>}
                </div>

                {c.can("edit") && i.kind !== "slide" && (
                  <details style={{ marginTop: 8 }}><summary className="note">Edit{i.status === "approved" ? " (changing the wording sends it back for approval)" : ""}</summary>
                    <form action={editItem.bind(null, i.id)} className="kbform" style={{ marginTop: 8 }}>
                      <label className="f">Title<input type="text" name="title" defaultValue={i.title} /></label>
                      <label className="f">Supporting passage<input type="text" name="passage" defaultValue={i.passage} /></label>
                      <label className="f wide">Wording or text<textarea name="body" rows={3} defaultValue={i.kind === "document" ? i.body.slice(0, 60000) : i.body} /></label>
                      {i.kind === "brand_rule" && <label className="f">Words to avoid<input type="text" name="avoid" defaultValue={i.avoid.join(", ")} /></label>}
                      <label className="f">Product<input type="text" name="product" defaultValue={i.product} /></label>
                      <label className="f">Therapy area<input type="text" name="area" defaultValue={i.area} /></label>
                      <label className="f">Tags<input type="text" name="tags" defaultValue={i.tags.join(", ")} /></label>
                      <div className="wide"><Submit className="sm pri" busy="Saving…">Save</Submit></div>
                    </form>
                  </details>)}

                {ev.length > 0 && <details style={{ marginTop: 6 }}><summary className="note">History ({ev.length})</summary>
                  {ev.map((e, k) => <div key={k} className="evrow"><span><b>{{ created: "Added", edited: "Edited", approved: "Approved", retired: "Retired", restored: "Brought back", used: "Used in a project" }[e.kind as string] ?? e.kind}</b>
                    <span className="note"> · {e.actor_name || "someone"} · {new Date(e.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{(e.detail as { code?: string })?.code ? ` · ${(e.detail as { code?: string }).code}` : ""}</span></span></div>)}
                </details>}
              </div>
            </details>);
        })}
      </div>
    </>
  );
}
