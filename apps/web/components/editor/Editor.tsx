"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fromHtml, ICONS, SlideView, themeVars } from "@/components/SlideView";
import {
  blankSlide, citeOrder, DEFAULT_THEME, FONTS, newBlock, newId, PALETTES, setPath, slideTexts,
  type Block, type Deck, type InfoItem, type Slide,
} from "@/lib/deck";
import * as A from "@/app/(app)/p/[id]/slides/actions";
import * as C from "@/app/(app)/p/[id]/slides/chat";
import { Grid } from "./Grid";
import { Compare } from "./Compare";
import { diffDecks } from "@/lib/diff";
import { ModelSelect } from "@/components/ModelSelect";
import type { ModelChoices } from "@/lib/models";

export type Rec = { key: string; title: string; first: string; year: string; journal: string };
export type Cmt = { id: string; slide_id: string; body: string; resolved: boolean; created_at: string; mine: boolean };
export type Ver = { version: number; note: string; created_at: string; status?: string; summary?: { short?: string; lines?: string[] } };
export type Appr = { version: number; step: string; decision: string; note: string; approval_code: string | null; at: string };
type Perms = { edit: boolean; agents: boolean; export: boolean; med: boolean; mlr: boolean };
type Tab = "chat" | "history" | "design" | "insert" | "block" | "cite" | "ai" | "comments" | "review";

const MAX_HISTORY = 100;
const ensureIds = (d: Deck): Deck => ({ ...d, slides: d.slides.map((s) => (s.id ? s : { ...s, id: newId() })) });

