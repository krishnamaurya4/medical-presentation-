/** Mirrors services/engine/engine/export/spec.py. The editor saves this; the engine exports it. */
export type Theme = { main: string; dark: string; accent: string; light: string; ink: string; heading_font: string; body_font: string };
export type Series = { name: string; values: number[] };
export type InfoItem = { t: string; d?: string; v?: string; icon?: string };
export type Block = {
  type: "text" | "bullets" | "stat" | "table" | "chart" | "steps" | "forest" | "evidence" | "image" | "info";
  text?: string; items?: (string | { title: string; detail?: string } | InfoItem)[]; value?: string; label?: string; detail?: string;
  rows?: (string | number)[][]; header?: boolean; highlight?: number | null; kind?: string;
  labels?: string[]; series?: Series[]; title?: string; unit?: string; show_values?: boolean; meta?: string[][]; image?: string; png?: string; caption?: string;
  cols?: string[]; ai?: boolean; prompt?: string;
};
export type Layout = "cover" | "section" | "content" | "two_column" | "references";
export type Slide = {
  layout: Layout; kicker?: string; title: string; subtitle?: string; blocks?: Block[];
  background?: "white" | "warm" | "tint" | "dark" | "grad"; notes?: string; skip?: boolean; id?: string;
};
export type Deck = {
  title: string; client: string; footer?: string; theme?: Partial<Theme>; slides: Slide[];
  references?: Record<string, [string, boolean][]>; draft?: boolean; cite_style?: "AMA" | "Vancouver" | "APA" | "MLA";
};

export const DEFAULT_THEME: Theme = { main: "#0d5c63", dark: "#0b3f43", accent: "#ff6b4a", light: "#f6f2ec", ink: "#13201f", heading_font: "Plus Jakarta Sans", body_font: "Inter" };
export const PALETTES: [string, string, string, string][] = [
  ["Teal and coral", "#0d5c63", "#0b3f43", "#ff6b4a"], ["Clinical blue", "#1f6fb2", "#0f2f57", "#f2a541"], ["Berry", "#c94a6a", "#3f3239", "#e295b6"],
  ["Forest", "#2e7d4f", "#183d2a", "#e0a526"], ["Slate", "#3e5c76", "#1d2d44", "#ef8354"], ["Plum", "#6c4ab6", "#2e1f57", "#f4a259"],
];
export const FONTS: [string, string, string][] = [["Modern", "Plus Jakarta Sans", "Inter"], ["Clean", "Inter", "Inter"], ["Classic", "Georgia", "Arial"], ["Office", "Calibri", "Calibri"]];

export const CITE = /\[\[([\w:.\-/]+)\]\]/g;

/** Citation numbers by first use across the deck, the same rule the exporter uses. */
export function citeOrder(deck: Deck): Record<string, number> {
  const order: Record<string, number> = {};
  for (const s of deck.slides.filter((x) => !x.skip)) {
    for (const m of JSON.stringify(s).matchAll(CITE)) if (!(m[1] in order)) order[m[1]] = Object.keys(order).length + 1;
  }
  return order;
}

export const newId = () => Math.random().toString(36).slice(2, 10);

export function blankSlide(kind: string): Slide {
  const id = newId();
  switch (kind) {
    case "section": return { id, layout: "section", kicker: "Part two", title: "Section title" };
    case "two": return { id, layout: "two_column", kicker: "Section label", title: "Write the headline", blocks: [{ type: "bullets", items: ["Left point"] }, { type: "bullets", items: ["Right point"] }] };
    case "number": return { id, layout: "content", kicker: "Key figure", title: "Write the headline", blocks: [{ type: "stat", value: "00%", label: "What the number measures", detail: "Population, comparator, follow-up" }] };
    case "chart": return { id, layout: "content", kicker: "Results", title: "Write the headline", blocks: [newBlock("chart")] };
    case "refs": return { id, layout: "references", title: "References" };
    default: return { id, layout: "content", kicker: "Section label", title: "Write the headline", blocks: [{ type: "bullets", items: ["First point, with its source", "Second point"] }] };
  }
}

