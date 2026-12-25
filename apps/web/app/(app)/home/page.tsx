import Link from "next/link";
import { SlideView } from "@/components/SlideView";
import { Submit } from "@/components/Submit";
import { covers } from "@/lib/covers";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { createDemo } from "../projects/actions";
import { startChat } from "./actions";
import { Ideas } from "./Ideas";

const IDEAS = [
  "An 8-slide MSL deck on SGLT2 inhibitors and kidney outcomes for nephrologists in India",
  "A CME talk on GLP-1 receptor agonists and cardiovascular risk for general physicians",
  "Advisory board pre-read on the evidence for biomarker-guided therapy in HER2-low breast cancer",
];

export default async function Home({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const { err } = await searchParams;
  const c = await getCtx();
  const sb = await supabaseServer();
  const { data: recent } = await sb.from("projects").select("id,name,industry,status,updated_at").order("updated_at", { ascending: false }).limit(6);
  const hasDemo = (recent ?? []).some((p) => p.name.startsWith("Demo:"));
  const cv = await covers((recent ?? []).map((p) => p.id));
  return (
    <div className="home">
      <div className="hero">
        <h2>What deck do you need?</h2>
        <p className="note">Describe it in your own words. Claude&apos;s agents plan the research, search the libraries, check the evidence and show you an outline in the chat. Change anything you like, then ask for the deck.</p>
        {err && <p className="err" role="alert">{err}</p>}
        {c.can("create") ? (
          <form action={startChat} className="ask">
            <textarea name="text" required minLength={10} rows={4} aria-label="Describe the deck" placeholder="For example: a 9-slide scientific exchange deck on dapagliflozin in heart failure for cardiologists in India, with safety and references" />
            <div className="askrow">
              <input type="text" name="audience" placeholder="Audience (optional)" aria-label="Audience" />
              <input type="text" name="country" placeholder="Country (optional)" aria-label="Country" />
              <input type="number" name="slides" min={4} max={20} placeholder="Slides" aria-label="Number of slides" />
              <select name="industry" aria-label="Industry"><option>Pharma</option><option>CME</option><option>Hospital</option><option>CRO</option></select>
              <Submit className="pri" busy="Starting…">Start</Submit>
            </div>
          </form>
        ) : <p className="note">Your role can view projects but not start new ones.</p>}
        <Ideas ideas={IDEAS} />
      </div>
      <div className="homegrid">
        <div className="box">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><h3 style={{ margin: 0 }}>Recent projects</h3><Link href="/projects">All projects</Link></div>
          {(recent ?? []).length ? <div className="recent">{(recent ?? []).map((p) => (
            <Link key={p.id} href={`/p/${p.id}/chat`} className="pcard" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="pthumb">{cv[p.id] ? <div className="gcell"><SlideView deck={cv[p.id]} index={0} /></div> : <div className="pblank"><span>No slides yet</span></div>}</div>
              <div className="pbody"><span className="pname">{p.name}</span></div>
              <div className="pfoot"><span className="chip t">{p.status}</span><span className="note">{new Date(p.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span></div>
            </Link>))}</div> : <p className="note">No projects yet. Start one above.</p>}
          {!hasDemo && c.can("create") && <form action={createDemo} style={{ marginTop: 10 }}><Submit className="sm" busy="Making the demo…">Try the demo project</Submit></form>}
        </div>
        <div className="box">
          <h3 style={{ marginTop: 0 }}>How it works</h3>
          <ol className="steps">
            <li><b>Tell Claude</b> the topic, audience and country.</li>
            <li><b>Agents research:</b> planning, search across the libraries, screening and evidence with exact passages.</li>
            <li><b>Review in the chat:</b> the findings and an outline. Ask for changes as often as you like.</li>
            <li><b>Get the deck:</b> charts, infographics and diagrams, every number cited, ready for medical and MLR review.</li>
          </ol>
          <p className="note" style={{ marginBottom: 0 }}><Link href="/settings/libraries">See every library</Link> · <Link href="/settings/claude">Connect to Claude</Link></p>
        </div>
      </div>
    </div>
  );
}
