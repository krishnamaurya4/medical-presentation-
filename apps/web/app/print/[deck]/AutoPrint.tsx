"use client";
import { useEffect } from "react";

export function AutoPrint() {
  useEffect(() => {
    const go = () => setTimeout(() => window.print(), 300);
    if (document.fonts?.ready) document.fonts.ready.then(go); else go();
  }, []);
  return <button className="sm pri" onClick={() => window.print()}>Print or save as PDF</button>;
}