export function Editor(props: {
  deckId: string; initial: Deck; updatedAt: string; version: number; records: Rec[]; comments: Cmt[];
  versions: Ver[]; approvals: Appr[]; perms: Perms; start: number; models?: ModelChoices | null; confidential?: boolean; chat?: C.Line[];
}) {
  const { deckId, perms } = props;
  const [deck, setDeck] = useState<Deck>(() => ensureIds({ ...props.initial, cite_style: props.initial.cite_style ?? "AMA" }));
  const [cur, setCur] = useState(Math.min(props.start, props.initial.slides.length - 1));
  const [sel, setSel] = useState<number | null>(null);
  const canChat = perms.edit && perms.agents;
  const [tab, setTab] = useState<Tab>(canChat ? "chat" : "design");
  const [save, setSave] = useState<"saved" | "saving" | "unsaved" | "conflict" | "error">("saved");
  const [msg, setMsg] = useState("");
  const [version, setVersion] = useState(props.version);
  const [versions, setVersions] = useState(props.versions);
  const [approvals, setApprovals] = useState(props.approvals);
  const [comments, setComments] = useState(props.comments);
  const [present, setPresent] = useState(false);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [compare, setCompare] = useState<[number | "now", number | "now"] | null>(null);
  const [baseDeck, setBaseDeck] = useState<Deck | null>(null);
  const mp = { choices: props.models ?? null, confidential: props.confidential ?? true, pick, setPick };
  const hist = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const base = useRef(props.updatedAt);
  const field = useRef<{ path: (string | number)[]; el: HTMLElement; range?: Range } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slide = deck.slides[cur] ?? deck.slides[0];
  useEffect(() => { let live = true; A.loadVersion(deckId, version).then((r) => { if (live && r.ok) setBaseDeck(r.data); }); return () => { live = false; }; }, [deckId, version]);
  const pending = useMemo(() => (baseDeck ? diffDecks(baseDeck, deck) : null), [baseDeck, deck]);
  const order = useMemo(() => citeOrder(deck), [deck]);

  // ---- change, undo, autosave
  const change = useCallback((next: Deck | ((d: Deck) => Deck)) => {
    if (!perms.edit) return;
    setDeck((d) => {
      const n = typeof next === "function" ? next(d) : next;
      if (n === d) return d;
      hist.current.past = [...hist.current.past.slice(-MAX_HISTORY + 1), JSON.stringify(d)];
      hist.current.future = [];
      return n;
    });
    setSave("unsaved");
  }, [perms.edit]);
  const undo = useCallback(() => {
    const p = hist.current.past.pop(); if (!p) return;
    setDeck((d) => { hist.current.future.push(JSON.stringify(d)); return JSON.parse(p); }); setSave("unsaved");
  }, []);
  const redo = useCallback(() => {
    const f = hist.current.future.pop(); if (!f) return;
    setDeck((d) => { hist.current.past.push(JSON.stringify(d)); return JSON.parse(f); }); setSave("unsaved");
  }, []);

  useEffect(() => {
    if (save !== "unsaved") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSave("saving");
      const r = await A.saveDeck(deckId, deck, base.current);
      if (r.ok) { base.current = r.data.updated_at; setSave((s) => (s === "saving" ? "saved" : s)); }
      else if (r.error === "conflict") setSave("conflict");
      else { setSave("error"); setMsg(r.error); }
    }, 1200);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [deck, save, deckId]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save === "unsaved" || save === "saving") e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const inField = (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable=true]");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !inField) { e.preventDefault(); if (e.shiftKey) { redo(); } else { undo(); } }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y" && !inField) { e.preventDefault(); redo(); }
      if (!inField && !present && (e.key === "ArrowDown" || e.key === "PageDown")) setCur((c) => Math.min(deck.slides.length - 1, c + 1));
      if (!inField && !present && (e.key === "ArrowUp" || e.key === "PageUp")) setCur((c) => Math.max(0, c - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undo, redo, present, deck.slides.length]);

  // ---- helpers to edit the current slide
  const setSlide = (f: (s: Slide) => Slide) => change((d) => ({ ...d, slides: d.slides.map((s, i) => (i === cur ? f(s) : s)) }));
  const setBlock = (i: number, f: (b: Block) => Block) => setSlide((s) => ({ ...s, blocks: (s.blocks ?? []).map((b, j) => (j === i ? f(b) : b)) }));
  const block = sel != null ? (slide.blocks ?? [])[sel] : undefined;
  const editApi = perms.edit ? {
    set: (path: (string | number)[], v: string) => setSlide((s) => setPath(s, path, v)),
    focus: (path: (string | number)[], el: HTMLElement) => { field.current = { path, el }; const b = path[0] === "blocks" ? Number(path[1]) : null; if (b != null) setSel(b); },
    sel, pick: (i: number) => { setSel(i); if (tab === "design" || tab === "insert") setTab("block"); },
  } : undefined;

  useEffect(() => {
    const keep = () => {
      const f = field.current, s = document.getSelection();
      if (f && s && s.rangeCount && f.el.contains(s.anchorNode)) f.range = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", keep);
    return () => document.removeEventListener("selectionchange", keep);
  }, []);

  const go = (i: number) => { setCur(Math.max(0, Math.min(deck.slides.length - 1, i))); setSel(null); field.current = null; };
  const addSlide = (kind: string) => { const s = blankSlide(kind); change((d) => ({ ...d, slides: [...d.slides.slice(0, cur + 1), s, ...d.slides.slice(cur + 1)] })); setCur(cur + 1); setSel(null); };
  const dupSlide = () => { change((d) => ({ ...d, slides: [...d.slides.slice(0, cur + 1), { ...structuredClone(slide), id: newId() }, ...d.slides.slice(cur + 1)] })); setCur(cur + 1); };
  const moveSlide = (dir: -1 | 1) => {
    const j = cur + dir; if (j < 0 || j >= deck.slides.length) return;
    change((d) => { const s = [...d.slides]; [s[cur], s[j]] = [s[j], s[cur]]; return { ...d, slides: s }; }); setCur(j);
  };
  const delSlide = () => {
    if (deck.slides.length < 2 || !confirm("Delete this slide? You can undo this.")) return;
    change((d) => ({ ...d, slides: d.slides.filter((_, i) => i !== cur) })); setCur(Math.max(0, cur - 1)); setSel(null);
  };
  const addBlock = (b: Block) => {
    if (slide.layout === "cover" || slide.layout === "section" || slide.layout === "references") { setMsg("Add blocks to a content slide. Add one with New slide first."); return; }
    setSlide((s) => ({ ...s, blocks: [...(s.blocks ?? []), b] })); setSel((slide.blocks ?? []).length); setTab("block");
  };
  const moveBlock = (dir: -1 | 1) => {
    if (sel == null) return; const j = sel + dir; const bl = slide.blocks ?? []; if (j < 0 || j >= bl.length) return;
    setSlide((s) => { const b = [...(s.blocks ?? [])]; [b[sel], b[j]] = [b[j], b[sel]]; return { ...s, blocks: b }; }); setSel(j);
  };
  const delBlock = () => { if (sel == null) return; setSlide((s) => ({ ...s, blocks: (s.blocks ?? []).filter((_, i) => i !== sel) })); setSel(null); };
  const dupBlock = () => { if (sel == null || !block) return; setSlide((s) => { const b = [...(s.blocks ?? [])]; b.splice(sel + 1, 0, structuredClone(block)); return { ...s, blocks: b }; }); setSel(sel + 1); };

  /** Puts [[key]] where the cursor was in the last text you clicked, or at the end of the headline. */
  const insertCite = (key: string) => {
    const f = field.current;
    if (f && f.el.isConnected) {
      const sup = document.createElement("sup"); sup.contentEditable = "false"; sup.dataset.k = key; sup.textContent = String(order[key] ?? "?");
      const r = f.range && f.el.contains(f.range.startContainer) ? f.range : null;
      if (r) { r.collapse(false); r.insertNode(sup); } else f.el.appendChild(sup);
      setSlide((s) => setPath(s, f.path, fromHtml(f.el)));
    } else setSlide((s) => ({ ...s, title: `${s.title} [[${key}]]` }));
    setMsg("Citation added. The number updates by order of first use.");
  };

  const theme = { ...DEFAULT_THEME, ...(deck.theme ?? {}) };
  const setTheme = (t: Partial<typeof theme>) => change((d) => ({ ...d, theme: { ...theme, ...t } }));
  const latestFor = (step: string) => approvals.filter((a) => a.step === step && a.version === version).sort((a, b) => b.at.localeCompare(a.at))[0];

  const tabs: [Tab, string][] = [...(canChat ? [["chat", "Chat"] as [Tab, string]] : []), ["design", "Design"], ["insert", "Insert"], ["block", "Selected"], ["cite", "Sources"], ["ai", "AI"], ["comments", "Comments"], ["review", "Versions and approval"], ["history", "History"]];
  const saveLabel = { saved: "All changes saved", saving: "Saving…", unsaved: "Saving soon…", conflict: "Someone else changed this deck. Reload to see their version.", error: "Not saved" }[save];

  return (
    <>
      <div className="edtop" style={{ marginBottom: 12 }}>
        <button className="sm" onClick={undo} disabled={!perms.edit} title="Undo (Ctrl+Z)">Undo</button>
        <button className="sm" onClick={redo} disabled={!perms.edit} title="Redo (Ctrl+Y)">Redo</button>
        <span className={"chip " + (save === "saved" ? "g" : save === "conflict" || save === "error" ? "c" : "w")}>{saveLabel}</span>
        <span className="chip t">Version {version}{versions.find((v) => v.version === version)?.status === "approved" ? " · approved" : versions.find((v) => v.version === version)?.status === "submitted" ? " · waiting for approval" : ""}</span>
        {pending && pending.lines.length > 0 && <button className="chip w pend" onClick={() => setCompare([version, "now"])} title="See every change since the last version">{pending.lines.length} change{pending.lines.length > 1 ? "s" : ""} since version {version} · review</button>}
        <span style={{ flex: 1 }} />
        <button className="sm" onClick={() => setPresent(true)}>Present</button>
        {perms.export && <>
          <a href={`/api/export/${deckId}?fmt=pptx`} onClick={(e) => { if (save !== "saved") { e.preventDefault(); setMsg("Wait a moment for the save to finish, then export."); } }}><button className="sm pri">Export PowerPoint</button></a>
          <a href={`/print/${deckId}`} target="_blank" rel="noopener" onClick={(e) => { if (save !== "saved") { e.preventDefault(); setMsg("Wait a moment for the save to finish, then export."); } }}><button className="sm">Export PDF</button></a>
        </>}
      </div>
      {msg && <p className="note" role="status" style={{ margin: "0 0 10px" }}>{msg} <button className="sm" onClick={() => setMsg("")} style={{ minHeight: 26, padding: "0 8px" }}>OK</button></p>}
      <div className="ed">
        <div className="thumbs" aria-label="Slides">
          {deck.slides.map((s, k) => (
            <button key={s.id ?? k} className={"gcell" + (k === cur ? " on" : "") + (s.skip ? " skip" : "")} onClick={() => go(k)} aria-label={`Slide ${k + 1}${s.skip ? ", hidden" : ""}`}>
              <span className="n">{k + 1}</span><SlideView deck={deck} index={k} />
            </button>
          ))}
          {perms.edit && <button className="sm" onClick={() => addSlide("content")}>+ Slide</button>}
        </div>
        <div className="stage">
          <div className="canvas" onMouseDown={(e) => { if (!(e.target as HTMLElement).closest(".bk")) setSel(null); }}>
            <SlideView deck={deck} index={cur} edit={editApi} />
          </div>
          <div className="notes"><b>Speaker notes · slide {cur + 1}</b>
            <textarea aria-label="Speaker notes" value={slide.notes ?? ""} disabled={!perms.edit} placeholder="What to say on this slide"
              onChange={(e) => setSlide((s) => ({ ...s, notes: e.target.value }))}
              style={{ width: "100%", minHeight: 64, border: 0, background: "transparent", color: "inherit", font: "14px/1.5 Inter,sans-serif", resize: "vertical", marginTop: 4 }} />
          </div>
          {perms.edit && <span className="note">Click any text on the slide to change it. Click a block to style it. Citations stay linked and renumber themselves.</span>}
        </div>
        <aside className="insp" aria-label="Editor panel">
          <div className="wrapb" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={"sm" + (tab === k ? " pri" : "")} onClick={() => setTab(k)}>{l}</button>)}</div>
          {canChat && <div hidden={tab !== "chat"}><ChatPanel deckId={deckId} deck={deck} change={change} initial={props.chat ?? []} mp={mp} go={go} /></div>}
          {tab === "design" && <Design deck={deck} slide={slide} theme={theme} setTheme={setTheme} setSlide={setSlide} change={change} perms={perms}
            dup={dupSlide} move={moveSlide} del={delSlide} />}
          {tab === "insert" && <Insert addSlide={addSlide} addBlock={addBlock} perms={perms} setMsg={setMsg} deckId={deckId} slide={slide}
            insertSlide={(s) => { change((d) => ({ ...d, slides: [...d.slides.slice(0, cur + 1), s, ...d.slides.slice(cur + 1)] })); setCur(cur + 1); setSel(null); }} />}
          {tab === "block" && <BlockPanel b={block} i={sel} set={(f) => sel != null && setBlock(sel, f)} move={moveBlock} del={delBlock} dup={dupBlock} perms={perms}
            deckId={deckId} palette={[theme.main, theme.dark, theme.accent]} setMsg={setMsg} mp={mp} />}
          {tab === "cite" && <Cite deck={deck} order={order} records={props.records} insert={insertCite} change={change} deckId={deckId} perms={perms} setMsg={setMsg} />}
          {tab === "ai" && <AiPanel slide={slide} block={block} deckId={deckId} perms={perms} setSlide={setSlide} addBlock={addBlock} setMsg={setMsg}
            palette={[theme.main, theme.dark, theme.accent]} mp={mp} />}
          {tab === "history" && <History deckId={deckId} />}
          {tab === "comments" && <Comments deckId={deckId} slideId={slide.id ?? String(cur)} all={comments} set={setComments} />}
          {tab === "review" && <Review deckId={deckId} deck={deck} go={go} perms={perms} version={version} save={save}
            versions={versions} approvals={approvals} latestFor={latestFor}
            onVersion={(v, at, note, status, short) => { setVersion(v); base.current = at; setSave("saved"); setVersions((x) => [{ version: v, note, created_at: at, status, summary: { short } }, ...x]); }}
            onCompare={(a, b) => setCompare([a, b])} pending={pending ? pending.lines.length : -1}
            onStatus={(v, st) => setVersions((x) => x.map((y) => (y.version === v ? { ...y, status: st } : y)))}
            onRestore={(d, v) => { change(ensureIds(d)); A.logEvent(deckId, "restore", { version: v }); }}
            onDecide={(a) => setApprovals((x) => [a, ...x])} setMsg={setMsg} />}
        </aside>
      </div>
      {compare && <Compare deckId={deckId} current={deck} versions={versions} initial={compare} onClose={() => setCompare(null)} onGo={go} />}
      {present && <Present deck={deck} start={cur} close={(i) => { setPresent(false); setCur(i); }} />}
    </>
  );
}

