"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS: [string, string, string][] = [["chat", "", "Chat"], ["template", "0", "Template"], ["brief", "1", "Brief"], ["research", "2", "Research"], ["evidence", "3", "Evidence"], ["slides", "4", "Slides"]];

/** The project's steps, with the open one marked. */
export function Tabs({ id }: { id: string }) {
  const path = usePathname();
  return (
    <nav className="ptabs" aria-label="Project steps">
      {TABS.map(([k, n, l]) => {
        const on = path.startsWith(`/p/${id}/${k}`);
        return <Link key={k} href={`/p/${id}/${k}`} aria-current={on ? "page" : undefined} className={on ? "on" : ""} prefetch>
          {n ? <i>{n}</i> : <i className="ch"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H8l-4 4z" fill="currentColor" /></svg></i>}{l}</Link>;
      })}
    </nav>
  );
}
