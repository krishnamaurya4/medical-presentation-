import type { CSSProperties, ReactNode } from "react";
import type { Block, Deck, InfoItem, Slide } from "@/lib/deck";
import { citeOrder, DEFAULT_THEME } from "@/lib/deck";

/** Renders one slide from the spec. With `edit`, every text is editable in place and citations stay linked as [[key]]. */
export type EditApi = {
  set: (path: (string | number)[], value: string) => void;
  focus?: (path: (string | number)[], el: HTMLElement) => void;
  sel?: number | null;
  pick?: (i: number) => void;
};

type C = { order: Record<string, number>; edit?: EditApi; si: number };
const CITE_SPLIT = /(\[\[[\w:.\-/]+\]\])/g;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function toHtml(t: string, order: Record<string, number>) {
  return t.split(CITE_SPLIT).map((p) => {
    const m = p.match(/^\[\[(.+)\]\]$/);
    return m ? `<sup contenteditable="false" data-k="${esc(m[1])}">${order[m[1]] ?? "?"}</sup>` : esc(p);
  }).join("");
}
/** Reads an edited field back to plain text with [[key]] markers. Anything pasted as rich text is flattened. */
export function fromHtml(el: HTMLElement): string {
  let out = "";
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) out += n.textContent ?? "";
    else if (n instanceof HTMLElement) {
      if (n.dataset.k) out += `[[${n.dataset.k}]]`;
      else if (n.tagName === "BR") out += " ";
      else out += (n.tagName === "DIV" || n.tagName === "P" ? " " : "") + fromHtml(n);
    }
  });
  return out.replace(/\u200b/g, "").replace(/\s+/g, " ").trim();
}

function T({ t, path, c, tag = "span", plain }: { t: string; path: (string | number)[]; c: C; tag?: "span" | "div"; plain?: boolean }) {
  const Tag = tag;
  if (c.edit) {
    const key = JSON.stringify(path) + "|" + t;
    return (
      <Tag key={key} contentEditable suppressContentEditableWarning data-path={JSON.stringify(path)} className="tx"
        onFocus={(e) => c.edit?.focus?.(path, e.currentTarget)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); } }}
        onBlur={(e) => { const v = plain ? (e.currentTarget.textContent ?? "").trim() : fromHtml(e.currentTarget); if (v !== t) c.edit?.set(path, v); }}
        dangerouslySetInnerHTML={{ __html: plain ? esc(t) : toHtml(t, c.order) }} />
    );
  }
  return (
    <Tag>
      {t.split(CITE_SPLIT).map((p, i) => {
        const m = p.match(/^\[\[(.+)\]\]$/);
        return m ? <sup key={i}>{c.order[m[1]] ?? "?"}</sup> : <span key={i}>{p}</span>;
      })}
    </Tag>
  );
}

const ICON: Record<string, ReactNode> = {
  heart: <path d="M12 21s-7-4.4-9.3-9A5 5 0 0 1 12 6a5 5 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z" />,
  kidney: <path d="M15 3c3.3 0 5 3 5 7.5S18 21 14.5 21c-2.4 0-3-2-2.6-3.7.5-2-1.9-2.2-1.9-4.3S12.4 9 12 7.5C11.5 5 12.5 3 15 3zM6 6c-2 1-3 3.4-3 6s1 5 3 6" />,
  people: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M22 21c0-3-1.5-5-4-5.6" />,
  pill: <path d="M10.5 3.5a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7-7zM7 7l7 7" />,
  chart: <path d="M4 20V10m6 10V4m6 16v-7m6 7H2" />,
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-14v5l3 2" />,
  flask: <path d="M9 3h6M10 3v6L4.5 19A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-2L14 9V3M7 15h10" />,
  drop: <path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z" />,
  check: <path d="M4 12.5l5 5L20 6.5" />,
};
export const ICONS = Object.keys(ICON);

