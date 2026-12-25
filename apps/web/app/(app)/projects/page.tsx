import Link from "next/link";
import { ProjectMenu } from "@/components/ProjectMenu";
import { SlideView } from "@/components/SlideView";
import { Submit } from "@/components/Submit";
import { covers } from "@/lib/covers";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { createDemo, createFolder, createProject, deleteFolder, renameFolder } from "./actions";

type SP = Promise<{ q?: string; industry?: string; year?: string; month?: string; folder?: string; view?: string; archived?: string }>;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STAGE: Record<string, string> = { Draft: "", Research: "t", Writing: "t", "Medical review": "w", "MLR review": "w", Approved: "g", Archived: "" };

export default async function Projects({ searchParams }: { searchParams: SP }) {
  const f = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: folders }, { data: all }] = await Promise.all([
    sb.from("folders").select("id,name,parent_id").order("name"),
    sb.from("projects").select("id,name,industry,study,team,status,folder_id,created_at,updated_at").order("updated_at", { ascending: false }),
  ]);
  const archived = (all ?? []).filter((p) => p.status === "Archived").length;
  const P = (all ?? []).filter((p) => {
    const d = new Date(p.created_at);
    return (f.archived ? p.status === "Archived" : p.status !== "Archived")
      && (!f.q || `${p.name} ${p.study} ${p.team}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.industry || p.industry === f.industry)
      && (!f.year || String(d.getFullYear()) === f.year) && (!f.month || String(d.getMonth() + 1) === f.month) && (!f.folder || p.folder_id === f.folder);
  });
  const cv = await covers(P.map((p) => p.id));
  const years = [...new Set((all ?? []).map((p) => new Date(p.created_at).getFullYear()))].sort().reverse();
  const tree = (folders ?? []).filter((x) => !x.parent_id).flatMap((x) => [x, ...(folders ?? []).filter((y) => y.parent_id === x.id)]);
  const list = f.view === "list";
  const qs = (o: Record<string, string>) => "/projects?" + new URLSearchParams(Object.fromEntries(Object.entries({ ...f, ...o }).filter(([, v]) => v) as [string, string][])).toString();
  const curFolder = (folders ?? []).find((x) => x.id === f.folder);
  return (
    <>
      <div className="head"><div><a href="/home" className="back">← Home</a><h2>Projects</h2><span className="note">Each study or deck is its own project. Open one to chat, research and edit its slides.</span></div>
        <div className="ex">
          {c.can("create") && !(all ?? []).some((p) => p.name.startsWith("Demo:")) && <form action={createDemo}><Submit className="sm" busy="Making the demo…">Try the demo project</Submit></form>}
          {c.can("create") && <a className="btn pri" href="#new">New project</a>}
        </div></div>
      <div className="pj">
        <aside className="ftree" aria-label="Folders">
          <Link className={!f.folder && !f.archived ? "on" : ""} href="/projects"><span>All projects</span><span>{(all ?? []).length - archived}</span></Link>
          {tree.map((x) => <Link key={x.id} className={(x.parent_id ? "sub " : "") + (f.folder === x.id ? "on" : "")} href={`/projects?folder=${x.id}`}><span>{x.name}</span><span>{(all ?? []).filter((p) => p.folder_id === x.id && p.status !== "Archived").length}</span></Link>)}
          {archived > 0 && <Link className={f.archived ? "on" : ""} href="/projects?archived=1"><span>Archived</span><span>{archived}</span></Link>}
          {c.can("create") && curFolder && (
            <details className="fedit"><summary>Rename or delete “{curFolder.name}”</summary>
              <form action={renameFolder.bind(null, curFolder.id)} className="wrapb" style={{ marginTop: 6 }}><input type="text" name="name" defaultValue={curFolder.name} aria-label="Folder name" /><button className="sm">Rename</button></form>
              <form action={deleteFolder.bind(null, curFolder.id)} style={{ marginTop: 6 }}><Submit className="sm danger" busy="Deleting…" confirm={`Delete the folder "${curFolder.name}"? Its projects stay.`}>Delete folder</Submit><p className="note" style={{ margin: "4px 0 0" }}>Its projects stay, outside any folder.</p></form>
            </details>)}
          {c.can("create") && (
            <details className="fedit"><summary>New folder</summary>
              <form action={createFolder} style={{ display: "grid", gap: 6, marginTop: 6 }}>
                <input type="text" name="name" placeholder="Folder name" aria-label="Folder name" />
                <select name="parent" aria-label="Inside"><option value="">Top level</option>{(folders ?? []).filter((x) => !x.parent_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                <button className="sm">Add folder</button>
              </form>
            </details>)}
        </aside>
        <div>
          <form className="fbar">
            {f.folder && <input type="hidden" name="folder" value={f.folder} />}{f.view && <input type="hidden" name="view" value={f.view} />}{f.archived && <input type="hidden" name="archived" value="1" />}
            <input type="search" name="q" defaultValue={f.q} placeholder="Search by name, study or team" aria-label="Search projects" />
            <select name="industry" defaultValue={f.industry ?? ""} aria-label="Industry"><option value="">All industries</option>{["Pharma", "CRO", "CME", "Hospital"].map((x) => <option key={x}>{x}</option>)}</select>
            <select name="year" defaultValue={f.year ?? ""} aria-label="Year"><option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
            <select name="month" defaultValue={f.month ?? ""} aria-label="Month"><option value="">Any month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
            <button className="sm">Filter</button>
            <span className="seg" role="group" aria-label="View"><a className={list ? "" : "on"} href={qs({ view: "" })}>Cards</a><a className={list ? "on" : ""} href={qs({ view: "list" })}>List</a></span>
          </form>
          {!P.length && <div className="emptyc"><b>{f.q || f.industry || f.year || f.folder ? "No projects match these filters." : f.archived ? "Nothing archived." : "No projects yet."}</b><span className="note">Start one from Home by describing the deck, or create one below.</span></div>}
          {list ? (
            <div className="fl">{P.map((p) => (
              <div key={p.id} className="fi prow">
                <Link href={`/p/${p.id}/chat`} className="stretch"><b>{p.name}</b><div className="m">{p.industry}{p.study ? ` · ${p.study}` : ""}{p.team ? ` · ${p.team}` : ""} · updated {new Date(p.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</div></Link>
                <span className={"chip " + (STAGE[p.status] ?? "")}>{p.status}</span>
                <ProjectMenu p={p} folders={tree} canCreate={c.can("create")} canEdit={c.can("edit")} compact />
              </div>))}</div>
          ) : (
            <div className="pgrid">{P.map((p) => { const d = cv[p.id]; return (
              <div key={p.id} className="pcard">
                <Link href={`/p/${p.id}/chat`} className="pthumb" aria-label={`Open ${p.name}`}>
                  {d ? <div className="gcell"><SlideView deck={d} index={0} /></div> : <div className="pblank"><span>No slides yet</span></div>}
                </Link>
                <div className="pbody">
                  <Link href={`/p/${p.id}/chat`} className="pname">{p.name}</Link>
                  <ProjectMenu p={p} folders={tree} canCreate={c.can("create")} canEdit={c.can("edit")} compact />
                </div>
                <div className="pfoot"><span className={"chip " + (STAGE[p.status] ?? "")}>{p.status}</span>
                  <span className="note">{p.industry}{(d as { count?: number } | undefined)?.count ? ` · ${(d as { count?: number }).count} slides` : ""} · {new Date(p.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span></div>
              </div>); })}</div>
          )}
          {c.can("create") && (
            <form id="new" action={createProject} className="box newp">
              <h3 style={{ gridColumn: "1/-1", margin: 0 }}>New project</h3>
              <label className="f">Name<input type="text" name="name" required minLength={3} placeholder="T2D cardio-renal MSL deck" /></label>
              <label className="f">Industry<select name="industry">{["Pharma", "CRO", "CME", "Hospital"].map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="f">Study or product<input type="text" name="study" /></label>
              <label className="f">Team<input type="text" name="team" /></label>
              <label className="f">Folder<select name="folder" defaultValue={f.folder ?? ""}><option value="">None</option>{tree.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <Submit className="pri" busy="Creating…">Create project</Submit>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
