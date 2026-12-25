"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteProject, duplicateProject, renameProject, setStatus, updateProject } from "@/app/(app)/projects/actions";

type P = { id: string; name: string; industry: string; study: string; team: string; status: string; folder_id: string | null };
const STATUSES = ["Draft", "Research", "Writing", "Medical review", "MLR review", "Approved"];

/** One menu for a project, wherever it shows: rename, edit details, duplicate, archive, delete. */
export function ProjectMenu({ p, folders = [], canCreate, canEdit, after = "stay", compact = false }: {
  p: P; folders?: { id: string; name: string }[]; canCreate: boolean; canEdit: boolean; after?: "stay" | "projects"; compact?: boolean;
}) {
  const r = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"" | "rename" | "edit" | "delete">("");
  const [err, setErr] = useState("");
  const [typed, setTyped] = useState("");
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); } };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setMode(""); } };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, []);
  const run = (f: () => Promise<{ ok: boolean; error?: string; id?: string }>, done?: (x: { id?: string }) => void) => start(async () => {
    setErr(""); const x = await f();
    if (!x.ok) { setErr(x.error ?? "That didn't work."); return; }
    setMode(""); setOpen(false); done?.(x); r.refresh();
  });
  if (!canEdit && !canCreate) return null;
  return (
    <div className="pmenu" ref={box} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={"pmbtn" + (compact ? " sm" : "")} aria-label={`Options for ${p.name}`} aria-expanded={open} onClick={(e) => { e.preventDefault(); setOpen(!open); setMode(""); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor" /><circle cx="12" cy="12" r="2" fill="currentColor" /><circle cx="19" cy="12" r="2" fill="currentColor" /></svg>
      </button>
      {open && (
        <div className="pmpop" role="menu" onClick={(e) => e.preventDefault()}>
          {!mode && <>
            {canEdit && <button type="button" role="menuitem" onClick={() => setMode("rename")}>Rename</button>}
            {canEdit && <button type="button" role="menuitem" onClick={() => setMode("edit")}>Edit details</button>}
            {canCreate && <button type="button" role="menuitem" disabled={pending} onClick={() => run(() => duplicateProject(p.id), (x) => x.id && r.push(`/p/${x.id}/chat`))}>{pending ? "Copying…" : "Duplicate"}</button>}
            {canEdit && <button type="button" role="menuitem" disabled={pending} onClick={() => run(() => setStatus(p.id, p.status === "Archived" ? "Draft" : "Archived"))}>{p.status === "Archived" ? "Restore from archive" : "Archive"}</button>}
            {canCreate && canEdit && <button type="button" role="menuitem" className="danger" onClick={() => setMode("delete")}>Delete…</button>}
          </>}
          {mode === "rename" && (
            <form onSubmit={(e) => { e.preventDefault(); const n = String(new FormData(e.currentTarget).get("name") ?? ""); run(() => renameProject(p.id, n)); }}>
              <label className="f">Project name<input type="text" name="name" defaultValue={p.name} autoFocus required minLength={2} maxLength={140} /></label>
              <div className="wrapb" style={{ marginTop: 8 }}><button className="sm pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button><button type="button" className="sm" onClick={() => setMode("")}>Cancel</button></div>
            </form>)}
          {mode === "edit" && (
            <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); run(() => updateProject(p.id, fd)); }} style={{ display: "grid", gap: 8 }}>
              <label className="f">Name<input type="text" name="name" defaultValue={p.name} required minLength={2} maxLength={140} /></label>
              <label className="f">Industry<select name="industry" defaultValue={p.industry}>{["Pharma", "CRO", "CME", "Hospital"].map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="f">Study or product<input type="text" name="study" defaultValue={p.study} /></label>
              <label className="f">Team<input type="text" name="team" defaultValue={p.team} /></label>
              <label className="f">Stage<select name="status" defaultValue={p.status}>{[...STATUSES, "Archived"].map((x) => <option key={x}>{x}</option>)}</select></label>
              {folders.length > 0 && <label className="f">Folder<select name="folder" defaultValue={p.folder_id ?? ""}><option value="">None</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
              <div className="wrapb"><button className="sm pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button><button type="button" className="sm" onClick={() => setMode("")}>Cancel</button></div>
            </form>)}
          {mode === "delete" && (
            <form onSubmit={(e) => { e.preventDefault(); run(() => deleteProject(p.id, typed), () => after === "projects" && r.push("/projects")); }}>
              <p style={{ margin: "0 0 6px", fontSize: 14 }}>This deletes the project with its brief, sources, evidence, slides, versions, approvals and chat. It can&apos;t be undone.</p>
              <label className="f">Type <b>{p.name}</b> to confirm<input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></label>
              <div className="wrapb" style={{ marginTop: 8 }}><button className="sm danger" disabled={pending || typed.trim() !== p.name.trim()}>{pending ? "Deleting…" : "Delete for good"}</button><button type="button" className="sm" onClick={() => setMode("")}>Cancel</button></div>
            </form>)}
          {err && <p className="err" role="alert" style={{ margin: "8px 0 0" }}>{err}</p>}
        </div>
      )}
    </div>
  );
}

/** The project title in the header: click the pencil to rename in place. */
export function ProjectTitle({ id, name, canEdit }: { id: string; name: string; canEdit: boolean }) {
  const r = useRouter();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(name);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => setV(name), [name]);
  const save = () => start(async () => {
    if (v.trim() === name) { setEdit(false); return; }
    const x = await renameProject(id, v); if (!x.ok) { setErr(x.error ?? ""); return; }
    setErr(""); setEdit(false); r.refresh();
  });
  if (!edit) return <h2 className="ptitle">{name}{canEdit && <button type="button" className="pencil" aria-label="Rename project" title="Rename" onClick={() => setEdit(true)}>
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg></button>}</h2>;
  return (
    <form className="ptitle-edit" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input type="text" value={v} onChange={(e) => setV(e.target.value)} autoFocus aria-label="Project name" maxLength={140} onKeyDown={(e) => { if (e.key === "Escape") { setV(name); setEdit(false); } }} />
      <button className="sm pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button><button type="button" className="sm" onClick={() => { setV(name); setEdit(false); }}>Cancel</button>
      {err && <span className="err">{err}</span>}
    </form>
  );
}