function Chart({ b, c, i }: { b: Block; c: C; i: number }) {
  const labels = b.labels ?? [], series = b.series ?? [], kind = b.kind ?? "column";
  const col = ["var(--sm)", "var(--sa)", "var(--sd)", "color-mix(in srgb,var(--sm) 45%,#fff)", "color-mix(in srgb,var(--sa) 50%,#fff)"];
  const all = series.flatMap((s) => s.values.map(Number)).filter((v) => Number.isFinite(v));
  const max = Math.max(1e-9, ...all), min = Math.min(0, ...all);
  const fmt = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${b.unit ?? ""}`;
  const W = 600, H = 300, L = 40, R = 16, Tp = 18, B = 40, pw = W - L - R, ph = H - Tp - B;
  const y = (v: number) => Tp + ph - ((v - min) / (max - min || 1)) * ph;
  let body: ReactNode;
  if (kind === "pie" || kind === "donut") {
    const vals = (series[0]?.values ?? []).map(Number), tot = vals.reduce((a, v) => a + Math.max(0, v), 0) || 1;
    let a0 = -Math.PI / 2;
    body = (<g>{vals.map((v, k) => {
      const a1 = a0 + (Math.max(0, v) / tot) * Math.PI * 2, r = 120, cx = 190, cy = 150;
      const p = `M${cx},${cy} L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)} Z`;
      a0 = a1;
      return <path key={k} d={p} style={{ fill: col[k % col.length] }} stroke="#fff" strokeWidth={2} />;
    })}{kind === "donut" && <circle cx={190} cy={150} r={64} fill="#fff" />}
      {labels.map((l, k) => <g key={k}><rect x={350} y={60 + k * 30} width={14} height={14} rx={3} style={{ fill: col[k % col.length] }} /><text x={372} y={72 + k * 30} fontSize={14}>{l} {b.show_values !== false && `· ${fmt(Number(vals[k] ?? 0))}`}</text></g>)}</g>);
  } else if (kind === "line") {
    const step = labels.length > 1 ? pw / (labels.length - 1) : 0;
    body = (<g>{series.map((s, k) => (
      <g key={k}><polyline fill="none" strokeWidth={3.5} style={{ stroke: col[k % col.length] }} points={s.values.map((v, j) => `${L + j * step},${y(Number(v))}`).join(" ")} />
        {s.values.map((v, j) => <g key={j}><circle cx={L + j * step} cy={y(Number(v))} r={5} style={{ fill: col[k % col.length] }} />{b.show_values !== false && k === 0 && <text x={L + j * step} y={y(Number(v)) - 10} fontSize={12} textAnchor="middle" fontWeight={600}>{fmt(Number(v))}</text>}</g>)}</g>))}
      {labels.map((l, j) => <text key={j} x={L + j * step} y={H - 14} fontSize={13} textAnchor="middle" fill="#46595a">{l}</text>)}</g>);
  } else {
    const bar = kind === "bar", n = Math.max(1, labels.length), m = Math.max(1, series.length);
    body = (<g>{labels.map((l, j) => series.map((s, k) => {
      const v = Number(s.values[j] ?? 0);
      if (bar) {
        const gh = ph / n, bh = (gh * 0.7) / m, yy = Tp + j * gh + gh * 0.15 + k * bh, w = ((v - min) / (max - min || 1)) * (pw - 90);
        return <g key={`${j}-${k}`}><rect x={L + 70} y={yy} width={Math.max(0, w)} height={bh - 2} rx={3} style={{ fill: col[k % col.length] }} />
          {k === 0 && <text x={L + 62} y={Tp + j * gh + gh / 2 + 5} fontSize={13} textAnchor="end" fill="#46595a">{l}</text>}
          {b.show_values !== false && <text x={L + 76 + w} y={yy + bh / 2 + 4} fontSize={12} fontWeight={600}>{fmt(v)}</text>}</g>;
      }
      const gw = pw / n, bw = (gw * 0.7) / m, xx = L + j * gw + gw * 0.15 + k * bw;
      return <g key={`${j}-${k}`}><rect x={xx} y={y(Math.max(0, v))} width={bw - 2} height={Math.abs(y(v) - y(0))} rx={4} style={{ fill: col[k % col.length] }} />
        {b.show_values !== false && <text x={xx + bw / 2} y={y(Math.max(0, v)) - 6} fontSize={12} textAnchor="middle" fontWeight={600}>{fmt(v)}</text>}
        {k === 0 && <text x={L + j * gw + gw / 2} y={H - 14} fontSize={13} textAnchor="middle" fill="#46595a">{l}</text>}</g>;
    }))}<line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#c9d3d2" /></g>);
  }
  return (
    <div className="ch">{(b.title || c.edit) && <b className="ct"><T t={b.title ?? ""} path={["blocks", i, "title"]} c={c} /></b>}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">{body}</svg>
      {series.length > 1 && kind !== "pie" && kind !== "donut" && <div className="cs">{series.map((s, k) => <span key={k} style={{ marginRight: "2cqw" }}><i style={{ display: "inline-block", width: "1cqw", height: "1cqw", borderRadius: ".2cqw", background: col[k % col.length], marginRight: ".5cqw" }} />{s.name}</span>)}</div>}
    </div>
  );
}

function BlockView({ b, c, i, alt }: { b: Block; c: C; i: number; alt?: boolean }) {
  const P = (k: string) => ["blocks", i, k];
  switch (b.type) {
    case "text":
      return <p style={{ margin: 0 }}><T t={b.text ?? ""} path={P("text")} c={c} /></p>;
    case "bullets":
      return <ul style={{ paddingLeft: "2.4cqw", display: "grid", gap: "1cqw", margin: 0 }}>{(b.items ?? []).map((x, j) => <li key={j}><T t={String(x)} path={["blocks", i, "items", j]} c={c} /></li>)}</ul>;
    case "stat":
      return (
        <div className={"stat" + (alt ? " b" : "")}>
          <div className="big"><T t={b.value ?? ""} path={P("value")} c={c} plain /></div>
          <div className="lab"><T t={b.label ?? ""} path={P("label")} c={c} /></div>
          {(b.detail || c.edit) && <p style={{ margin: 0 }}><T t={b.detail ?? ""} path={P("detail")} c={c} /></p>}
        </div>
      );
    case "table":
      return (
        <table className="mx"><tbody>
          {(b.rows ?? []).map((r, ri) => (
            <tr key={ri}>{r.map((cell, ci) => {
              const content = <T t={String(cell)} path={["blocks", i, "rows", ri, ci]} c={c} />;
              const hl = b.highlight != null && ci === b.highlight && ri > 0 ? { background: "var(--sl2)" } : undefined;
              return b.header !== false && ri === 0 ? <th key={ci}>{content}</th> : <td key={ci} style={hl}>{content}</td>;
            })}</tr>
          ))}
        </tbody></table>
      );
    case "steps":
      return (
        <div className="ig steps"><div className="rw" style={{ ["--n" as string]: (b.items ?? []).length } as CSSProperties}>
          {(b.items ?? []).map((x, j) => { const it = typeof x === "string" ? { title: x, detail: "" } : (x as { title: string; detail?: string }); return (
            <div className="tile" key={j}><div className="num">{String(j + 1).padStart(2, "0")}</div>
              <div className="t"><T t={it.title} path={typeof x === "string" ? ["blocks", i, "items", j] : ["blocks", i, "items", j, "title"]} c={c} /></div>
              {(it.detail || c.edit) && typeof x !== "string" && <div className="d"><T t={it.detail ?? ""} path={["blocks", i, "items", j, "detail"]} c={c} /></div>}</div>); })}
        </div></div>
      );
    case "info": {
      const items = (b.items ?? []) as InfoItem[];
      return (
        <div className={"ig " + (b.kind ?? "tiles")}>{(b.title || c.edit) && <div className="igt"><T t={b.title ?? ""} path={P("title")} c={c} /></div>}
          <div className="rw" style={{ ["--n" as string]: items.length } as CSSProperties}>
            {items.map((it, j) => (
              <div className="tile" key={j}>
                {b.kind === "steps" ? <div className="num">{String(j + 1).padStart(2, "0")}</div>
                  : b.kind !== "kpi" && <div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{ICON[it.icon ?? "check"] ?? ICON.check}</svg></div>}
                {(it.v || c.edit) && <div className="v"><T t={it.v ?? ""} path={["blocks", i, "items", j, "v"]} c={c} plain /></div>}
                <div className="t"><T t={it.t ?? ""} path={["blocks", i, "items", j, "t"]} c={c} /></div>
                {(it.d || c.edit) && <div className="d"><T t={it.d ?? ""} path={["blocks", i, "items", j, "d"]} c={c} /></div>}
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "forest":
      return (
        <div className="forest">
          {(b.rows ?? []).map((r, k) => {
            const [lab, est, lo, hi] = [String(r[0]), Number(r[1]), Number(r[2]), Number(r[3])];
            const x = (v: number) => `${((Math.log(Math.max(v, 0.01)) - Math.log(0.5)) / (Math.log(1.5) - Math.log(0.5))) * 100}%`;
            return (
              <div className={"fr" + (lo <= 1 && hi >= 1 ? " ns" : "")} key={k} style={{ ["--one" as string]: x(1) } as CSSProperties}>
                <b>{lab}</b>
                <div className="ax"><i className="one" /><i className="ci" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} /><i className="pt" style={{ left: x(est) }} /></div>
                <span>{est.toFixed(2)} ({lo.toFixed(2)} to {hi.toFixed(2)})</span>
              </div>
            );
          })}
        </div>
      );
    case "chart":
      return <Chart b={b} c={c} i={i} />;
    case "evidence":
      return (
        <div className="ev"><div className="claim"><div className="big"><T t={b.value ?? ""} path={P("value")} c={c} plain /></div><p style={{ marginTop: "1.4cqw" }}><T t={b.text ?? ""} path={P("text")} c={c} /></p></div>
          <div className="meta">{(b.meta ?? []).map(([k, v], j) => <div key={j}><b>{k}</b> <T t={v ?? ""} path={["blocks", i, "meta", j, 1]} c={c} /></div>)}</div></div>
      );
    case "image":
      return (
        <figure style={{ margin: 0, display: "flex", flexDirection: "column", gap: ".8cqw", height: "100%", minHeight: 0 }}>
          {b.image ? <img src={b.image} alt={b.caption || "Slide image"} style={{ flex: 1, minHeight: 0, width: "100%", objectFit: "contain", borderRadius: "1cqw" }} />
            : <div style={{ flex: 1, minHeight: "14cqw", display: "grid", placeItems: "center", border: ".2cqw dashed #c9d3d2", borderRadius: "1.2cqw", color: "#7a8a8a", fontSize: "1.5cqw" }}>Add an image or an AI diagram</div>}
          {(b.caption || c.edit) && <figcaption style={{ fontSize: "1.15cqw", color: "#7a8a8a" }}><T t={b.caption ?? ""} path={P("caption")} c={c} /></figcaption>}
        </figure>
      );
    default:
      return null;
  }
}

export function themeVars(deck: Deck): CSSProperties {
  const t = { ...DEFAULT_THEME, ...(deck.theme ?? {}) };
  return { ["--sm" as string]: t.main, ["--sd" as string]: t.dark, ["--sa" as string]: t.accent, ["--hf" as string]: `'${t.heading_font}'`, ["--bf" as string]: `'${t.body_font}'` } as CSSProperties;
}

export function SlideView({ deck, index, edit }: { deck: Deck; index: number; edit?: EditApi }) {
  const s: Slide = deck.slides[index];
  const order = citeOrder(deck);
  const c: C = { order, edit, si: index };
  const cover = s.layout === "cover" || s.layout === "section";
  const bg = s.background && s.background !== "white" ? ({ warm: "alt", tint: "tint", dark: "dark", grad: "grad" } as const)[s.background] : "";
  const cls = ["sl", cover ? "dark cover" : "", bg].join(" ");
  const blocks = s.blocks ?? [];
  const statsRow = blocks.length > 1 && blocks.every((b) => b.type === "stat");
  const wrap = (b: Block, i: number, inner: ReactNode) => edit ? (
    <div key={i} className={"bk" + (edit.sel === i ? " on" : "")} onMouseDown={() => edit.pick?.(i)} data-block={i}>{inner}</div>
  ) : <div key={i} className="bk0">{inner}</div>;
  const visibleNum = deck.slides.slice(0, index + 1).filter((x) => !x.skip).length;
  return (
    <div className={cls} style={themeVars(deck)}>
      {!cover && <i className="acc" />}
      <div className="in">
        {cover && <><div className="orb" /><div className="orb2" /></>}
        <div style={{ position: "relative" }}>
          {(s.kicker || edit) && <div className="k"><T t={s.kicker ?? ""} path={["kicker"]} c={c} /></div>}
          <h4><T t={s.title} path={["title"]} c={c} /></h4>
          {cover && <div className="rule" />}
          {(s.subtitle || (edit && cover)) && <p style={{ maxWidth: "55%" }}><T t={s.subtitle ?? ""} path={["subtitle"]} c={c} /></p>}
        </div>
        {s.layout === "references" ? (
          <div className="refs"><ol>{Object.keys(order).sort((a, b) => order[a] - order[b]).map((k) => (
            <li key={k}>{(deck.references?.[k] ?? [[k, false]]).map(([t, it], i) => it ? <i key={i}>{t}</i> : <span key={i}>{t}</span>)}</li>))}</ol>
            {!Object.keys(order).length && <p className="also">References appear here as you cite sources on the slides.</p>}</div>
        ) : statsRow ? (
          <div className="two">{blocks.map((b, i) => wrap(b, i, <BlockView b={b} c={c} i={i} alt={i % 2 === 1} />))}</div>
        ) : s.layout === "two_column" ? (
          <div className="safe">{blocks.map((b, i) => wrap(b, i, <BlockView b={b} c={c} i={i} />))}</div>
        ) : (
          <div className="flow">{blocks.map((b, i) => wrap(b, i, <BlockView b={b} c={c} i={i} alt={i % 2 === 1} />))}</div>
        )}
        {cover && <div className="lg">{deck.client}</div>}
      </div>
      {!cover && <div className="foot"><span>{deck.client} · {deck.footer ?? "For scientific exchange only"}</span><span>{visibleNum}</span></div>}
      {deck.draft && <div className="wm"><span>DRAFT · NOT MLR APPROVED</span></div>}
    </div>
  );
}
