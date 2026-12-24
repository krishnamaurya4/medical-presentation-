import type { Block, Deck, Slide } from "@/lib/deck";
import { citeOrder } from "@/lib/deck";

const CITE = /(\[\[[\w:.\-/]+\]\])/g;

function Txt({ t, order }: { t: string; order: Record<string, number> }) {
  return (
    <>
      {t.split(CITE).map((p, i) => {
        const m = p.match(/^\[\[(.+)\]\]$/);
        return m ? <sup key={i}>{order[m[1]] ?? "?"}</sup> : <span key={i}>{p}</span>;
      })}
    </>
  );
}

function BlockView({ b, order, alt }: { b: Block; order: Record<string, number>; alt?: boolean }) {
  switch (b.type) {
    case "text":
      return <p><Txt t={b.text ?? ""} order={order} /></p>;
    case "bullets":
      return <ul style={{ paddingLeft: "2.4cqw", display: "grid", gap: "1cqw" }}>{(b.items ?? []).map((x, i) => <li key={i}><Txt t={String(x)} order={order} /></li>)}</ul>;
    case "stat":
      return (
        <div className={"stat" + (alt ? " b" : "")}>
          <div className="big">{b.value}</div>
          <div className="lab"><Txt t={b.label ?? ""} order={order} /></div>
          {b.detail && <p>{b.detail}</p>}
        </div>
      );
    case "table":
      return (
        <table className="mx">
          <tbody>
            {(b.rows ?? []).map((r, i) => (
              <tr key={i}>{r.map((c, j) => (b.header !== false && i === 0 ? <th key={j}>{String(c)}</th> : <td key={j}><Txt t={String(c)} order={order} /></td>))}</tr>
            ))}
          </tbody>
        </table>
      );
    case "steps":
      return (
        <div className="ig steps"><div className="rw" style={{ ["--n" as string]: (b.items ?? []).length }}>
          {(b.items ?? []).map((x, i) => { const it = typeof x === "string" ? { title: x } : x; return (
            <div className="tile" key={i}><div className="num">{String(i + 1).padStart(2, "0")}</div><div className="t">{it.title}</div>{it.detail && <div className="d">{it.detail}</div>}</div>); })}
        </div></div>
      );
    case "forest":
      return (
        <div className="forest">
          {(b.rows ?? []).map((r, i) => {
            const [lab, est, lo, hi] = [String(r[0]), Number(r[1]), Number(r[2]), Number(r[3])];
            const x = (v: number) => `${((Math.log(v) - Math.log(0.5)) / (Math.log(1.5) - Math.log(0.5))) * 100}%`;
            return (
              <div className={"fr" + (lo <= 1 && hi >= 1 ? " ns" : "")} key={i} style={{ ["--one" as string]: x(1) }}>
                <b>{lab}</b>
                <div className="ax"><i className="one" /><i className="ci" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} /><i className="pt" style={{ left: x(est) }} /></div>
                <span>{est.toFixed(2)} ({lo.toFixed(2)} to {hi.toFixed(2)})</span>
              </div>
            );
          })}
        </div>
      );
    case "chart": {
      const vals = (b.series ?? [])[0]?.values ?? [];
      const max = Math.max(1e-9, ...vals);
      return (
        <div className="ch">{b.title && <b className="ct">{b.title}</b>}
          <svg viewBox="0 0 600 300" preserveAspectRatio="xMidYMid meet">
            {vals.map((v, i) => { const w = 560 / vals.length, h = (v / max) * 230; return (
              <g key={i}><rect x={30 + i * w + w * 0.15} y={260 - h} width={w * 0.7} height={h} rx={4} style={{ fill: i % 2 ? "var(--sa)" : "var(--sm)" }} />
                <text x={30 + i * w + w / 2} y={252 - h} fontSize={13} textAnchor="middle" fontWeight={600}>{v}</text>
                <text x={30 + i * w + w / 2} y={282} fontSize={13} textAnchor="middle" fill="#46595a">{(b.labels ?? [])[i]}</text></g>); })}
          </svg>
        </div>
      );
    }
    case "evidence":
      return (
        <div className="ev"><div className="claim"><div className="big">{b.value}</div><p style={{ marginTop: "1.4cqw" }}><Txt t={b.text ?? ""} order={order} /></p></div>
          <div className="meta">{(b.meta ?? []).map(([k, v], i) => <div key={i}><b>{k}</b> {v}</div>)}</div></div>
      );
    default:
      return null;
  }
}

export function SlideView({ deck, index }: { deck: Deck; index: number }) {
  const s: Slide = deck.slides[index];
  const order = citeOrder(deck);
  const cover = s.layout === "cover" || s.layout === "section";
  const cls = ["sl", cover ? "dark cover" : "", s.background && s.background !== "white" ? ({ warm: "alt", tint: "tint", dark: "dark", grad: "grad" } as const)[s.background] : ""].join(" ");
  const blocks = s.blocks ?? [];
  const statsRow = blocks.length > 1 && blocks.every((b) => b.type === "stat");
  return (
    <div className={cls}>
      {!cover && <i className="acc" />}
      <div className="in">
        {cover && <><div className="orb" /><div className="orb2" /></>}
        <div style={{ position: "relative" }}>
          {s.kicker && <div className="k">{s.kicker}</div>}
          <h4><Txt t={s.title} order={order} /></h4>
          {cover && <div className="rule" />}
          {s.subtitle && <p style={{ maxWidth: "55%" }}>{s.subtitle}</p>}
        </div>
        {s.layout === "references" ? (
          <div className="refs"><ol>{Object.keys(order).sort((a, b) => order[a] - order[b]).map((k) => <li key={k}>{(deck.references?.[k] ?? [[k, false]]).map(([t, it], i) => it ? <i key={i}>{t}</i> : <span key={i}>{t}</span>)}</li>)}</ol></div>
        ) : statsRow ? (
          <div className="two">{blocks.map((b, i) => <BlockView key={i} b={b} order={order} alt={i % 2 === 1} />)}</div>
        ) : s.layout === "two_column" ? (
          <div className="safe">{blocks.map((b, i) => <div key={i}><BlockView b={b} order={order} /></div>)}</div>
        ) : (
          blocks.map((b, i) => <BlockView key={i} b={b} order={order} />)
        )}
        {cover && <div className="lg">{deck.client}</div>}
      </div>
      {!cover && <div className="foot"><span>{deck.client} · {deck.footer ?? "For scientific exchange only"}</span><span>{index + 1}</span></div>}
      {deck.draft && <div className="wm"><span>DRAFT · NOT MLR APPROVED</span></div>}
    </div>
  );
}
