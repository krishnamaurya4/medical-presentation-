import { slideTexts, type Deck, type Slide } from "./deck";

/** What changed between two versions of a deck, worked out in code so it is exact and costs nothing. */
export type Piece = { t: string; kind: "same" | "add" | "del" };
export type FieldChange = { field: string; before: string; after: string; words: Piece[] };
export type SlideChange = { id: string; kind: "added" | "removed" | "changed" | "moved"; title: string; from?: number; to?: number;
  fields: FieldChange[]; numbers: { added: string[]; removed: string[] }; cites: { added: string[]; removed: string[] }; design: string[] };
export type DeckDiff = { slides: SlideChange[]; deck: string[]; lines: string[]; counts: { added: number; removed: number; changed: number; moved: number } };

const NUM = /(?<![\w.])[-+−]?\d+(?:[.,]\d+)?\s?%?/g;
const CITE = /\[\[([\w:.\-/]+)\]\]/g;
const label = (p: (string | number)[]) => {
  const [a, , c, d, e] = p;
  if (a !== "blocks") return String(a);
  if (c === "items") return `bullet ${Number(d) + 1}${e ? ` (${e})` : ""}`;
  if (c === "rows") return `table cell`;
  return String(c);
};
const nums = (t: string) => (t.replace(CITE, "").match(NUM) ?? []).map((x) => x.trim());
const cites = (t: string) => [...t.matchAll(CITE)].map((m) => m[1]);

/** Word-level difference (longest common subsequence). Short texts only, so this stays fast. */
export function wordDiff(a: string, b: string): Piece[] {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
  if (A.length * B.length > 250000) return [{ t: a, kind: "del" }, { t: b, kind: "add" }];
  const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: Piece[] = [];
  const push = (t: string, kind: Piece["kind"]) => { const l = out[out.length - 1]; if (l && l.kind === kind) l.t += t; else out.push({ t, kind }); };
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { push(A[i], "same"); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push(A[i++], "del");
    else push(B[j++], "add");
  }
  while (i < A.length) push(A[i++], "del");
  while (j < B.length) push(B[j++], "add");
  return out;
}

const minus = (a: string[], b: string[]) => [...new Set(a)].filter((x) => !b.includes(x));

function slideDiff(a: Slide, b: Slide): Omit<SlideChange, "id" | "kind" | "title"> {
  const ta = new Map(slideTexts(a).map((x) => [JSON.stringify(x.path), x])), tb = new Map(slideTexts(b).map((x) => [JSON.stringify(x.path), x]));
  const fields: FieldChange[] = [];
  for (const k of new Set([...ta.keys(), ...tb.keys()])) {
    const x = ta.get(k)?.text ?? "", y = tb.get(k)?.text ?? "";
    if (x !== y) fields.push({ field: label((ta.get(k) ?? tb.get(k))!.path), before: x, after: y, words: wordDiff(x, y) });
  }
  const all = (s: Slide) => slideTexts(s).map((x) => x.text).join(" ") + " " + JSON.stringify((s.blocks ?? []).map((bl) => [bl.value, bl.rows, bl.series, bl.meta]));
  const design: string[] = [];
  if (a.layout !== b.layout) design.push(`layout ${a.layout} → ${b.layout}`);
  if ((a.background ?? "") !== (b.background ?? "")) design.push(`background ${a.background || "default"} → ${b.background || "default"}`);
  if (!!a.skip !== !!b.skip) design.push(b.skip ? "hidden" : "shown again");
  const kinds = (s: Slide) => (s.blocks ?? []).map((x) => x.type).join(",");
  if (kinds(a) !== kinds(b)) design.push(`blocks ${kinds(a) || "none"} → ${kinds(b) || "none"}`);
  else if (JSON.stringify((a.blocks ?? []).map((x) => [x.value, x.rows, x.series, x.labels, x.meta, x.kind, x.image])) !== JSON.stringify((b.blocks ?? []).map((x) => [x.value, x.rows, x.series, x.labels, x.meta, x.kind, x.image])))
    design.push("chart, table, number or image changed");
  if ((a.notes ?? "") !== (b.notes ?? "")) design.push("speaker notes changed");
  return { fields, numbers: { added: minus(nums(all(b)), nums(all(a))), removed: minus(nums(all(a)), nums(all(b))) },
    cites: { added: minus(cites(all(b)), cites(all(a))), removed: minus(cites(all(a)), cites(all(b))) }, design };
}

