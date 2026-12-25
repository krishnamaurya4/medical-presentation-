import { NextResponse, type NextRequest } from "next/server";
import type { Deck } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { buildReferences } from "@/lib/refs";
import { signedUrl } from "@/lib/files";
import { supabaseServer } from "@/lib/supabase/server";

/** Builds the file in the engine. Row-level security decides whether this user can read the deck at all. */
export const maxDuration = 120;

export async function GET(req: NextRequest, { params }: { params: Promise<{ deck: string }> }) {
  const { deck } = await params;
  const fmt = req.nextUrl.searchParams.get("fmt") === "pdf" ? "pdf" : "pptx";
  const c = await getCtx();
  if (!c.can("export")) return NextResponse.json({ error: "Your role can't export." }, { status: 403 });
  const sb = await supabaseServer();
  const { data: d } = await sb.from("decks").select("id,spec,version,project_id,projects(name)").eq("id", deck).maybeSingle();
  if (!d) return NextResponse.json({ error: "Deck not found" }, { status: 404 });
  const [{ data: mlr }, { data: saved }] = await Promise.all([
    sb.from("approvals").select("id").eq("deck_id", deck).eq("step", "mlr").eq("decision", "approved").eq("version", d.version).limit(1),
    sb.from("deck_versions").select("spec").eq("deck_id", deck).eq("version", d.version).maybeSingle(),
  ]);
  // Unmarked only when MLR approved this exact version and nothing has changed since.
  const approved = !!mlr?.length && !!saved && JSON.stringify(saved.spec) === JSON.stringify(d.spec);
  const base = d.spec as Deck;
  let refs: Deck["references"] = base.references ?? {};
  try { refs = await buildReferences(d.project_id, base); } catch { /* keep the stored references if the engine can't format them */ }
  const spec: Deck = { ...base, references: refs, draft: !approved };
  // On the company's own PowerPoint template, slides are built on its layouts so its master, logo and footer stay.
  const tpl = (base as Deck & { template?: { kind: string; id?: string } }).template;
  let templateUrl = "";
  if (tpl?.kind === "own" && tpl.id) {
    const { data: t } = await sb.from("deck_templates").select("file_path").eq("id", tpl.id).maybeSingle();
    if (t) templateUrl = await signedUrl(t.file_path, 300);
  }
  const r = await fetch(`${process.env.ENGINE_URL?.trim().replace(/\/$/, "")}/export/${fmt}${templateUrl ? "_t" : ""}`, {
    method: "POST", headers: { "content-type": "application/json", "x-service-token": (process.env.ENGINE_TOKEN ?? "").trim().replace(/^["']|["']$/g, "") },
    body: JSON.stringify(templateUrl ? { deck: spec, template_url: templateUrl } : spec), cache: "no-store",
  });
  if (!r.ok) return NextResponse.json({ error: (await r.json().catch(() => ({}))).detail ?? "Export failed" }, { status: 502 });
  await sb.rpc("log_audit", { p_org: c.org.id, p_action: `export.${fmt}`, p_target: deck, p_detail: { version: d.version, draft: spec.draft } });
  const name = `${String((d.projects as unknown as { name: string })?.name ?? "deck").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_")}_v${d.version}.${fmt}`;
  return new NextResponse(r.body, {
    headers: {
      "content-type": fmt === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
