import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectMenu, ProjectTitle } from "@/components/ProjectMenu";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { Tabs } from "./Tabs";

const STAGE: Record<string, string> = { Draft: "", Research: "t", Writing: "t", "Medical review": "w", "MLR review": "w", Approved: "g", Archived: "" };

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, sb] = await Promise.all([getCtx(), supabaseServer()]);
  const [{ data: p }, { data: folders }] = await Promise.all([
    sb.from("projects").select("id,name,industry,study,team,status,folder_id,brief,updated_at,folders(name)").eq("id", id).maybeSingle(),
    sb.from("folders").select("id,name").order("name"),
  ]);
  if (!p) notFound();
  const tpl = (p.brief as { template?: { name: string } } | null)?.template?.name;
  const folder = (p.folders as unknown as { name: string } | null)?.name;
  return (
    <>
      <div className="phead">
        <div style={{ minWidth: 0, flex: 1 }}>
          <nav className="crumbs" aria-label="Breadcrumb"><Link href="/home">Home</Link><span>›</span><Link href="/projects">Projects</Link>{folder && <><span>›</span><Link href={`/projects?folder=${p.folder_id}`}>{folder}</Link></>}</nav>
          <ProjectTitle id={p.id} name={p.name} canEdit={c.can("edit")} />
          <div className="pmeta">
            <span className={"chip " + (STAGE[p.status] ?? "")}>{p.status}</span>
            <span>{p.industry}</span>{p.study && <span>{p.study}</span>}{p.team && <span>{p.team}</span>}
            {tpl && <Link href={`/p/${id}/template`}>Template: {tpl}</Link>}
            <span>Updated {new Date(p.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
          </div>
        </div>
        <ProjectMenu p={{ ...p, study: p.study ?? "", team: p.team ?? "" }} folders={folders ?? []} canCreate={c.can("create")} canEdit={c.can("edit")} after="projects" />
      </div>
      <Tabs id={id} />
      {children}
    </>
  );
}