export function diffDecks(oldD: Deck, newD: Deck): DeckDiff {
  const key = (s: Slide, i: number) => s.id ?? `#${i}`;
  const A = oldD.slides.map((s, i) => ({ s, i, k: key(s, i) })), B = newD.slides.map((s, i) => ({ s, i, k: key(s, i) }));
  const byA = new Map(A.map((x) => [x.k, x])), byB = new Map(B.map((x) => [x.k, x]));
  const slides: SlideChange[] = [];
  for (const b of B) {
    const a = byA.get(b.k);
    if (!a) { slides.push({ id: b.k, kind: "added", title: b.s.title, to: b.i, fields: [], numbers: { added: nums(slideTexts(b.s).map((x) => x.text).join(" ")), removed: [] }, cites: { added: [], removed: [] }, design: [] }); continue; }
    const d = slideDiff(a.s, b.s);
    const changed = d.fields.length || d.design.length;
    const moved = A.filter((x) => byB.has(x.k)).findIndex((x) => x.k === b.k) !== B.filter((x) => byA.has(x.k)).findIndex((x) => x.k === b.k);
    if (changed) slides.push({ id: b.k, kind: "changed", title: b.s.title, from: a.i, to: b.i, ...d });
    else if (moved) slides.push({ id: b.k, kind: "moved", title: b.s.title, from: a.i, to: b.i, ...d });
  }
  for (const a of A) if (!byB.has(a.k)) slides.push({ id: a.k, kind: "removed", title: a.s.title, from: a.i, fields: [], numbers: { added: [], removed: [] }, cites: { added: [], removed: [] }, design: [] });
  const deck: string[] = [];
  if (oldD.title !== newD.title) deck.push(`Deck title: "${oldD.title}" → "${newD.title}"`);
  if (JSON.stringify(oldD.theme ?? {}) !== JSON.stringify(newD.theme ?? {})) deck.push("Colours or fonts changed");
  if ((oldD.cite_style ?? "AMA") !== (newD.cite_style ?? "AMA")) deck.push(`References: ${oldD.cite_style ?? "AMA"} → ${newD.cite_style ?? "AMA"}`);
  const counts = { added: 0, removed: 0, changed: 0, moved: 0 };
  slides.forEach((s) => counts[s.kind]++);
  const n = (i?: number) => (i == null ? "" : `slide ${i + 1}`);
  const lines = [
    ...slides.map((s) => s.kind === "added" ? `Added ${n(s.to)}: "${s.title}"`
      : s.kind === "removed" ? `Removed ${n(s.from)}: "${s.title}"`
      : s.kind === "moved" ? `Moved "${s.title}" from ${n(s.from)} to ${n(s.to)}`
      : `Changed ${n(s.to)} "${s.title}": ${[s.fields.length ? `${s.fields.length} text change${s.fields.length > 1 ? "s" : ""}` : "",
          s.numbers.added.length || s.numbers.removed.length ? `numbers ${s.numbers.removed.join(", ") || "none"} → ${s.numbers.added.join(", ") || "none"}` : "",
          s.cites.added.length ? `citation added` : "", s.cites.removed.length ? `citation removed` : "", ...s.design].filter(Boolean).join("; ")}`),
    ...deck,
  ];
  return { slides, deck, lines, counts };
}

/** One line for a version list: "2 slides changed, 1 added". */
export function shortSummary(d: DeckDiff): string {
  const p = [d.counts.changed && `${d.counts.changed} changed`, d.counts.added && `${d.counts.added} added`, d.counts.removed && `${d.counts.removed} removed`, d.counts.moved && `${d.counts.moved} moved`].filter(Boolean);
  return p.length ? `Slides: ${p.join(", ")}${d.deck.length ? `; ${d.deck.length} deck-wide change${d.deck.length > 1 ? "s" : ""}` : ""}` : d.deck.length ? d.deck.join("; ") : "No changes";
}
