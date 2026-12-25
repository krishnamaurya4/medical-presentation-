"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import * as K from "@/app/(app)/p/[id]/chat/actions";
import { supabaseBrowser } from "@/lib/supabase/client";

export type Chip = { key: string; label: string; note: string; kind: "file" | "library"; path?: string; name?: string; template?: boolean };
const EXTS = ["pdf", "docx", "pptx", "txt", "md", "csv"];
const KIND: Record<string, string> = { claim: "Approved claim", reference: "Reference", document: "Document", brand_rule: "Brand rule", note: "Note" };

/** The chat's attach menu: files or a whole folder from the computer, items from the knowledge library, or a template. */
export function ChatAttach({ orgId, projectId, disabled, onAdd }: { orgId: string; projectId: string; disabled: boolean; onAdd: (c: Chip[]) => void }) {
  const [open, setOpen] = useState<"" | "menu" | "library">("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<K.LibPick[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(""); };
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => { folder.current?.setAttribute("webkitdirectory", ""); }, []);

  async function upload(list: FileList | null) {
    setOpen(""); setErr("");
    const fs = [...(list ?? [])].filter((f) => EXTS.includes((f.name.split(".").pop() ?? "").toLowerCase()));
    if (!fs.length) { setErr("Attach PDF, Word (.docx), PowerPoint (.pptx) or text files."); return; }
    if (fs.length > 30) { setErr("Attach up to 30 files at a time."); return; }
    const out: Chip[] = [];
    for (const [i, f] of fs.entries()) {
      if (f.size > 50 * 1024 * 1024) { setErr(`${f.name} is over 50 MB, so it was skipped.`); continue; }
      setBusy(`Reading ${f.name}${fs.length > 1 ? ` (${i + 1} of ${fs.length})` : ""}…`);
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      const path = `${orgId}/projects/${projectId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabaseBrowser().storage.from("files").upload(path, f, { contentType: f.type || undefined });
      if (error) { setErr(`${f.name}: upload failed (${error.message}).`); continue; }
      const r = await K.attachFile(projectId, path, f.name);
      if (!r.ok) { setErr(r.error); continue; }
      out.push({ key: r.data.key, kind: "file", label: f.name, path, name: f.name, template: ext === "pptx",
        note: `${r.data.pages ? `${r.data.pages} ${r.data.kind === "pptx" ? "slides" : "pages"}, ` : ""}${Math.round(r.data.chars / 1000)}k characters${r.data.scanned ? `, ${r.data.scanned} scanned pages without text` : ""}` });
    }
    setBusy("");
    if (out.length) onAdd(out);
    if (files.current) files.current.value = ""; if (folder.current) folder.current.value = "";
  }
  async function find() { setBusy("Searching the library…"); const r = await K.libraryItems(q); setBusy(""); if (r.ok) setItems(r.data); else setErr(r.error); }
  async function addPicked() {
    setBusy("Adding to the project…");
    const r = await K.attachLibrary(projectId, [...pick]); setBusy("");
    if (!r.ok) { setErr(r.error); return; }
    onAdd(r.data.map((x) => ({ key: x.key, kind: "library", label: x.title, note: KIND[x.kind] ?? x.kind })));
    setPick(new Set()); setOpen("");
  }
  return (
    <div className="cattach" ref={box}>
      <button type="button" className="sm cplus" disabled={disabled || !!busy} aria-label="Attach" aria-expanded={!!open} onClick={() => { setOpen(open ? "" : "menu"); setErr(""); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
      <input ref={files} type="file" multiple hidden accept=".pdf,.docx,.pptx,.txt,.md,.csv" onChange={(e) => upload(e.target.files)} />
      <input ref={folder} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
      {open === "menu" && (
        <div className="pmpop up" role="menu">
          <button type="button" role="menuitem" onClick={() => files.current?.click()}><b>Upload files</b><span className="note">PDF, Word, PowerPoint or text, up to 50 MB each</span></button>
          <button type="button" role="menuitem" onClick={() => folder.current?.click()}><b>Upload a folder</b><span className="note">Every PDF, Word, PowerPoint and text file in it, up to 30</span></button>
          <button type="button" role="menuitem" onClick={() => { setOpen("library"); if (!items) find(); }}><b>Add from the knowledge library</b><span className="note">Approved claims, references, documents, brand rules</span></button>
          <Link role="menuitem" className="pmlink" href={`/p/${projectId}/template`}><b>Choose a template</b><span className="note">Ready-made or your own PowerPoint</span></Link>
        </div>)}
      {open === "library" && (
        <div className="pmpop up libpick" role="dialog" aria-label="Add from the knowledge library">
          <div className="wrapb"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); find(); } }} placeholder="Search approved items" style={{ flex: 1 }} /><button type="button" className="sm" onClick={find}>Search</button></div>
          <div className="libscroll">
            {items && !items.length && <p className="note">Nothing approved matches. <Link href="/knowledge">Open the library</Link></p>}
            {items?.map((x) => <label key={x.id} className="tog libitem"><input type="checkbox" checked={pick.has(x.id)} onChange={(e) => { const s = new Set(pick); if (e.target.checked) s.add(x.id); else s.delete(x.id); setPick(s); }} />
              <span><span className="chip t">{KIND[x.kind] ?? x.kind}</span> {x.title}{x.approval_code ? <span className="note"> · {x.approval_code}</span> : null}</span></label>)}
          </div>
          <div className="wrapb"><button type="button" className="sm pri" disabled={!pick.size || !!busy} onClick={addPicked}>Add {pick.size || ""} to the chat</button><button type="button" className="sm" onClick={() => setOpen("")}>Cancel</button></div>
        </div>)}
      {busy && <span className="note cbusy" role="status">{busy}</span>}
      {err && <span className="err cbusy" role="alert">{err}</span>}
    </div>
  );
}

/** Attached items above the message box. A PowerPoint can also become the project's template. */
export function Chips({ chips, projectId, onRemove, onTemplate }: { chips: Chip[]; projectId: string; onRemove: (k: string) => void; onTemplate: (m: string) => void }) {
  const [busy, setBusy] = useState("");
  if (!chips.length) return null;
  return (
    <div className="chips">{chips.map((c) => (
      <span key={c.key} className="achip" title={c.note}>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">{c.kind === "file" ? <path d="M6 2h9l5 5v15H6zM14 2v6h6" fill="none" stroke="currentColor" strokeWidth="2" /> : <path d="M4 4h7v16H4zM13 4h7v16h-7z" fill="none" stroke="currentColor" strokeWidth="2" />}</svg>
        <span className="alabel">{c.label}</span><span className="note">{c.note}</span>
        {c.template && c.path && <button type="button" className="sm" disabled={!!busy} onClick={async () => { setBusy(c.key); const r = await K.attachAsTemplate(projectId, c.path!, c.name ?? c.label); setBusy(""); onTemplate(r.ok ? `Using ${r.data.name} as this project's template.` : r.error); }}>{busy === c.key ? "Reading…" : "Use as my template"}</button>}
        <button type="button" className="ax" aria-label={`Remove ${c.label}`} onClick={() => onRemove(c.key)}>×</button>
      </span>))}</div>
  );
}

