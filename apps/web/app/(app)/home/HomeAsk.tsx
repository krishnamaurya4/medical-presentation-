"use client";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { supabaseBrowser } from "@/lib/supabase/client";

type Opt = { value: string; label: string; group: string };
type F = { path: string; name: string; size: number };
const EXTS = ["pdf", "docx", "pptx", "txt", "md", "csv"];

function Start({ uploading }: { uploading: boolean }) {
  const { pending } = useFormStatus();
  return <button className="pri" disabled={pending || uploading}>{pending ? "Reading your files…" : uploading ? "Uploading…" : "Start"}</button>;
}

/** The Home ask box: describe the deck, attach files or a folder, and pick a template or let the chat ask. */
export function HomeAsk({ orgId, action, templates }: { orgId: string; action: (fd: FormData) => void; templates: Opt[] }) {
  const [files, setFiles] = useState<F[]>([]);
  const [up, setUp] = useState("");
  const [err, setErr] = useState("");
  const fileIn = useRef<HTMLInputElement>(null);
  const dirIn = useRef<HTMLInputElement>(null);
  async function add(list: FileList | null) {
    setErr("");
    const fs = [...(list ?? [])].filter((f) => EXTS.includes((f.name.split(".").pop() ?? "").toLowerCase()));
    if (!fs.length) { setErr("Attach PDF, Word (.docx), PowerPoint (.pptx) or text files."); return; }
    if (files.length + fs.length > 30) { setErr("Attach up to 30 files."); return; }
    for (const [i, f] of fs.entries()) {
      if (f.size > 50 * 1024 * 1024) { setErr(`${f.name} is over 50 MB, so it was skipped.`); continue; }
      setUp(`Uploading ${f.name}${fs.length > 1 ? ` (${i + 1} of ${fs.length})` : ""}…`);
      const path = `${orgId}/home/${crypto.randomUUID()}.${(f.name.split(".").pop() ?? "").toLowerCase()}`;
      const { error } = await supabaseBrowser().storage.from("files").upload(path, f, { contentType: f.type || undefined });
      if (error) { setErr(`${f.name}: ${error.message}`); continue; }
      setFiles((x) => [...x, { path, name: f.name, size: f.size }]);
    }
    setUp("");
    if (fileIn.current) fileIn.current.value = ""; if (dirIn.current) dirIn.current.value = "";
  }
  const groups = [...new Set(templates.map((t) => t.group))];
  return (
    <form action={action} className="ask" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <textarea name="text" required minLength={10} rows={4} aria-label="Describe the deck" placeholder="For example: a 9-slide scientific exchange deck on dapagliflozin in heart failure for cardiologists in India, with safety and references" />
      {files.map((f) => <input key={f.path} type="hidden" name="file" value={`${f.path}|${f.name}`} />)}
      {(files.length > 0 || up || err) && <div className="chips" style={{ marginTop: 6 }}>
        {files.map((f) => <span key={f.path} className="achip"><span className="alabel">{f.name}</span><span className="note">{Math.max(1, Math.round(f.size / 1024))} KB</span>
          <button type="button" className="ax" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.path !== f.path))}>×</button></span>)}
        {up && <span className="note" role="status">{up}</span>}{err && <span className="err" role="alert">{err}</span>}
      </div>}
      <div className="askrow">
        <input ref={fileIn} type="file" multiple hidden accept=".pdf,.docx,.pptx,.txt,.md,.csv" onChange={(e) => add(e.target.files)} />
        <input ref={dirIn} type="file" multiple hidden onChange={(e) => add(e.target.files)} {...{ webkitdirectory: "" }} />
        <button type="button" className="sm" onClick={() => fileIn.current?.click()} title="PDF, Word, PowerPoint or text">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style={{ marginRight: 6, verticalAlign: -3 }}><path d="M21 12l-8.5 8.5a5 5 0 01-7-7L14 5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>Attach files</button>
        <button type="button" className="sm" onClick={() => dirIn.current?.click()}>Folder</button>
        <select name="template" aria-label="Template" defaultValue="" className="tplsel">
          <option value="">Template: ask me in the chat</option>
          {groups.map((g) => <optgroup key={g} label={g}>{templates.filter((t) => t.group === g).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</optgroup>)}
        </select>
      </div>
      <div className="askrow">
        <input type="text" name="audience" placeholder="Audience (optional)" aria-label="Audience" />
        <input type="text" name="country" placeholder="Country (optional)" aria-label="Country" />
        <input type="number" name="slides" min={4} max={20} placeholder="Slides" aria-label="Number of slides" />
        <select name="industry" aria-label="Industry"><option>Pharma</option><option>CME</option><option>Hospital</option><option>CRO</option></select>
        <Start uploading={!!up} />
      </div>
      <p className="note" style={{ margin: "8px 2px 0", textAlign: "left" }}>You can also drop files here. They become cited sources in the project.</p>
    </form>
  );
}
