"use client";
import { useEffect, useMemo, useState } from "react";
import * as A from "@/app/(app)/p/[id]/slides/actions";
import { SlideView } from "@/components/SlideView";
import type { Deck } from "@/lib/deck";
import { diffDecks, shortSummary, type Piece } from "@/lib/diff";

/** Side by side: any two versions, or a version against the slides now. Every change is marked. */
export function Compare({ deckId, current, versions, initial, onClose, onGo }: {
  deckId: string; current: Deck; versions: { version: number; note: string; status?: string }[]; initial: [number | "now", number | "now"];
  onClose: () => void; onGo?: (i: number) => void;
}) {
  const [a, setA] = useState<number | "now">(initial[0]);
  const [b, setB] = useState<number | "now">(initial[1]);
  const [cache, setCache] = useState<Record<number, Deck>>({});
  const [err, setErr] = useState("");
  useEffect(() => {
    for (const v of [a, b]) if (v !== "now" && !cache[v]) A.loadVersion(deckId, v).then((r) => r.ok ? setCache((c) => ({ ...c, [v]: r.data })) : setErr(r.error));
  }, [a, b, deckId, cache]);
  const da = a === "now" ? current : cache[a], db = b === "now" ? current : cache[b];
  const diff = useMemo(() => (da && db ? diffDecks(da, db) : null), [da, db]);
  const name = (v: number | "now") => (v === "now" ? "Slides now (not yet a version)" : `Version ${v}`);
  const pick = (v: number | "now", set: (x: number | "now") => void, lab: string) => (
    <label className="f" style={{ minWidth: 200 }}>{lab}
      <select value={String(v)} onChange={(e) => set(e.target.value === "now" ? "now" : Number(e.target.value))}>
        <option value="now">Slides now</option>
        {versions.map((x) => <option key={x.version} value={x.version}>Version {x.version}{x.note ? `: ${x.note.slice(0, 40)}` : ""}</option>)}
      </select></label>);
  const W = ({ p }: { p: Piece[] }) => <span>{p.map((x, i) => x.kind === "same" ? <span key={i}>{x.t}</span> : x.kind === "add" ? <ins key={i}>{x.t}</ins> : <del key={i}>{x.t}</del>)}</span>;
  return (
    <div className="cmpwrap" role="dialog" aria-modal="true" aria-label="Compare versions">
      <div className="cmp">
        <div style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, flex: 1 }}>Compare versions</h3>
          {pick(a, setA, "Older")}{pick(b, setB, "Newer")}
          <button className="sm" onClick={onClose}>Close</button>
        </div>
        {err && <p className="err">{err}</p>}
        {!diff ? <p className="note">Loading…</p> : (
          <>
            <div className="box" style={{ marginTop: 12 }}>
              <b>{name(a)} → {name(b)}: {shortSummary(diff)}</b>
              {diff.lines.length ? <ul style={{ margin: "8px 0 0" }}>{diff.lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : <p className="note" style={{ margin: "6px 0 0" }}>The two are the same.</p>}
              <p className="note" style={{ margin: "8px 0 0" }}>New or changed numbers need checking against their source before approval. Removed text is struck through, added text is highlighted.</p>
            </div>
            {diff.slides.map((s) => {
              const oi = s.from, ni = s.to;
              return (
                <div key={s.id + s.kind} className={"cmpslide " + s.kind}>
                  <div className="cmphead"><span className={"chip " + (s.kind === "added" ? "g" : s.kind === "removed" ? "c" : "w")}>{{ added: "Added", removed: "Removed", changed: "Changed", moved: "Moved" }[s.kind]}</span>
                    <b>{s.title}</b> <span className="note">{oi != null ? `was slide ${oi + 1}` : ""}{oi != null && ni != null ? " · " : ""}{ni != null ? `now slide ${ni + 1}` : ""}</span>
                    {ni != null && b === "now" && onGo && <button className="sm" onClick={() => { onGo(ni); onClose(); }}>Go to slide</button>}</div>
                  <div className="cmpgrid">
                    <div>{da && oi != null ? <div className="gcell"><SlideView deck={da} index={oi} /></div> : <div className="cmpempty">Not in {name(a)}</div>}</div>
                    <div>{db && ni != null ? <div className="gcell"><SlideView deck={db} index={ni} /></div> : <div className="cmpempty">Not in {name(b)}</div>}</div>
                  </div>
                  {s.fields.length > 0 && <div className="cmpfields">{s.fields.map((f, i) => <div key={i}><span className="note">{f.field}: </span><W p={f.words} /></div>)}</div>}
                  {(s.numbers.added.length > 0 || s.numbers.removed.length > 0) && <p className="note" style={{ margin: "6px 0 0" }}>Numbers: {s.numbers.removed.length ? <>removed {s.numbers.removed.map((x) => <del key={x}>{x}</del>)} </> : null}{s.numbers.added.length ? <>added {s.numbers.added.map((x) => <ins key={x}>{x}</ins>)}</> : null}</p>}
                  {s.design.length > 0 && <p className="note" style={{ margin: "6px 0 0" }}>Also: {s.design.join("; ")}</p>}
                </div>);
            })}
          </>
        )}
      </div>
    </div>
  );
}
