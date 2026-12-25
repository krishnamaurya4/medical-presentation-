import "server-only";
import { supabaseServer } from "./supabase/server";

/** A two-minute link the engine can read a stored file from. Row-level security decides whether this user may read it. */
export async function signedUrl(path: string, seconds = 120): Promise<string> {
  const sb = await supabaseServer();
  const { data, error } = await sb.storage.from("files").createSignedUrl(path, seconds);
  if (error || !data) throw new Error(`The file couldn't be opened: ${error?.message ?? "not found"}`);
  return data.signedUrl;
}
