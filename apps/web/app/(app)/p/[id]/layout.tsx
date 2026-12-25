import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { Tabs } from "./Tabs";


export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const { data: p } = await sb.from("projects").select("id,name,industry,study,status").eq("id", id).maybeSingle();
  if (!p) notFound();
  return (
    <>
      <div className="head" style={{ marginBottom: 10 }}>
        <div><span className="note"><Link href="/home">Home</Link> › <Link href="/projects">Projects</Link> › {p.industry}{p.study ? ` › ${p.study}` : ""}</span><h2>{p.name}</h2></div>
        <span className="chip t">{p.status}</span>
      </div>
      <Tabs id={id} />
      {children}
    </>
  );
}