export function newBlock(type: Block["type"]): Block {
  switch (type) {
    case "text": return { type, text: "New text" };
    case "bullets": return { type, items: ["First point", "Second point"] };
    case "stat": return { type, value: "0.86", label: "Hazard ratio for MACE", detail: "Treatment vs placebo" };
    case "table": return { type, header: true, rows: [["", "Option A", "Option B"], ["Outcome", "", ""], ["Safety", "", ""]] };
    case "chart": return { type, kind: "column", title: "", unit: "", show_values: true, labels: ["A", "B", "C"], series: [{ name: "Value", values: [1, 2, 3] }] };
    case "steps": return { type, items: [{ title: "Screen", detail: "" }, { title: "Randomise", detail: "" }, { title: "Follow up", detail: "" }] };
    case "forest": return { type, rows: [["Trial A", 0.86, 0.74, 0.99], ["Trial B", 0.93, 0.84, 1.03]] };
    case "evidence": return { type, value: "38%", text: "fewer events vs placebo", meta: [["Trial", ""], ["Population", ""], ["Follow-up", ""], ["Limitation", ""]] };
    case "info": return { type, kind: "tiles", items: [{ t: "First", d: "Detail", v: "" }, { t: "Second", d: "Detail", v: "" }, { t: "Third", d: "Detail", v: "" }] };
    case "image": return { type, image: "", caption: "" };
  }
}

export function starterDeck(name: string, brief: Record<string, string>, client: string): Deck {
  return {
    title: name, client, draft: true, cite_style: "AMA", theme: DEFAULT_THEME,
    slides: [
      { id: newId(), layout: "cover", kicker: brief.audience || "Scientific exchange", title: brief.objective || name, subtitle: "Evidence summary with safety and references" },
      { id: newId(), layout: "content", kicker: "The question", title: "Write the key message here once the evidence is in", blocks: [{ type: "text", text: "Run the research, then build the slides from the evidence library." }] },
      { id: newId(), layout: "content", kicker: "Fair balance", title: "Safety to discuss", blocks: [{ type: "bullets", items: ["Add the main adverse events from the evidence", "Refer to the locally approved prescribing information"] }] },
      { id: newId(), layout: "references", title: "References" },
    ],
  };
}

/** Every editable text on a slide, in order, with a path to put it back. Used by "Ask AI to change this slide". */
export function slideTexts(s: Slide): { path: (string | number)[]; text: string }[] {
  const out: { path: (string | number)[]; text: string }[] = [];
  const add = (path: (string | number)[], t?: unknown) => { if (typeof t === "string" && t.trim()) out.push({ path, text: t }); };
  add(["kicker"], s.kicker); add(["title"], s.title); add(["subtitle"], s.subtitle);
  (s.blocks ?? []).forEach((b, i) => {
    ["text", "label", "detail", "title", "caption"].forEach((k) => add(["blocks", i, k], (b as Record<string, unknown>)[k]));
    (b.items ?? []).forEach((it, j) => { if (typeof it === "string") add(["blocks", i, "items", j], it); else Object.entries(it).forEach(([k, v]) => k !== "icon" && k !== "v" && add(["blocks", i, "items", j, k], v)); });
    if (b.type === "table") (b.rows ?? []).forEach((r, ri) => r.forEach((c, ci) => typeof c === "string" && ci > 0 && ri > 0 && add(["blocks", i, "rows", ri, ci], c)));
  });
  return out;
}

export function setPath<T>(obj: T, path: (string | number)[], value: unknown): T {
  const copy = structuredClone(obj) as unknown as Record<string | number, unknown>;
  let o = copy as Record<string | number, unknown>;
  path.slice(0, -1).forEach((k) => { o = o[k] as Record<string | number, unknown>; });
  o[path[path.length - 1]] = value;
  return copy as unknown as T;
}
