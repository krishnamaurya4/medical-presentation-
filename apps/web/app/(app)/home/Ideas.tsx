"use client";
/** Example asks; a click puts one in the box so the person can edit it before starting. */
export function Ideas({ ideas }: { ideas: string[] }) {
  return <div className="wrapb ideas">{ideas.map((x) => (
    <button key={x} type="button" className="chip t" style={{ border: 0, cursor: "pointer" }}
      onClick={() => { const t = document.querySelector<HTMLTextAreaElement>(".home .ask textarea"); if (t) { t.value = x; t.focus(); } }}>{x}</button>))}</div>;
}
