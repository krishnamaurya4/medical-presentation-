import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

const TABS = [["brief", "Brief"], ["research", "Research"], ["evidence", "Evidence"], ["slides", "Slides"]];

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("id,name,industry,study,status").eq("id", id).maybeSingle();
  if (!p) notFound();
  return (
    <>
      <div className="head" style={{ marginBottom: 10 }}>
        <div><span className="note"><Link href="/projects">Projects</Link> › {p.industry}{p.study ? ` › ${p.study}` : ""}</span><h2>{p.name}</h2></div>
        <span className="chip t">{p.status}</span>
      </div>
      <nav className="seg" style={{ marginBottom: 20 }}>
        {TABS.map(([k, l]) => <Link key={k} href={`/p/${id}/${k}`} style={{ padding: "8px 14px", borderRadius: 10, textDecoration: "none", color: "inherit" }}>{l}</Link>)}
      </nav>
      {children}
    </>
  );
}
