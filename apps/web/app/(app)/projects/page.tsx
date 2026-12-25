import Link from "next/link";
import { Submit } from "@/components/Submit";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { createDemo, createFolder, createProject } from "./actions";

type SP = Promise<{ q?: string; industry?: string; year?: string; month?: string; folder?: string }>;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function Projects({ searchParams }: { searchParams: SP }) {
  const f = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: folders }, { data: all }] = await Promise.all([
    sb.from("folders").select("id,name,parent_id").order("name"),
    sb.from("projects").select("id,name,industry,study,team,status,folder_id,created_at,updated_at").order("updated_at", { ascending: false }),
  ]);
  const P = (all ?? []).filter((p) => {
    const d = new Date(p.created_at);
    return (!f.q || `${p.name} ${p.study}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.industry || p.industry === f.industry)
      && (!f.year || String(d.getFullYear()) === f.year) && (!f.month || String(d.getMonth() + 1) === f.month) && (!f.folder || p.folder_id === f.folder);
  });
  const years = [...new Set((all ?? []).map((p) => new Date(p.created_at).getFullYear()))].sort().reverse();
  const tree = (folders ?? []).filter((x) => !x.parent_id).flatMap((x) => [x, ...(folders ?? []).filter((y) => y.parent_id === x.id)]);
  return (
    <>
      <div className="head"><div><a href="/home" className="back">← Home</a><h2>Projects</h2><span className="note">Each study or deck is its own project</span></div>
        {c.can("create") && !(all ?? []).some((p) => p.name.startsWith("Demo:")) && <form action={createDemo}><Submit className="sm" busy="Making the demo…">Try the demo project</Submit></form>}</div>
      <div className="pj">
        <div className="ftree">
          <Link className={!f.folder ? "on" : ""} href="/projects"><span>All projects</span><span>{all?.length ?? 0}</span></Link>
          {tree.map((x) => <Link key={x.id} className={(x.parent_id ? "sub " : "") + (f.folder === x.id ? "on" : "")} href={`/projects?folder=${x.id}`}><span>{x.name}</span><span>{(all ?? []).filter((p) => p.folder_id === x.id).length}</span></Link>)}
          {c.can("create") && (
            <form action={createFolder} style={{ display: "grid", gap: 6, marginTop: 10 }}>
              <input type="text" name="name" placeholder="New folder" aria-label="Folder name" />
              <select name="parent" aria-label="Inside"><option value="">Top level</option>{(folders ?? []).filter((x) => !x.parent_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <button className="sm">Add folder</button>
            </form>
          )}
        </div>
        <div>
          <form className="fbar" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
            {f.folder && <input type="hidden" name="folder" value={f.folder} />}
            <input type="search" name="q" defaultValue={f.q} placeholder="Search projects" aria-label="Search projects" />
            <select name="industry" defaultValue={f.industry ?? ""} aria-label="Industry"><option value="">All industries</option>{["Pharma", "CRO", "CME", "Hospital"].map((x) => <option key={x}>{x}</option>)}</select>
            <select name="year" defaultValue={f.year ?? ""} aria-label="Year"><option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
            <select name="month" defaultValue={f.month ?? ""} aria-label="Month"><option value="">Any month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
            <button className="sm">Filter</button>
          </form>
          <div className="fl">
            {P.length ? P.map((p) => (
              <Link key={p.id} className="fi" href={`/p/${p.id}/chat`} style={{ textDecoration: "none", color: "inherit", display: "grid" }}>
                <div><b>{p.name}</b><div className="m">{p.industry}{p.study ? ` · ${p.study}` : ""}{p.team ? ` · ${p.team}` : ""} · {new Date(p.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</div></div>
                <span className="chip t">{p.status}</span>
              </Link>
            )) : <div className="empty" style={{ padding: 24 }}>No projects match. Create one below.</div>}
          </div>
          {c.can("create") && (
            <form action={createProject} className="box" style={{ marginTop: 18, display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", alignItems: "end" }}>
              <label className="f">New project<input type="text" name="name" required minLength={3} placeholder="T2D cardio-renal MSL deck" /></label>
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
