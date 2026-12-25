import { FileUpload } from "@/components/FileUpload";
import { Submit } from "@/components/Submit";
import { SlideView } from "@/components/SlideView";
import { FONTS, PALETTES, type Deck, type Theme } from "@/lib/deck";
import { getCtx } from "@/lib/org";
import { supabaseServer } from "@/lib/supabase/server";
import { GROUPS, TEMPLATES, sampleDeck, type Tpl } from "@/lib/templates";
import { TemplatePreview } from "@/components/TemplatePreview";
import { addOwn, chooseTemplate, removeOwn, renameOwn, startWithTemplate, type Analysis, type Choice } from "@/app/(app)/p/[id]/template/actions";

function themeOf(t: Tpl): Theme {
  const p = PALETTES.find((x) => x[0] === t.palette) ?? PALETTES[0], f = FONTS.find((x) => x[0] === t.fonts) ?? FONTS[0];
  return { main: p[1], dark: p[2], accent: p[3], light: "#f6f2ec", ink: "#13201f", heading_font: f[1], body_font: f[2] };
}
const sample = (name: string, theme: Theme, plan: string[]): Deck => ({ title: name, client: "", theme, draft: false, slides: [
  { layout: "cover", kicker: name, title: plan[1] ?? name, subtitle: "", background: "dark" },
  { layout: "content", kicker: name, title: plan[2] ?? "Key point", blocks: [{ type: "info", kind: "tiles", items: plan.slice(3, 6).map((t) => ({ t: t.replace(/\s*\(.*\)$/, ""), icon: "check" })) }] },
] });

const OWN_PLAN = ["Cover", "Section break", "Key results (chart)", "Study design (steps)", "Comparison (table)", "Summary (stat cards)", "References"];