type MP = { choices: ModelChoices | null; confidential: boolean; pick: Record<string, string>; setPick: (f: (p: Record<string, string>) => Record<string, string>) => void };
function Pick({ mp, task, disabled }: { mp: MP; task: string; disabled?: boolean }) {
  return <div style={{ margin: "6px 0" }}><ModelSelect choices={mp.choices} task={task} confidential={mp.confidential} disabled={disabled}
    value={mp.pick[task] ?? ""} onChange={(k) => mp.setPick((p) => ({ ...p, [task]: k }))} /></div>;
}

// ---------------- Design
function Design({ deck, slide, theme, setTheme, setSlide, change, perms, dup, move, del }: {
  deck: Deck; slide: Slide; theme: typeof DEFAULT_THEME; setTheme: (t: Partial<typeof DEFAULT_THEME>) => void;
  setSlide: (f: (s: Slide) => Slide) => void; change: (f: (d: Deck) => Deck) => void; perms: Perms; dup: () => void; move: (d: -1 | 1) => void; del: () => void;
}) {
  const dis = !perms.edit;
  return (
    <div>
      <h5>Deck details</h5>
      <label className="f">Deck title<input type="text" disabled={dis} value={deck.title} maxLength={150} onChange={(e) => change((d) => ({ ...d, title: e.target.value }))} placeholder="Shown in exports and the file's properties" /></label>
      <label className="f">Company on the slides<input type="text" disabled={dis} value={deck.client} maxLength={80} onChange={(e) => change((d) => ({ ...d, client: e.target.value }))} placeholder="Company or client name" /></label>
      <label className="f">Footer text<input type="text" disabled={dis} value={deck.footer ?? "For scientific exchange only"} maxLength={120} onChange={(e) => change((d) => ({ ...d, footer: e.target.value }))} /></label>
      <h5>Colours</h5>
      <div className="sw">{PALETTES.map(([n, m, d, a]) => (
        <button key={n} disabled={dis} className={theme.main === m && theme.accent === a ? "on" : ""} onClick={() => setTheme({ main: m, dark: d, accent: a })}>
          <i style={{ background: m }} /><i style={{ background: a }} />{n}</button>))}</div>
      <div className="row3" style={{ marginTop: 8 }}>
        {([["main", "Main"], ["dark", "Dark"], ["accent", "Accent"]] as const).map(([k, l]) => (
          <label key={k} className="f">{l}<input type="color" disabled={dis} value={theme[k]} onChange={(e) => setTheme({ [k]: e.target.value })} style={{ width: "100%", height: 34, border: 0, background: "none" }} /></label>))}
      </div>
      <h5>Fonts</h5>
      <select disabled={dis} value={FONTS.find((f) => f[1] === theme.heading_font && f[2] === theme.body_font)?.[0] ?? ""} onChange={(e) => { const f = FONTS.find((x) => x[0] === e.target.value); if (f) setTheme({ heading_font: f[1], body_font: f[2] }); }}>
        <option value="" disabled>Custom</option>{FONTS.map(([n, h, b]) => <option key={n} value={n}>{n}: {h}{h !== b ? ` and ${b}` : ""}</option>)}
      </select>
      <h5>This slide</h5>
      <label className="f">Layout
        <select disabled={dis} value={slide.layout} onChange={(e) => setSlide((s) => ({ ...s, layout: e.target.value as Slide["layout"] }))}>
          <option value="content">Content</option><option value="two_column">Two columns</option><option value="cover">Cover</option><option value="section">Section break</option><option value="references">References</option>
        </select></label>
      <label className="f">Background
        <div className="seg" style={{ display: "flex" }}>{(["white", "warm", "tint", "dark", "grad"] as const).map((b) => (
          <button key={b} disabled={dis} className={"sm" + ((slide.background ?? "white") === b ? " on" : "")} onClick={() => setSlide((s) => ({ ...s, background: b }))}>{{ white: "White", warm: "Warm", tint: "Tint", dark: "Dark", grad: "Gradient" }[b]}</button>))}</div></label>
      <div className="wrapb" style={{ marginTop: 8 }}>
        <button className="sm" disabled={dis} onClick={() => move(-1)}>Move up</button><button className="sm" disabled={dis} onClick={() => move(1)}>Move down</button>
        <button className="sm" disabled={dis} onClick={dup}>Duplicate</button>
        <button className="sm" disabled={dis} onClick={() => setSlide((s) => ({ ...s, skip: !s.skip }))}>{slide.skip ? "Show slide" : "Hide slide"}</button>
        <button className="sm" disabled={dis || deck.slides.length < 2} onClick={del}>Delete</button>
      </div>
      <h5>Whole deck</h5>
      <label className="f">Company name on slides<input type="text" disabled={dis} value={deck.client} onChange={(e) => change((d) => ({ ...d, client: e.target.value }))} /></label>
      <label className="f">Footer<input type="text" disabled={dis} value={deck.footer ?? "For scientific exchange only"} onChange={(e) => change((d) => ({ ...d, footer: e.target.value }))} /></label>
    </div>
  );
}

