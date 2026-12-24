import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";

/** Builds the file in the engine. Row-level security decides whether this user can read the deck at all. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ deck: string }> }) {
  const { deck } = await params;
  const fmt = req.nextUrl.searchParams.get("fmt") === "pdf" ? "pdf" : "pptx";
  const c = await getCtx();
  if (!c.can("export")) return NextResponse.json({ error: "Your role can't export." }, { status: 403 });
  const sb = await supabaseServer();
  const { data: d } = await sb.from("decks").select("id,spec,version,project_id,projects(name)").eq("id", deck).maybeSingle();
  if (!d) return NextResponse.json({ error: "Deck not found" }, { status: 404 });
  const { data: mlr } = await sb.from("approvals").select("id").eq("deck_id", deck).eq("step", "mlr").eq("decision", "approved").eq("version", d.version).limit(1);
  const spec = { ...(d.spec as object), draft: !(mlr && mlr.length) };
  const r = await fetch(`${process.env.ENGINE_URL?.replace(/\/$/, "")}/export/${fmt}`, {
    method: "POST", headers: { "content-type": "application/json", "x-service-token": process.env.ENGINE_TOKEN ?? "" }, body: JSON.stringify(spec), cache: "no-store",
  });
  if (!r.ok) return NextResponse.json({ error: (await r.json().catch(() => ({}))).detail ?? "Export failed" }, { status: 502 });
  await sb.from("audit_log").insert({ org_id: c.org.id, actor: c.userId, action: `export.${fmt}`, target: deck, detail: { version: d.version, draft: spec.draft } });
  const name = `${String((d.projects as unknown as { name: string })?.name ?? "deck").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_")}_v${d.version}.${fmt}`;
  return new NextResponse(r.body, {
    headers: {
      "content-type": fmt === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
