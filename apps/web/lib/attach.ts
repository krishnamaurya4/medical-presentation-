import "server-only";
import { engine } from "./engine";
import { signedUrl } from "./files";
import { supabaseServer } from "./supabase/server";

export type Attached = { key: string; name: string; kind: string; pages: number | null; chars: number; scanned: number; path?: string };
type Read = { kind: string; text: string; pages: number | null; title: string; doi: string; scanned_pages?: number[] };

/** Reads a stored file and adds it to the project as an included source the agents can cite. */
export async function addFileToProject(projectId: string, path: string, name: string): Promise<Attached> {
  const r = await engine<Read>("/file/read_url", { url: await signedUrl(path), name });
  const text = (r.text ?? "").trim();
  if (!text) throw new Error(`${name} has no readable text${r.scanned_pages?.length ? " (it looks like a scan)" : ""}.`);
  const id8 = path.split("/").pop()!.slice(0, 8);
  const key = `upload:${id8}`;
  const sb = await supabaseServer();
  const data = { source: "upload", source_id: id8, title: (r.title || name.replace(/\.[a-z0-9]+$/i, "")).slice(0, 300), journal: "Uploaded document",
    year: new Date().getFullYear(), abstract: text.slice(0, 20000), doi: r.doi || "", publication_types: ["Uploaded document"],
    extra: { file_path: path, file_name: name, pages: r.pages, chars: text.length } };
  const { error } = await sb.from("records").upsert({ project_id: projectId, key, data, screen: "include", screen_reason: "Attached in the chat", access: "free_full_text" }, { onConflict: "project_id,key" });
  if (error) throw new Error(error.message);
  return { key, name, kind: r.kind, pages: r.pages, chars: text.length, scanned: r.scanned_pages?.length ?? 0, path };
}
