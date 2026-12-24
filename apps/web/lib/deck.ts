/** Mirrors services/engine/engine/export/spec.py. The editor saves this; the engine exports it. */
export type Theme = { main: string; dark: string; accent: string; light: string; ink: string; heading_font: string; body_font: string };
export type Series = { name: string; values: number[] };
export type Block = {
  type: "text" | "bullets" | "stat" | "table" | "chart" | "steps" | "forest" | "evidence" | "image";
  text?: string; items?: (string | { title: string; detail?: string })[]; value?: string; label?: string; detail?: string;
  rows?: (string | number)[][]; header?: boolean; highlight?: number | null; kind?: "column" | "bar" | "line" | "pie" | "donut";
  labels?: string[]; series?: Series[]; title?: string; unit?: string; show_values?: boolean; meta?: string[][]; image?: string; caption?: string;
};
export type Slide = {
  layout: "cover" | "section" | "content" | "two_column" | "references";
  kicker?: string; title: string; subtitle?: string; blocks?: Block[]; background?: "white" | "warm" | "tint" | "dark" | "grad"; notes?: string; skip?: boolean;
};
export type Deck = { title: string; client: string; footer?: string; theme?: Partial<Theme>; slides: Slide[]; references?: Record<string, [string, boolean][]>; draft?: boolean };

const CITE = /\[\[([\w:.\-/]+)\]\]/g;

/** Citation numbers by first use across the deck, the same rule the exporter uses. */
export function citeOrder(deck: Deck): Record<string, number> {
  const order: Record<string, number> = {};
  for (const s of deck.slides.filter((x) => !x.skip)) {
    const txt = JSON.stringify(s);
    for (const m of txt.matchAll(CITE)) if (!(m[1] in order)) order[m[1]] = Object.keys(order).length + 1;
  }
  return order;
}

export function starterDeck(name: string, brief: Record<string, string>, client: string): Deck {
  return {
    title: name, client, draft: true,
    slides: [
      { layout: "cover", kicker: brief.audience || "Scientific exchange", title: brief.objective || name, subtitle: "Evidence summary with safety and references" },
      { layout: "content", kicker: "The question", title: "Write the key message here once the evidence is in", blocks: [{ type: "text", text: "Run the research, then build the outline. The agents write each slide from the evidence library." }] },
      { layout: "content", kicker: "Fair balance", title: "Safety to discuss", blocks: [{ type: "bullets", items: ["Add the main adverse events from the evidence", "Refer to the locally approved prescribing information"] }] },
      { layout: "references", title: "References" },
    ],
  };
}