/** Step 0: pick a ready-made template for the kind of deck, or use the company's own PowerPoint template. */
export async function TemplateGallery({ id, sp }: { id: string; sp: { ok?: string; err?: string; added?: string; g?: string } }) {
  const { ok, err, added, g } = sp;
  const c = await getCtx();
  const sb = await supabaseServer();
  const [{ data: p }, { data: own }] = await Promise.all([
    id ? sb.from("projects").select("brief").eq("id", id).single() : Promise.resolve({ data: null }),
    sb.from("deck_templates").select("id,name,analysis,created_at,created_by").eq("org_id", c.org.id).order("created_at", { ascending: false }),
  ]);
  const cur = id ? ((p?.brief ?? {}) as { template?: Choice }).template : undefined;
  const base = id ? `/p/${id}/template` : "/templates";
  const group = g && GROUPS.includes(g) ? g : "";
  const shown = TEMPLATES.filter((t) => !group || t.group === group);
  const edit = c.can("edit");
  const useBuiltin = (t: Tpl, on: boolean) => id ? !on && <form action={chooseTemplate.bind(null, id, { kind: "builtin", key: t.key })}><Submit className="sm pri" disabled={!edit} busy="Applying…">Use this template</Submit></form>
    : <form action={startWithTemplate.bind(null, { kind: "builtin", key: t.key }, `New ${t.name} deck`)}><Submit className="sm pri" disabled={!c.can("create")} busy="Starting…">Start a project with it</Submit></form>;
  const useOwn = (tid: string, name: string, on: boolean) => id ? !on && <form action={chooseTemplate.bind(null, id, { kind: "own", id: tid })}><Submit className="sm pri" disabled={!edit} busy="Applying…">Use this</Submit></form>
    : <form action={startWithTemplate.bind(null, { kind: "own", id: tid }, `New ${name} deck`)}><Submit className="sm pri" disabled={!c.can("create")} busy="Starting…">Start a project with it</Submit></form>;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {ok && <div className="box" role="status" style={{ borderLeft: "4px solid var(--good)", margin: 0 }}>{ok}</div>}
      {err && <div className="box" role="alert" style={{ borderLeft: "4px solid var(--coral)", margin: 0 }}>{err}</div>}
      {id && <div className="box" style={{ margin: 0 }}>
        <b>{cur ? <>This project uses: {cur.name}{cur.kind === "own" ? " (your own template)" : ""}</> : "No template chosen yet"}</b>
        <p className="note" style={{ margin: "4px 0 0" }}>{cur ? "The agents follow its slide plan and the slides take its look. You can change it at any time; changing it keeps your slides and restyles them." : "Use your own PowerPoint template, or pick a ready-made one for the kind of deck you need. If you skip this, the chat asks you before it writes the deck."}</p>
      </div>}

      <section className="box" style={{ margin: 0 }}>
        <h3 style={{ marginBottom: 4 }}>Your own templates</h3>
        <p className="note" style={{ marginTop: 0 }}>Upload your company&apos;s PowerPoint template (.pptx). We read its slide size, colours, fonts, logo, layouts and how its own slides are written, then write and export decks on its layouts, so your master, logo and footer stay.</p>
        {(own ?? []).map((t) => { const a = t.analysis as Analysis; const on = cur?.kind === "own" && cur.id === t.id; return (
          <div key={t.id} className={"tplown" + (added === t.id ? " new" : "")}>
            <div className="tplsw">{["main", "dark", "accent", "light"].map((k) => <span key={k} title={k} style={{ background: (a.theme as Record<string, string>)[k] }} />)}
              {a.logo && <img src={a.logo} alt="Logo found in the template" style={{ maxHeight: 28, maxWidth: 90, marginLeft: 8 }} />}</div>
            <div style={{ flex: 1, minWidth: 240 }}>
              <b>{t.name}</b>{on && <span className="chip g" style={{ marginLeft: 6 }}>In use</span>}
              <div className="note">{a.size[0]} x {a.size[1]} in · {a.fonts.heading || "default"} / {a.fonts.body || "default"} · cover: {a.use.cover?.name}, sections: {a.use.section?.name}, content: {a.use.content?.name}</div>
              {added === t.id && <div className="note" style={{ marginTop: 4 }}>
                Read {a.examples.slides} example slide{a.examples.slides === 1 ? "" : "s"}{a.examples.title_words ? `: titles average ${a.examples.title_words} words${a.examples.title_case ? `, in ${a.examples.title_case} case` : ""}` : ""}. {a.logo ? "A logo was found on the master." : "No logo picture was found on the master."}
                {a.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}</div>}
            </div>
            <div className="wrapb">
              <TemplatePreview deck={sampleDeck(t.name, OWN_PLAN, a.theme, c.org.name)} name={t.name} about="Your own PowerPoint template, with sample slides in its colours and fonts."
                own={{ fonts: `${a.fonts.heading || "default"} / ${a.fonts.body || "default"}`, size: `${a.size[0]} x ${a.size[1]} in`, layouts: `${a.use.cover?.name}, ${a.use.section?.name}, ${a.use.content?.name}`, logo: a.logo, titles: a.examples.titles ?? [], warnings: a.warnings ?? [] }}>{useOwn(t.id, t.name, on)}</TemplatePreview>
              {useOwn(t.id, t.name, on)}
              {edit && <details className="fedit" style={{ margin: 0 }}><summary>Rename</summary>
                <form action={renameOwn.bind(null, id, t.id)} className="wrapb" style={{ marginTop: 6 }}><input type="text" name="name" defaultValue={t.name} aria-label="Template name" /><Submit className="sm" busy="Saving…">Save</Submit></form></details>}
              {(t.created_by === c.userId || c.can("templates")) && <form action={removeOwn.bind(null, id, t.id)}><Submit className="sm danger" busy="Removing…" confirm={`Delete the template "${t.name}"? Projects using it go back to the standard look.`}>Delete</Submit></form>}
            </div>
          </div>); })}
        {edit && <form action={addOwn.bind(null, id)} className="kbform" style={{ marginTop: 10 }}>
          <label className="f">Name<input type="text" name="name" placeholder="For example: Acme corporate 2026" /></label>
          <FileUpload orgId={c.org.id} folder="templates" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" exts={["pptx"]} label="PowerPoint template (.pptx), up to 50 MB" />
        </form>}
      </section>

      <section>
        <h3 style={{ margin: "0 0 4px" }}>Ready-made templates</h3>
        <p className="note" style={{ margin: "0 0 10px" }}>Each one sets the slide plan the agents follow, the rules for that kind of deck, and a look you can change later.</p>
        <div className="wrapb" style={{ marginBottom: 10 }}>
          <a className={"chip" + (!group ? " t" : "")} href={base}>All {TEMPLATES.length}</a>
          {GROUPS.map((x) => <a key={x} className={"chip" + (group === x ? " t" : "")} href={`${base}?g=${encodeURIComponent(x)}`}>{x} {TEMPLATES.filter((t) => t.group === x).length}</a>)}
        </div>
        <div className="tplgrid">
          {shown.map((t) => { const th = themeOf(t); const d = sample(t.name, th, ["", t.name, ...t.plan.slice(1)]); const on = cur?.kind === "builtin" && cur.key === t.key; return (
            <div key={t.key} className={"tplcard" + (on ? " on" : "")}>
              <div className="tplprev"><div className="gcell"><SlideView deck={d} index={0} /></div><div className="gcell"><SlideView deck={d} index={1} /></div></div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", justifyContent: "space-between" }}><b>{t.name}</b>{on ? <span className="chip g">In use</span> : <span className="chip">{t.slides} slides</span>}</div>
              <div className="note">{t.for}. {t.about}</div>
              <details><summary className="note">Slide plan and rules</summary>
                <ol className="tplplan">{t.plan.map((s, i) => <li key={i}>{s}</li>)}</ol>
                <div className="note">{t.rules.join(" · ")}</div></details>
              <div className="wrapb">
                <TemplatePreview deck={sampleDeck(t.name, t.plan, th, c.org.name)} name={t.name} about={`${t.for}. ${t.about}`} rules={t.rules}>{useBuiltin(t, on)}</TemplatePreview>
                {useBuiltin(t, on)}
              </div>
            </div>); })}
        </div>
      </section>
    </div>
  );
}
