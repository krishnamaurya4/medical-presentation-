"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [["chat", "Chat"], ["template", "0. Template"], ["brief", "1. Brief"], ["research", "2. Research"], ["evidence", "3. Evidence"], ["slides", "4. Slides"]];

/** The project's steps, with the open one marked. */
export function Tabs({ id }: { id: string }) {
  const path = usePathname();
  return (
    <nav className="ptabs" aria-label="Project steps">
      {TABS.map(([k, l]) => {
        const on = path.startsWith(`/p/${id}/${k}`);
        return <Link key={k} href={`/p/${id}/${k}`} aria-current={on ? "page" : undefined} className={on ? "on" : ""} prefetch>{l}</Link>;
      })}
    </nav>
  );
}
