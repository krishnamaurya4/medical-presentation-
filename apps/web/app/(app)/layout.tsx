import Link from "next/link";
import { getCtx } from "@/lib/org";
import { signOut } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const c = await getCtx();
  const initials = c.org.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const style = { ["--brand" as string]: c.org.brand_main, ["--accent" as string]: c.org.brand_accent };
  return (
    <div className="app" style={style}>
      <aside className="rail">
        <div className="brand"><div className="mark">{initials}</div><div><b>{c.org.name}</b><span>{c.org.tagline}</span></div></div>
        <h4>Workspace</h4>
        <Link href="/home"><span>Home</span><span /></Link>
        <Link href="/projects"><span>Projects</span><span /></Link>
        <Link href="/knowledge"><span>Knowledge library</span><span /></Link>
        <Link href="/settings/libraries"><span>Libraries and connectors</span><span /></Link>
        <Link href="/settings/claude"><span>Connect to Claude</span><span /></Link>
        {c.can("integ") && <><h4>Admin</h4><Link href="/settings/models"><span>Models and credits</span><span /></Link></>}
        <div className="me">
          <Link href="/reset" style={{ marginBottom: 6 }}><span>Change password</span><span /></Link>
          <form action={signOut}><button style={{ width: "100%" }}><span className="av">{c.email[0]?.toUpperCase()}</span><span><span>{c.email}</span><small>{c.role.name}</small></span></button></form>
        </div>
      </aside>
      <div className="mainw"><main style={{ padding: "28px clamp(16px,3vw,40px)" }}>{children}</main></div>
    </div>
  );
}
