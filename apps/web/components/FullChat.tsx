"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import * as A from "@/app/(app)/p/[id]/slides/actions";
import * as C from "@/app/(app)/p/[id]/slides/chat";
import { ChatAttach, Chips, type Chip } from "@/components/ChatAttach";
import { ChatText } from "@/components/ChatText";
import { ModelSelect } from "@/components/ModelSelect";
import { SlideView } from "@/components/SlideView";
import type { Deck } from "@/lib/deck";
import type { ModelChoices } from "@/lib/models";

const AGENTS: [RegExp, string][] = [[/plan/i, "Planning"], [/search/i, "Research"], [/screen/i, "Screening"], [/extract|finding/i, "Evidence"],
  [/brief/i, "Brief"], [/^writing|wrote|slide/i, "Writing"], [/^design|diagram|palette/i, "Design"], [/^review|check/i, "Review"]];
const agentOf = (t: string) => (t.match(/^(\w+) agent:/)?.[1]) ?? AGENTS.find(([r]) => r.test(t))?.[1] ?? "Agent";
const strip = (t: string) => t.replace(/^\w+ agent:\s*/, "");

/** The chat-first view: talk to Claude, watch the agents work, review the outline, then make the deck. */
export function FullChat(props: { orgId: string; projectId: string; deckId: string; deck: Deck; updatedAt: string; lines: C.Line[]; go: boolean; models: ModelChoices | null; confidential: boolean }) {
  const [lines, setLines] = useState<C.Line[]>(props.lines);
  const [deck, setDeck] = useState<Deck>(props.deck);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [model, setModel] = useState("");
  const [changed, setChanged] = useState(false);
  const [chips, setChips] = useState<Chip[]>([]);
  const [note, setNote] = useState("");
  const deckRef = useRef(deck); deckRef.current = deck;
  const base = useRef(props.updatedAt);
  const stop = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end", behavior: "smooth" }); }, [lines, busy]);

  async function loop(first: Promise<C.ChatOut>) {
    setBusy(true); setErr(""); stop.current = false;
    let r = await first;
    for (let n = 0; n < 24; n++) {
      if (!r.ok) { setErr(r.error); break; }
      setLines(r.display);
      if (r.deck) {
        const next = r.deck; setDeck(next); deckRef.current = next; setChanged(true);
        const s = await A.saveDeck(props.deckId, next, base.current);
        if (s.ok) base.current = s.data.updated_at; else setErr(s.error === "conflict" ? "Someone else changed this deck. Reload to see their version." : s.error);
      }
      if (r.done || stop.current) break;
      r = await C.chatStep(props.deckId, deckRef.current, model);
    }
    setBusy(false);
  }
  useEffect(() => { if (props.go && !started.current) { started.current = true; loop(C.chatStep(props.deckId, deckRef.current, model)); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (raw: string) => {
    if ((!raw.trim() && !chips.length) || busy) return;
    const att = chips.length ? "\n\nAttached:\n" + chips.map((c) => `- ${c.label} (${c.kind === "file" ? "file" : c.note}), cite as [[${c.key}]]`).join("\n") : "";
    const msg = (raw.trim() || "I've attached these. Use them as evidence.") + att;
    setText(""); setChips([]); setNote("");
    setLines((l) => [...l, { role: "user", text: msg, at: new Date().toISOString() }]); loop(C.chatSend(props.deckId, msg, deckRef.current, model));
  };
  const last = lines[lines.length - 1];
  const realDeck = deck.slides.length > 4 || changed;
  return (
    <div className="fchat">
      <div className="fmain">
        <div className="flog" aria-live="polite">
          {!lines.length && <div className="empty">Tell Claude what deck you need: the topic, audience, country and how many slides. It will ask for anything missing.</div>}
          {lines.map((l, i) => l.role === "step" || l.role === "error"
            ? <div key={i} className={"astep" + (l.role === "error" ? " bad" : "")}><span className="ag">{l.role === "error" ? "Problem" : agentOf(l.text)}</span>{strip(l.text)}</div>
            : <div key={i} className={"bub " + (l.role === "user" ? "mine" : "ai")}>
                {l.role === "user" ? <div style={{ whiteSpace: "pre-wrap" }}>{l.text}</div> : <ChatText text={l.text} />}
                {l.role === "question" && l === last && !busy && !!l.options?.length && <div className="wrapb" style={{ marginTop: 10 }}>{l.options.map((o) => <button key={o} className="sm" onClick={() => send(o)}>{o}</button>)}</div>}
              </div>)}
          {busy && <div className="astep work"><span className="ag">Working</span>The agents are on it. Each step shows here as it finishes. <button className="sm" onClick={() => { stop.current = true; }}>Stop after this step</button></div>}
          {err && <div className="astep bad" role="alert"><span className="ag">Problem</span>{err}</div>}
          <div ref={end} />
        </div>
        <form className="fask" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <Chips chips={chips} projectId={props.projectId} onRemove={(k) => setChips((x) => x.filter((c) => c.key !== k))} onTemplate={setNote} />
          {note && <p className="note" role="status" style={{ margin: "0 0 6px" }}>{note}</p>}
          <textarea value={text} disabled={busy} rows={2} aria-label="Message to Claude" placeholder={realDeck ? "Ask for any change: another audience, more sources, a chart on slide 3…" : "Reply, or say what to change"}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} />
          <div className="faskrow">
            <ChatAttach orgId={props.orgId} projectId={props.projectId} disabled={busy} onAdd={(c) => setChips((x) => [...x, ...c.filter((n) => !x.some((o) => o.key === n.key))])} />
            <div style={{ minWidth: 240 }}><ModelSelect choices={props.models} task="agent" confidential={props.confidential} value={model} onChange={setModel} disabled={busy} /></div>
            <span style={{ flex: 1 }} />
            {!busy && <button type="button" className="sm" onClick={() => send("Make the deck now from the outline, with charts, infographics and a diagram.")}>Make the deck</button>}
            <button className="pri" disabled={busy || (!text.trim() && !chips.length)}>Send</button>
          </div>
        </form>
      </div>
      <aside className="fside">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <b>Deck preview</b>
          <Link href={`/p/${props.projectId}/slides`}><button className="sm pri">Open the editor</button></Link>
        </div>
        <p className="note" style={{ margin: "4px 0 10px" }}>{realDeck ? `${deck.slides.length} slides, draft until MLR approval.` : "The slides appear here once Claude writes them."}</p>
        <div className="fthumbs">{deck.slides.map((s, k) => <Link key={s.id ?? k} href={`/p/${props.projectId}/slides?s=${k}`} className="gcell" aria-label={`Slide ${k + 1}`}><SlideView deck={deck} index={k} /></Link>)}</div>
      </aside>
    </div>
  );
}