// ---------------- Insert
async function fileToDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}
function parsePasted(t: string): string[][] {
  const lines = t.trim().split(/\r?\n/).filter((l) => l.trim());
  const sep = lines[0]?.includes("\t") ? "\t" : ",";
  return lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, "")));
}
function Insert({ addSlide, addBlock, perms, setMsg, deckId, slide, insertSlide }: { addSlide: (k: string) => void; addBlock: (b: Block) => void; perms: Perms; setMsg: (m: string) => void;
  deckId: string; slide: Slide; insertSlide: (s: Slide) => void }) {
  const [paste, setPaste] = useState("");
  const [lq, setLq] = useState(""); const [lib, setLib] = useState<Awaited<ReturnType<typeof A.librarySlides>> | null>(null); const [lbusy, setLbusy] = useState("");
  const find = async () => { setLbusy("find"); setLib(await A.librarySlides(lq)); setLbusy(""); };
  const dis = !perms.edit;
  const blocks: [Block["type"], string, string][] = [
    ["text", "Text", "A paragraph"], ["bullets", "Bullets", "Short points"], ["stat", "Big number", "One key result"],
    ["table", "Table", "Compare options"], ["chart", "Chart", "Column, bar, line, pie"], ["info", "Infographic", "Icons and numbers"],
    ["steps", "Steps", "A process"], ["evidence", "Evidence card", "Result with study details"], ["forest", "Forest plot", "Effects with CIs"], ["image", "Image", "Upload or AI diagram"],
  ];
  const slides: [string, string, string][] = [["content", "Content", "Headline and points"], ["two", "Two columns", "Side by side"], ["number", "Key number", "One big result"],
    ["chart", "Chart", "A chart slide"], ["section", "Section break", "Starts a part"], ["refs", "References", "Numbered list"]];
  return (
    <div>
      <h5>New slide, after this one</h5>
      <div className="ins">{slides.map(([k, l, d]) => <button key={k} disabled={dis} onClick={() => addSlide(k)}>{l}<span>{d}</span></button>)}</div>
      <h5>From the knowledge library</h5>
      <div className="wrapb"><input type="text" value={lq} onChange={(e) => setLq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") find(); }} placeholder="Find approved slides" style={{ flex: 1 }} />
        <button className="sm" disabled={!!lbusy} onClick={find}>{lbusy === "find" ? "Looking…" : "Find"}</button></div>
      {lib && !lib.ok && <p className="err">{lib.error}</p>}
      {lib?.ok && !lib.data.length && <p className="tip">No approved slides match. Approved decks can add their slides from Versions and approval.</p>}
      {lib?.ok && lib.data.map((x) => (
        <div key={x.id} className="libslide">
          <div className="gcell"><SlideView deck={{ title: "", client: "", slides: [x.slide] } as Deck} index={0} /></div>
          <div><b style={{ fontSize: 13 }}>{x.title}</b><div className="note">{x.approval_code ? `Approved · ${x.approval_code}` : "Approved"}</div>
            <button className="sm" disabled={dis || !!lbusy} onClick={async () => { setLbusy(x.id); const r = await A.useLibrarySlide(deckId, x.id); setLbusy("");
              if (!r.ok) { setMsg(r.error); return; } insertSlide(r.data); setMsg(`Added the approved slide "${x.title.slice(0, 60)}" with its sources. Its citations work in this project now.`); }}>{lbusy === x.id ? "Adding…" : "Insert"}</button></div>
        </div>))}
      <button className="sm" style={{ marginTop: 6 }} disabled={dis || !!lbusy} onClick={async () => { setLbusy("save"); const r = await A.saveSlideToLibrary(deckId, slide); setLbusy("");
        setMsg(r.ok ? "Saved this slide to the knowledge library as a draft. A medical or MLR reviewer approves it there." : r.error); }}>{lbusy === "save" ? "Saving…" : "Save this slide to the library"}</button>
      <h5>Add to this slide</h5>
      <div className="ins">{blocks.map(([k, l, d]) => <button key={k} disabled={dis} onClick={() => addBlock(newBlock(k))}>{l}<span>{d}</span></button>)}</div>
      <h5>Upload a picture</h5>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" disabled={dis} onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        if (f.size > 4 * 1024 * 1024) { setMsg("That picture is over 4 MB. Make it smaller and try again."); return; }
        const url = await fileToDataUrl(f);
        addBlock({ type: "image", image: url, png: await svgToPng(url), caption: "" }); e.target.value = "";
      }} />
      <p className="tip">PNG, JPG, WebP or SVG, up to 4 MB. Add the source in the caption if it isn't yours.</p>
      <h5>Paste data from Excel</h5>
      <textarea rows={4} disabled={dis} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Arm\tHF hospitalisation\nDrug\t13.2\nPlacebo\t17.8"} />
      <div className="wrapb" style={{ marginTop: 6 }}>
        <button className="sm" disabled={dis || !paste.trim()} onClick={() => { addBlock({ type: "table", header: true, rows: parsePasted(paste) }); setPaste(""); }}>As a table</button>
        <button className="sm" disabled={dis || !paste.trim()} onClick={() => {
          const rows = parsePasted(paste); const head = rows[0] ?? []; const body = rows.slice(1);
          const series = head.slice(1).map((name, j) => ({ name, values: body.map((r) => Number(String(r[j + 1]).replace(/[^\d.\-]/g, "")) || 0) }));
          if (!series.length || !body.length) { setMsg("Put labels in the first column and numbers in the next ones, with a header row."); return; }
          addBlock({ type: "chart", kind: "column", labels: body.map((r) => r[0]), series, show_values: true, title: "" }); setPaste("");
        }}>As a chart</button>
      </div>
    </div>
  );
}

