"use client";
import { useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * Uploads a file straight from the browser to the organisation's private storage folder, then puts its path in a
 * hidden field and submits the form. Large files never pass through the web server, so there's no size cap there.
 */
export function FileUpload({ orgId, folder, accept, name = "path", maxMb = 50, label, exts, autoSubmit = true }: {
  orgId: string; folder: string; accept: string; name?: string; maxMb?: number; label: string; exts: string[]; autoSubmit?: boolean;
}) {
  const [state, setState] = useState<"" | "uploading" | "done">("");
  const [err, setErr] = useState("");
  const [file, setFile] = useState("");
  const hidden = useRef<HTMLInputElement>(null);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name={name} ref={hidden} />
      <input type="hidden" name={name + "_name"} value={file} readOnly />
      <label className="f">{label}
        <input type="file" accept={accept} disabled={state === "uploading"} onChange={async (e) => {
          const f = e.target.files?.[0]; setErr(""); if (!f) return;
          const ext = (f.name.split(".").pop() ?? "").toLowerCase();
          if (!exts.includes(ext)) { setErr(`Choose a ${exts.map((x) => "." + x).join(" or ")} file.`); return; }
          if (f.size > maxMb * 1024 * 1024) { setErr(`That file is over ${maxMb} MB.`); return; }
          setState("uploading");
          const path = `${orgId}/${folder}/${crypto.randomUUID()}.${ext}`;
          const { error } = await supabaseBrowser().storage.from("files").upload(path, f, { contentType: f.type || undefined, upsert: false });
          if (error) { setState(""); setErr(`Upload failed: ${error.message}`); return; }
          if (hidden.current) hidden.current.value = path;
          setFile(f.name); setState("done");
          if (autoSubmit) e.target.form?.requestSubmit();
        }} /></label>
      {state === "uploading" && <span className="note" role="status">Uploading…</span>}
      {state === "done" && <span className="note" role="status">{autoSubmit ? `Uploaded ${file}. Reading it now…` : `Uploaded ${file}.`}</span>}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
