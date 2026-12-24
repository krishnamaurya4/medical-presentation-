"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

export async function createProject(fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create projects.");
  const sb = await supabaseServer();
  const name = String(fd.get("name") ?? "").trim();
  if (name.length < 3) throw new Error("Give the project a name.");
  const { data, error } = await sb.from("projects").insert({
    org_id: c.org.id, name, industry: String(fd.get("industry") ?? "Pharma"), study: String(fd.get("study") ?? ""),
    team: String(fd.get("team") ?? ""), folder_id: (fd.get("folder") as string) || null,
    brief: { objective: "", audience: "", country: "India", cutoff: new Date().toISOString().slice(0, 10), approved: "" },
  }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/p/${data.id}/brief`);
}

export async function createFolder(fd: FormData) {
  const c = await getCtx();
  if (!c.can("create")) throw new Error("Your role can't create folders.");
  const sb = await supabaseServer();
  await sb.from("folders").insert({ org_id: c.org.id, name: String(fd.get("name") ?? "").trim() || "New folder", parent_id: (fd.get("parent") as string) || null });
  revalidatePath("/projects");
}