// ---------------- Selected block
function BlockPanel({ b, i, set, move, del, dup, perms, deckId, palette, setMsg, mp }: {
  b?: Block; i: number | null; set: (f: (b: Block) => Block) => void; move: (d: -1 | 1) => void; del: () => void; dup: () => void; perms: Perms;
  deckId: string; palette: string[]; setMsg: (m: string) => void; mp: MP;
}) {
  const [ask, setAsk] = useState(""); const [busy, setBusy] = useState(false);
  if (!b || i == null) return <p className="tip">Click a block on the slide to change its style, data or order.</p>;
  const dis = !perms.edit;
  const name = { text: "Text", bullets: "Bullets", stat: "Big number", table: "Table", chart: "Chart", steps: "Steps", forest: "Forest plot", evidence: "Evidence card", image: "Image", info: "Infographic" }[b.type];
  return (
    <div>
      <h5>{name} · block {i + 1}</h5>
      <div className="wrapb">
        <button className="sm" disabled={dis} onClick={() => move(-1)}>Move up</button><button className="sm" disabled={dis} onClick={() => move(1)}>Move down</button>
        <button className="sm" disabled={dis} onClick={dup}>Duplicate</button><button className="sm" disabled={dis} onClick={del}>Delete</button>
      </div>
      {b.type === "bullets" && <div className="wrapb" style={{ marginTop: 8 }}>
        <button className="sm" disabled={dis} onClick={() => set((x) => ({ ...x, items: [...(x.items ?? []), "New point"] }))}>Add a point</button>
        <button className="sm" disabled={dis || (b.items ?? []).length < 2} onClick={() => set((x) => ({ ...x, items: (x.items ?? []).slice(0, -1) }))}>Remove the last</button>
        <button className="sm" disabled={dis} onClick={() => set((x) => ({ type: "text", text: (x.items ?? []).map(String).join(" ") }))}>Turn into text</button></div>}
      {b.type === "text" && <div className="wrapb" style={{ marginTop: 8 }}>
        <button className="sm" disabled={dis} onClick={() => set((x) => ({ type: "bullets", items: (x.text ?? "").split(/(?<=[.;])\s+/).filter(Boolean) }))}>Turn into bullets</button></div>}
      {b.type === "table" && <>
        <h5>Cells</h5>
        <Grid rows={(b.rows ?? []).map((r) => r.map(String))} disabled={dis} onChange={(rows) => set((x) => ({ ...x, rows }))} />
        <label className="f" style={{ marginTop: 8 }}><span><input type="checkbox" disabled={dis} checked={b.header !== false} onChange={(e) => set((x) => ({ ...x, header: e.target.checked }))} /> First row is a header</span></label>
        <label className="f">Highlight a column
          <select disabled={dis} value={b.highlight ?? ""} onChange={(e) => set((x) => ({ ...x, highlight: e.target.value === "" ? null : Number(e.target.value) }))}>
            <option value="">None</option>{(b.rows?.[0] ?? []).map((h, j) => j > 0 && <option key={j} value={j}>{String(h) || `Column ${j + 1}`}</option>)}
          </select></label></>}
      {b.type === "chart" && <>
        <h5>Chart type</h5>
        <div className="seg" style={{ display: "flex" }}>{["column", "bar", "line", "pie", "donut"].map((k) => <button key={k} disabled={dis} className={"sm" + (b.kind === k ? " on" : "")} onClick={() => set((x) => ({ ...x, kind: k }))}>{k[0].toUpperCase() + k.slice(1)}</button>)}</div>
        <h5>Data</h5>
        <Grid disabled={dis} rows={[["", ...(b.series ?? []).map((s) => s.name)], ...(b.labels ?? []).map((l, j) => [l, ...(b.series ?? []).map((s) => String(s.values[j] ?? ""))])]}
          onChange={(rows) => set((x) => ({ ...x, labels: rows.slice(1).map((r) => r[0]), series: rows[0].slice(1).map((name, k) => ({ name, values: rows.slice(1).map((r) => Number(r[k + 1]) || 0) })) }))} />
        <div className="row2" style={{ marginTop: 8 }}>
          <label className="f">Unit<input type="text" disabled={dis} value={b.unit ?? ""} placeholder="%" onChange={(e) => set((x) => ({ ...x, unit: e.target.value }))} /></label>
          <label className="f"><span style={{ marginTop: 22 }}><input type="checkbox" disabled={dis} checked={b.show_values !== false} onChange={(e) => set((x) => ({ ...x, show_values: e.target.checked }))} /> Show values</span></label>
        </div>
        <p className="tip">Exports as a real PowerPoint chart, so the numbers stay editable.</p></>}
      {b.type === "forest" && <><h5>Rows: label, estimate, lower, upper</h5>
        <Grid disabled={dis} rows={[["Study", "Estimate", "Lower", "Upper"], ...(b.rows ?? []).map((r) => r.map(String))]}
          onChange={(rows) => set((x) => ({ ...x, rows: rows.slice(1).map((r) => [r[0], Number(r[1]) || 1, Number(r[2]) || 1, Number(r[3]) || 1]) }))} /></>}
      {b.type === "evidence" && <><h5>Study details</h5>
        <Grid disabled={dis} rows={(b.meta ?? []).map((r) => r.map(String))} onChange={(rows) => set((x) => ({ ...x, meta: rows }))} /></>}
      {(b.type === "steps" || b.type === "info") && <>
        {b.type === "info" && <><h5>Style</h5><div className="seg" style={{ display: "flex" }}>{[["tiles", "Icons"], ["kpi", "Numbers"], ["steps", "Steps"]].map(([k, l]) => (
          <button key={k} disabled={dis} className={"sm" + ((b.kind ?? "tiles") === k ? " on" : "")} onClick={() => set((x) => ({ ...x, kind: k }))}>{l}</button>))}</div></>}
        <h5>Items</h5>
        {(b.items ?? []).map((it, j) => {
          const x = (typeof it === "string" ? { t: it } : "title" in it ? { t: it.title, d: it.detail } : it) as InfoItem;
          return (<div key={j} className="row2" style={{ marginBottom: 6, gridTemplateColumns: b.type === "info" ? "1fr auto auto" : "1fr auto" }}>
            <input type="text" disabled={dis} value={x.t} aria-label={`Item ${j + 1}`} onChange={(e) => set((bb) => ({ ...bb, items: (bb.items ?? []).map((o, k) => k !== j ? o : b.type === "steps" ? { title: e.target.value, detail: x.d ?? "" } : { ...(o as InfoItem), t: e.target.value }) }))} />
            {b.type === "info" && b.kind !== "kpi" && <select disabled={dis} value={x.icon ?? "check"} aria-label="Icon" onChange={(e) => set((bb) => ({ ...bb, items: (bb.items ?? []).map((o, k) => (k === j ? { ...(o as InfoItem), icon: e.target.value } : o)) }))}>{ICONS.map((ic) => <option key={ic}>{ic}</option>)}</select>}
            <button className="sm" disabled={dis || (b.items ?? []).length < 2} onClick={() => set((bb) => ({ ...bb, items: (bb.items ?? []).filter((_, k) => k !== j) }))} aria-label="Remove">✕</button>
          </div>);
        })}
        <button className="sm" disabled={dis || (b.items ?? []).length >= 6} onClick={() => set((bb) => ({ ...bb, items: [...(bb.items ?? []), b.type === "steps" ? { title: "Next", detail: "" } : { t: "New", d: "", v: "" }] }))}>Add an item</button></>}
      {b.type === "image" && <>
        <h5>Picture</h5>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" disabled={dis} onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          if (f.size > 4 * 1024 * 1024) { setMsg("That picture is over 4 MB."); return; }
          const url = await fileToDataUrl(f); const png = await svgToPng(url); set((x) => ({ ...x, image: url, png, ai: false })); e.target.value = "";
        }} />
        {b.ai && b.image?.startsWith("data:image/svg") && perms.agents && <>
          <h5>Change this AI diagram</h5>
          <textarea rows={2} value={ask} disabled={dis || busy} onChange={(e) => setAsk(e.target.value)} placeholder="Make the arrows coral and add a label for SGLT2" />
          <Pick mp={mp} task="diagram" disabled={dis || busy} />
          <button className="sm pri" style={{ marginTop: 6 }} disabled={dis || busy || !ask.trim()} onClick={async () => {
            setBusy(true);
            const svg = decodeSvg(b.image!);
            const r = await A.aiDiagram(deckId, ask, palette, svg, mp.pick.diagram ?? "");
            setBusy(false);
            if (!r.ok) { setMsg(r.error); return; }
            const url = encodeSvg(r.data.svg); const png = await svgToPng(url);
            set((x) => ({ ...x, image: url, png })); setAsk(""); setMsg(`Diagram changed with ${r.data.model} for about $${r.data.spent_usd.toFixed(3)}.`);
          }}>{busy ? "Changing…" : "Change it"}</button></>}
        <p className="tip">Write the source or "AI-generated, illustrative" in the caption under the picture.</p></>}
    </div>
  );
}
/** A PNG copy of an SVG picture, made here in the browser, so PowerPoint export works on servers without an SVG renderer. */
export function svgToPng(dataUrl: string, width = 1600): Promise<string> {
  return new Promise((res) => {
    if (typeof document === "undefined" || !dataUrl.startsWith("data:image/svg")) return res("");
    const img = new Image();
    const t = setTimeout(() => res(""), 4000);
    img.onload = () => {
      clearTimeout(t);
      try {
        const ratio = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 0.625;
        const c = document.createElement("canvas"); c.width = width; c.height = Math.round(width * ratio);
        const g = c.getContext("2d"); if (!g) return res("");
        g.drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL("image/png"));
      } catch { res(""); }
    };
    img.onerror = () => { clearTimeout(t); res(""); };
    img.src = dataUrl;
  });
}
export const encodeSvg = (svg: string) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
export const decodeSvg = (url: string) => { const [h, b] = url.split(","); return h.includes(";base64") ? decodeURIComponent(escape(atob(b))) : decodeURIComponent(b); };

