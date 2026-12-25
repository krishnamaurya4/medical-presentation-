"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** On phones and small tablets the side menu slides in from a button in a top bar. */
export function MobileNav({ org }: { org: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    const rail = document.querySelector(".rail");
    rail?.classList.toggle("on", open);
    document.body.classList.toggle("navopen", open);
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open]);
  useEffect(() => {
    const rail = document.querySelector(".rail");
    const click = (e: Event) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); };
    rail?.addEventListener("click", click);
    return () => rail?.removeEventListener("click", click);
  }, []);
  return (
    <>
      <div className="mtop">
        <button type="button" id="menuBtn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <b>{org}</b>
      </div>
      {open && <div className="mscrim" onClick={() => setOpen(false)} aria-hidden="true" />}
    </>
  );
}
