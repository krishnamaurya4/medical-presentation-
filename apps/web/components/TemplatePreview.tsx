"use client";
import { useEffect, useMemo, useState } from "react";
import { SlideView } from "@/components/SlideView";
import type { Deck, Theme } from "@/lib/deck";
import { sampleDeck } from "@/lib/templates";

/** A full preview of a template before choosing it: every slide of its plan, large, with its rules. */
export function TemplatePreview({ plan, theme, client, name, about, rules, own, children }: {
  plan: string[]; theme: Theme; client: string; name: string; about: string; rules?: string[]; own?: { fonts: string; size: string; layouts: string; logo: string | null; titles: string[]; warnings: string[] }; children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const deck: Deck = useMemo(() => sampleDeck(name, plan, theme, client), [name, plan, theme, client]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); if (e.key === "ArrowRight") setI((x) => Math.min(deck.slides.length - 1, x + 1)); if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1)); };
    document.addEventListener("keydown", k); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [open, deck.slides.length]);
  return (
    <>
      <button type="button" className="sm" onClick={() => { setI(0); setOpen(true); }}>Preview</button>
      {open && (
        <div className="cmpwrap" role="dialog" aria-modal="true" aria-label={`Preview of ${name}`} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="cmp tprev">
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              <div style={{ flex: 1 }}><h3 style={{ margin: 0 }}>{name}</h3><p className="note" style={{ margin: "4px 0 0" }}>{about}</p></div>
              <button className="sm" onClick={() => setOpen(false)}>Close</button>
            </div>
            <div className="tpmain">
              <button type="button" className="tpnav" aria-label="Previous slide" disabled={i === 0} onClick={() => setI(i - 1)}>‹</button>
              <div className="gcell tpbig"><SlideView deck={deck} index={i} /></div>
              <button type="button" className="tpnav" aria-label="Next slide" disabled={i === deck.slides.length - 1} onClick={() => setI(i + 1)}>›</button>
            </div>
            <p className="note" style={{ textAlign: "center", margin: "6px 0" }}>Slide {i + 1} of {deck.slides.length}: {deck.slides[i]?.title}. Content is placeholder; the agents fill it from your evidence.</p>
            <div className="tpstrip">{deck.slides.map((_, k) => <button key={k} type="button" className={"gcell" + (k === i ? " on" : "")} aria-label={`Slide ${k + 1}`} onClick={() => setI(k)}><SlideView deck={deck} index={k} /></button>)}</div>
            {own && <div className="tpown">
              <div><b>Read from your file</b></div>
              <div className="note">{own.size} · fonts {own.fonts} · layouts used: {own.layouts}</div>
              {own.logo && <div><img src={own.logo} alt="Logo found in the template" style={{ maxHeight: 36, marginTop: 6 }} /></div>}
              {own.titles.length > 0 && <div className="note">Example titles from your slides: {own.titles.slice(0, 5).join(" · ")}</div>}
              {own.warnings.map((w, k) => <div key={k} className="note">⚠ {w}</div>)}
              <div className="note">The preview shows your colours and fonts. Exports are built on your own layouts, so your master, logo and footer appear there.</div>
            </div>}
            {rules && rules.length > 0 && <div className="note" style={{ marginTop: 8 }}><b>Rules the agents follow:</b> {rules.join(" · ")}</div>}
            {children && <div className="wrapb" style={{ marginTop: 12, justifyContent: "flex-end" }}>{children}</div>}
          </div>
        </div>)}
    </>
  );
}