// ---------------- Sources and citations
function Cite({ deck, order, records, insert, change, deckId, perms, setMsg }: {
  deck: Deck; order: Record<string, number>; records: Rec[]; insert: (k: string) => void; change: (f: (d: Deck) => Deck) => void; deckId: string; perms: Perms; setMsg: (m: string) => void;
}) {
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false);
  const hits = records.filter((r) => !q || `${r.title} ${r.first} ${r.year} ${r.journal} ${r.key}`.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  const used = Object.keys(order).sort((a, b) => order[a] - order[b]);
  const byKey = new Map(records.map((r) => [r.key, r]));
  const refresh = async (style: string) => {
    setBusy(true);
    const r = await A.references(deckId, deck, style);
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    change((d) => ({ ...d, cite_style: style as Deck["cite_style"], references: { ...(d.references ?? {}), ...r.data } }));
  };
  return (
    <div>
      <h5>Reference style</h5>
      <select value={deck.cite_style ?? "AMA"} disabled={!perms.edit || busy} onChange={(e) => refresh(e.target.value)}>
        {["AMA", "Vancouver", "APA", "MLA"].map((s) => <option key={s}>{s}</option>)}</select>
      <button className="sm" style={{ marginTop: 6 }} disabled={!perms.edit || busy || !used.length} onClick={() => refresh(deck.cite_style ?? "AMA")}>{busy ? "Formatting…" : "Update the references slide"}</button>
      <h5>Cite a source</h5>
      <p className="tip" style={{ marginTop: 0 }}>Click into a text on the slide, then pick the source. It goes where your cursor is.</p>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search included sources" aria-label="Search sources" />
      <div className="find">{hits.map((r) => (
        <button key={r.key} disabled={!perms.edit} onClick={() => insert(r.key)}>
          {order[r.key] ? <b>[{order[r.key]}] </b> : null}{r.title.slice(0, 120)}<small>{r.first} · {r.journal} {r.year}</small></button>))}
        {!records.length && <p className="tip">No included sources yet. Run the research and include sources on the Evidence tab.</p>}</div>
      <h5>Cited in this deck ({used.length})</h5>
      <ol style={{ paddingLeft: 18, margin: 0, fontSize: 13 }}>{used.map((k) => <li key={k}>{byKey.get(k)?.title?.slice(0, 90) ?? k}{!byKey.has(k) && <span className="err"> · not in this project's sources</span>}</li>)}</ol>
    </div>
  );
}

// ---------------- AI
function AiPanel({ slide, block, deckId, perms, setSlide, addBlock, setMsg, palette, mp }: {
  slide: Slide; block?: Block; deckId: string; perms: Perms; setSlide: (f: (s: Slide) => Slide) => void; addBlock: (b: Block) => void; setMsg: (m: string) => void; palette: string[]; mp: MP;
}) {
  const [ins, setIns] = useState(""); const [busy, setBusy] = useState<string>(""); const [note, setNote] = useState("");
  const [vt, setVt] = useState(""); const [vk, setVk] = useState("tiles"); const [dp, setDp] = useState("");
  if (!perms.agents) return <p className="tip">Your role can't use the AI tools. Ask your admin if you need them.</p>;
  const can = perms.edit && !busy;
  const editSlide = async (instruction: string) => {
    const parts = slideTexts(slide); if (!parts.length) return;
    setBusy("edit"); setNote("");
    const r = await A.aiSlideEdit(deckId, parts.map((p) => p.text), instruction, mp.pick.write ?? "");
    setBusy("");
    if (!r.ok) { setMsg(r.error); return; }
    setSlide((s) => r.data.texts.reduce((acc, t, k) => setPath(acc, parts[k].path, t), s));
    setNote(`${r.data.note} Changed by ${r.data.model} for about $${r.data.spent_usd.toFixed(3)}. Undo puts it back.`);
  };
  const blockText = block ? [block.text, block.label, block.detail, ...(block.items ?? []).map((x) => (typeof x === "string" ? x : Object.values(x).join(" ")))].filter(Boolean).join(" ") : "";
  return (
    <div>
      <h5>Change this slide</h5>
      <Pick mp={mp} task="write" disabled={!can} />
      <div className="wrapb">{["Make it shorter", "Simpler, for patients", "More scientific, for HCPs", "Fix wording for medical review", "Make the headline the key message"].map((t) => (
        <button key={t} className="sm" disabled={!can} onClick={() => editSlide(t)}>{t}</button>))}</div>
      <textarea rows={2} style={{ marginTop: 8 }} value={ins} disabled={!can} onChange={(e) => setIns(e.target.value)} placeholder="Or say what to change" />
      <button className="sm pri" style={{ marginTop: 6 }} disabled={!can || !ins.trim()} onClick={() => editSlide(ins)}>{busy === "edit" ? "Changing…" : "Change the slide"}</button>
      {note && <p className="tip">{note}</p>}
      <p className="tip">Keeps every citation and number. If the model adds a number that isn't on the slide, the answer is rejected and a stronger model tries.</p>
      <h5>Text to infographic</h5>
      <Pick mp={mp} task="chat" disabled={!can} />
      <textarea rows={3} value={vt} disabled={!can} onChange={(e) => setVt(e.target.value)} placeholder={blockText ? "Uses the selected block's text, or paste other text" : "Paste the text to turn into a visual"} />
      <div className="row2" style={{ marginTop: 6 }}>
        <select value={vk} onChange={(e) => setVk(e.target.value)} disabled={!can}><option value="tiles">Icons</option><option value="kpi">Numbers</option><option value="steps">Steps</option></select>
        <button className="sm pri" disabled={!can || !(vt.trim() || blockText)} onClick={async () => {
          setBusy("vis"); const r = await A.aiVisual(deckId, vt.trim() || blockText, vk, mp.pick.chat ?? ""); setBusy("");
          if (!r.ok) { setMsg(r.error); return; }
          addBlock({ type: "info", kind: vk, title: r.data.title, items: r.data.items }); setVt("");
          setMsg(`Infographic added with ${r.data.model}. Every number in it comes from the text.`);
        }}>{busy === "vis" ? "Making…" : "Make it"}</button>
      </div>
      <h5>AI diagram</h5>
      <Pick mp={mp} task="diagram" disabled={!can} />
      <textarea rows={2} value={dp} disabled={!can} onChange={(e) => setDp(e.target.value)} placeholder="SGLT2 inhibitor mechanism in the proximal tubule" />
      <button className="sm pri" style={{ marginTop: 6 }} disabled={!can || !dp.trim()} onClick={async () => {
        setBusy("dia"); const r = await A.aiDiagram(deckId, dp, palette, undefined, mp.pick.diagram ?? ""); setBusy("");
        if (!r.ok) { setMsg(r.error); return; }
        const url = encodeSvg(r.data.svg);
        addBlock({ type: "image", image: url, png: await svgToPng(url), caption: "AI-generated diagram, illustrative only", ai: true, prompt: dp }); setDp("");
        setMsg(`Diagram added with ${r.data.model} for about $${r.data.spent_usd.toFixed(3)}. Select it to change it with words.`);
      }}>{busy === "dia" ? "Drawing…" : "Draw it"}</button>
      <p className="tip">Diagrams are drawn as clean vector graphics in your colours. Anything unsafe in them is removed before they're shown.</p>
    </div>
  );
}

// ---------------- Comments
function Comments({ deckId, slideId, all, set }: { deckId: string; slideId: string; all: Cmt[]; set: (f: (c: Cmt[]) => Cmt[]) => void }) {
  const [body, setBody] = useState(""); const [err, setErr] = useState("");
  const here = all.filter((c) => c.slide_id === slideId);
  return (
    <div>
      <h5>On this slide</h5>
      {here.map((c) => (
        <div key={c.id} className={"cmt" + (c.resolved ? " done" : "")}>
          <div className="who"><span>{c.mine ? "You" : "A teammate"} · {new Date(c.created_at).toLocaleString()}</span>
            <button className="sm" style={{ minHeight: 24, padding: "0 8px" }} onClick={async () => { const r = await A.resolveComment(c.id, !c.resolved); if (r.ok) set((x) => x.map((y) => (y.id === c.id ? { ...y, resolved: !y.resolved } : y))); }}>{c.resolved ? "Reopen" : "Resolve"}</button></div>
          {c.body}</div>))}
      {!here.length && <p className="tip">No comments on this slide.</p>}
      <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a comment for your team" />
      <button className="sm pri" style={{ marginTop: 6 }} disabled={!body.trim()} onClick={async () => {
        const r = await A.addComment(deckId, slideId, body.trim());
        if (!r.ok) { setErr(r.error); return; }
        set((x) => [...x, { id: r.data.id, slide_id: slideId, body: body.trim(), resolved: false, created_at: r.data.created_at, mine: true }]); setBody(""); setErr("");
      }}>Comment</button>{err && <p className="err">{err}</p>}
      <p className="tip">{all.filter((c) => !c.resolved).length} open comments in the deck.</p>
    </div>
  );
}

// ---------------- Review, versions and approvals
function Review({ deckId, deck, go, perms, version, save, versions, approvals, latestFor, onVersion, onRestore, onDecide, setMsg, onCompare, pending, onStatus }: {
  deckId: string; deck: Deck; go: (i: number) => void; perms: Perms; version: number; save: string; versions: Ver[]; approvals: Appr[];
  latestFor: (s: string) => Appr | undefined; onVersion: (v: number, at: string, note: string, status: string, short: string) => void; onRestore: (d: Deck, v: number) => void;
  onDecide: (a: Appr) => void; setMsg: (m: string) => void; onCompare: (a: number | "now", b: number | "now") => void; pending: number; onStatus: (v: number, s: string) => void;
}) {
  const [submit, setSubmit] = useState(true);
  const cur = versions.find((v) => v.version === version);
  const lastApproved = versions.find((v) => v.status === "approved" && v.version < version)?.version;
  const STATUS: Record<string, [string, string]> = { draft: ["", "Draft"], submitted: ["w", "Waiting for approval"], approved: ["g", "Approved"], changes_requested: ["c", "Changes asked"] };
  const [f, setF] = useState<A.Finding[] | null>(null); const [busy, setBusy] = useState(""); const [vn, setVn] = useState(""); const [dn, setDn] = useState(""); const [code, setCode] = useState("");
  const med = latestFor("medical"), mlr = latestFor("mlr");
  const decide = async (step: "medical" | "mlr", decision: "approved" | "changes_requested") => {
    setBusy(step); const r = await A.decide(deckId, version, step, decision, dn, code); setBusy("");
    if (!r.ok) { setMsg(r.error); return; }
    onDecide({ version, step, decision, note: dn, approval_code: code || null, at: new Date().toISOString() }); setDn(""); setCode("");
    if (decision === "changes_requested" || step === "mlr") onStatus(version, decision === "approved" ? "approved" : "changes_requested");
  };
  const badge = (a?: Appr) => !a ? <span className="chip">Not reviewed</span> : a.decision === "approved" ? <span className="chip g">Approved{a.approval_code ? ` · ${a.approval_code}` : ""}</span> : <span className="chip c">Changes asked</span>;
  return (
    <div>
      <h5>Check the deck</h5>
      <button className="sm pri" disabled={!!busy} onClick={async () => { setBusy("check"); const r = await A.review(deckId, deck); setBusy(""); if (r.ok) setF(r.data); else setMsg(r.error); }}>{busy === "check" ? "Checking…" : "Run the checks"}</button>
      <p className="tip">Checks numbers against the cited sources, promotional wording, missing citations, abbreviations, fair balance and long headlines. Runs in Python, at no model cost.</p>
      {f && (f.length ? f.slice(0, 40).map((x, k) => (
        <div key={k} className={"fd " + x.level}><span>{x.slide != null ? <b>Slide {x.slide + 1}: </b> : <b>Deck: </b>}{x.message}</span>
          {x.slide != null && <button className="sm" style={{ minHeight: 26 }} onClick={() => go(x.slide!)}>Go to slide</button>}</div>)) : <p className="chip g">No problems found</p>)}
      <h5>Save your changes as a version</h5>
      {pending < 0 ? null : pending > 0 ? <p className="tip" style={{ marginTop: 0 }}>{pending} change{pending > 1 ? "s" : ""} since version {version}. <button className="sm" style={{ minHeight: 26 }} onClick={() => onCompare(version, "now")}>See them</button></p>
        : <p className="tip" style={{ marginTop: 0 }}>No changes since version {version}.</p>}
      <input type="text" value={vn} disabled={!perms.edit} onChange={(e) => setVn(e.target.value)} placeholder="What changed, for example: added safety slide" />
      <label className="tog" style={{ marginTop: 6, fontSize: 13 }}><input type="checkbox" checked={submit} onChange={(e) => setSubmit(e.target.checked)} /> Send it for medical and MLR approval</label>
      <button className="sm pri" style={{ marginTop: 6 }} disabled={!perms.edit || !!busy || save === "conflict" || pending === 0} onClick={async () => {
        setBusy("ver"); const r = await A.saveVersion(deckId, deck, vn || "Saved", submit); setBusy("");
        if (!r.ok) { setMsg(r.error); return; } onVersion(r.data.version, r.data.updated_at, vn || "Saved", submit ? "submitted" : "draft", r.data.summary); setVn("");
        setMsg(`Saved as version ${r.data.version}${submit ? " and sent for approval" : ""}. ${r.data.summary}.`);
      }}>{busy === "ver" ? "Saving…" : `Save as version ${version + 1}`}</button>
      <h5>All versions</h5>
      <div>{versions.slice(0, 30).map((v) => { const [tone, lab] = STATUS[v.status ?? "draft"] ?? STATUS.draft; const prev = versions.find((x) => x.version < v.version)?.version; return (
        <div key={v.version} className="vrow">
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><b>v{v.version}</b><span className={"chip " + tone}>{lab}</span>{v.version === version && <span className="chip t">Current</span>}
            <span className="note">{new Date(v.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div>
          <div>{v.note}{v.summary?.short ? <span className="note"> · {v.summary.short}</span> : null}</div>
          <div className="wrapb">
            {prev && <button className="sm" style={{ minHeight: 26 }} onClick={() => onCompare(prev, v.version)}>Compare with v{prev}</button>}
            {v.version !== version && <button className="sm" style={{ minHeight: 26 }} onClick={() => onCompare(v.version, "now")}>Compare with now</button>}
            {perms.edit && v.version !== version && <button className="sm" style={{ minHeight: 26 }} onClick={async () => { const r = await A.loadVersion(deckId, v.version); if (r.ok && confirm(`Bring back version ${v.version}? Your current slides stay in the undo history.`)) onRestore(r.data, v.version); }}>Restore</button>}
            {perms.edit && v.status === "approved" && <button className="sm" style={{ minHeight: 26 }} disabled={!!busy} onClick={async () => { setBusy("lib" + v.version); const r = await A.versionToLibrary(deckId, v.version); setBusy("");
              setMsg(r.ok ? `Added ${r.data.slides} slides and ${r.data.claims} claims from version ${v.version} to the knowledge library${r.data.approved ? ", approved with its MLR code" : " as drafts for a reviewer to approve"}.` : r.error); }}>{busy === "lib" + v.version ? "Adding…" : "Add to library"}</button>}
          </div>
        </div>); })}</div>
      <h5>Approval of version {version}</h5>
      {cur?.status === "draft" && perms.edit && <button className="sm" onClick={async () => { const r = await A.submitVersion(deckId, version); if (r.ok) { onStatus(version, "submitted"); setMsg(`Version ${version} was sent for approval.`); } else setMsg(r.error); }}>Send version {version} for approval</button>}
      {cur?.status === "submitted" && (perms.med || perms.mlr) && <p className="tip" style={{ marginTop: 0 }}>Version {version} is waiting for your review. <button className="sm" style={{ minHeight: 26 }} onClick={() => onCompare(lastApproved ?? versions.find((x) => x.version < version)?.version ?? version, version)}>See what changed{lastApproved ? ` since approved v${lastApproved}` : ""}</button></p>}
      <div style={{ display: "grid", gap: 6, fontSize: 13.5 }}>
        <div>Medical review {badge(med)}</div><div>MLR review {badge(mlr)}</div>
      </div>
      {save !== "saved" && <p className="tip">Changes since version {version} aren't covered by its approval. Save a version, then ask for review.</p>}
      {(perms.med || perms.mlr) && <>
        <textarea rows={2} style={{ marginTop: 8 }} value={dn} onChange={(e) => setDn(e.target.value)} placeholder="Note for the team" />
        {perms.mlr && <input type="text" style={{ marginTop: 6 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="MLR approval code, for example MLR-2026-0142" />}
        <div className="wrapb" style={{ marginTop: 6 }}>
          {perms.med && <><button className="sm pri" disabled={!!busy} onClick={() => decide("medical", "approved")}>Medical approve</button><button className="sm" disabled={!!busy} onClick={() => decide("medical", "changes_requested")}>Ask for changes</button></>}
          {perms.mlr && <><button className="sm pri" disabled={!!busy || !code.trim()} onClick={() => decide("mlr", "approved")}>MLR approve</button><button className="sm" disabled={!!busy} onClick={() => decide("mlr", "changes_requested")}>MLR: ask for changes</button></>}
        </div></>}
      <p className="tip">Exports carry a DRAFT mark until MLR approves this exact version.</p>
      <div style={{ fontSize: 12.5, color: "var(--mute)", marginTop: 6 }}>{approvals.slice(0, 6).map((a, k) => <div key={k}>v{a.version} · {a.step === "mlr" ? "MLR" : "Medical"} · {a.decision === "approved" ? "approved" : "changes asked"}{a.note ? `: ${a.note}` : ""}</div>)}</div>
    </div>
  );
}

// ---------------- History (audit trail)
const EV: Record<string, string> = { edit: "Edited", version: "Saved a version", submit: "Sent for approval", approve: "Approved", changes_requested: "Asked for changes",
  restore: "Restored a version", ai_edit: "Used AI on a slide", chat: "Chat changed the slides", comment: "Commented", export: "Exported" };
function History({ deckId }: { deckId: string }) {
  const [ev, setEv] = useState<A.Ev[] | null>(null); const [err, setErr] = useState("");
  useEffect(() => { A.listEvents(deckId).then((r) => (r.ok ? setEv(r.data) : setErr(r.error))); }, [deckId]);
  if (err) return <p className="err">{err}</p>;
  if (!ev) return <p className="note">Loading…</p>;
  return (
    <div>
      <h5 style={{ marginTop: 6 }}>Audit trail</h5>
      <p className="tip" style={{ marginTop: 0 }}>Every change, version, approval and AI step, with who and when. It can&apos;t be edited or deleted.</p>
      {!ev.length && <p className="note">Nothing yet.</p>}
      {ev.map((e) => { const d = e.detail as { lines?: string[]; version?: number; note?: string; short?: string; step?: string; code?: string; actions?: string[]; text?: string; tool?: string };
        return (
        <div key={e.id} className="evrow">
          <div><b>{EV[e.kind] ?? e.kind}</b>{d.version ? ` v${d.version}` : ""}{d.step ? ` (${d.step === "mlr" ? "MLR" : "medical"})` : ""} <span className="note">· {e.actor_name || "someone"} · {new Date(e.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div>
          {d.note && <div className="note">{d.note}</div>}{d.short && <div className="note">{d.short}</div>}{d.code && <div className="note">Code {d.code}</div>}
          {d.text && <div className="note">“{d.text}”</div>}{d.tool && <div className="note">{d.tool.replace("-", " ")}</div>}
          {(d.lines ?? d.actions ?? []).slice(0, 6).map((l, i) => <div key={i} className="note">· {l}</div>)}
          {(d.lines ?? d.actions ?? []).length > 6 && <div className="note">and {(d.lines ?? d.actions ?? []).length - 6} more</div>}
        </div>); })}
    </div>
  );
}

// ---------------- Present
function Present({ deck, start, close }: { deck: Deck; start: number; close: (i: number) => void }) {
  const shown = deck.slides.map((s, i) => ({ s, i })).filter((x) => !x.s.skip);
  const [k, setK] = useState(Math.max(0, shown.findIndex((x) => x.i >= start)));
  const [t0] = useState(() => Date.now()); const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); setK((x) => Math.min(shown.length - 1, x + 1)); }
      if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); setK((x) => Math.max(0, x - 1)); }
      if (e.key === "Escape") close(shown[k]?.i ?? start);
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [k, shown, close, start]);
  const cur = shown[k], next = shown[k + 1];
  const sec = Math.floor((now - t0) / 1000);
  if (!cur) return null;
  return (
    <div className="pres on" role="dialog" aria-label="Presenting" style={themeVars(deck)}>
      <div className="pm"><div className="canvas"><SlideView deck={deck} index={cur.i} /></div>
        <div style={{ display: "flex", gap: 8 }}><button onClick={() => setK((x) => Math.max(0, x - 1))}>Back</button><button onClick={() => setK((x) => Math.min(shown.length - 1, x + 1))}>Next</button>
          <button onClick={() => document.documentElement.requestFullscreen?.()}>Full screen</button><span style={{ flex: 1 }} /><button onClick={() => close(cur.i)}>Stop presenting</button></div></div>
      <aside><div className="clk">{String(Math.floor(sec / 60)).padStart(2, "0")}:{String(sec % 60).padStart(2, "0")}</div>
        <div>Slide {k + 1} of {shown.length}</div>
        {next && <><div className="note" style={{ color: "#fff9" }}>Next</div><div className="canvas"><SlideView deck={deck} index={next.i} /></div></>}
        <div className="pn">{cur.s.notes || "No speaker notes on this slide."}</div></aside>
    </div>
  );
}

// ---------------- Chat
const CHAT_IDEAS = ["Build a 9-slide deck for cardiologists from the evidence", "Make slide 3 a chart", "Shorten every slide for a patient audience",
  "Check the deck and fix what you can", "Use the clinical blue palette and Vancouver references"];

function ChatPanel({ deckId, deck, change, initial, mp, go }: { deckId: string; deck: Deck; change: (n: Deck | ((d: Deck) => Deck)) => void; initial: C.Line[]; mp: MP; go: (i: number) => void }) {
  const [lines, setLines] = useState<C.Line[]>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [before, setBefore] = useState<Deck | null>(null);
  const deckRef = useRef(deck); deckRef.current = deck;
  const stop = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [lines, busy]);

  async function send(msg: string) {
    if (!msg.trim() || busy) return;
    setBusy(true); setErr(""); stop.current = false;
    const snapshot = structuredClone(deckRef.current);
    let changed = false;
    setLines((l) => [...l, { role: "user", text: msg.trim(), at: new Date().toISOString() }]); setText("");
    const model = mp.pick.agent ?? "";
    let r = await C.chatSend(deckId, msg, deckRef.current, model);
    for (let n = 0; n < 20; n++) {
      if (!r.ok) { setErr(r.error); break; }
      setLines(r.display);
      if (r.deck) {
        const next = ensureIds(r.deck); changed = true;
        change(next); deckRef.current = next;
      }
      if (r.done || stop.current) break;
      r = await C.chatStep(deckId, deckRef.current, model);
    }
    if (changed) setBefore(snapshot);
    setBusy(false);
  }

  const last = lines[lines.length - 1];
  return (
    <div className="cpanel">
      <h5 style={{ marginTop: 6 }}>Build and edit with Claude</h5>
      <div className="chatlog" aria-live="polite">
        {!lines.length && <div className="tip">Tell Claude what you need. It can save the brief, search the libraries, screen sources, extract findings and write or change slides.
          Every number is checked against its source, and the deck stays a draft until MLR approval.</div>}
        {lines.map((l, i) => l.role === "step" || l.role === "error"
          ? <div key={i} className={"cstep" + (l.role === "error" ? " bad" : "")}>{l.role === "error" ? "⚠ " : "✓ "}{l.text}</div>
          : <div key={i} className={"cmsg " + (l.role === "user" ? "mine" : "ai")}>
              <div style={{ whiteSpace: "pre-wrap" }}>{l.text}</div>
              {l.role === "question" && l === last && !busy && !!l.options?.length && <div className="wrapb" style={{ marginTop: 8 }}>{l.options.map((o) => <button key={o} className="sm" onClick={() => send(o)}>{o}</button>)}</div>}
            </div>)}
        {busy && <div className="cstep">Working… <button className="sm" style={{ minHeight: 24, padding: "0 8px" }} onClick={() => { stop.current = true; }}>Stop after this step</button></div>}
        {err && <div className="cstep bad" role="alert">⚠ {err}</div>}
        <div ref={end} />
      </div>
      {before && !busy && <div className="wrapb" style={{ margin: "6px 0" }}>
        <button className="sm" onClick={() => { change(before); setBefore(null); }}>Undo the chat&apos;s last changes</button>
        <button className="sm" onClick={() => go(0)}>Go to slide 1</button>
      </div>}
      <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea aria-label="Message to Claude" value={text} disabled={busy} rows={3} placeholder="For example: build a 9-slide deck for cardiologists in India"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} />
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
          <button className="pri sm" disabled={busy || !text.trim()}>Send</button>
          {!!lines.length && !busy && <button type="button" className="sm" onClick={async () => { if (confirm("Clear this deck's chat for everyone? The slides stay as they are.")) { await C.chatClear(deckId); setLines([]); setBefore(null); } }}>Clear chat</button>}
        </div>
      </form>
      <Pick mp={mp} task="agent" disabled={busy} />
      {!lines.length && <><h5>Try</h5><div className="wrapb">{CHAT_IDEAS.map((x) => <button key={x} className="sm" onClick={() => setText(x)} style={{ textAlign: "left" }}>{x}</button>)}</div></>}
    </div>
  );
}
