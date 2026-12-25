"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SettingsTabs({ admin }: { admin: boolean }) {
  const path = usePathname();
  const tabs: [string, string][] = [["/settings/libraries", "Libraries and connectors"], ...(admin ? [["/settings/models", "AI key, models and credits"] as [string, string]] : []), ["/settings/claude", "Claude access"]];
  return (
    <nav className="ptabs" aria-label="Integrations">
      {tabs.map(([h, l]) => <Link key={h} href={h} className={path.startsWith(h) ? "on" : ""} aria-current={path.startsWith(h) ? "page" : undefined}>{l}</Link>)}
    </nav>
  );
}
