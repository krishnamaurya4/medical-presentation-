import "server-only";
import { newId, type Deck } from "./deck";

/** A sample project so a new team can see every screen working before their own research runs.
 *  Figures are the published primary results of five well-known trials, but the summaries are written for the demo
 *  and are not the papers' abstracts, so the project says it must not be used as a real source. */
type Src = { key: string; title: string; authors: [string, string][]; journal: string; year: number; volume: string; issue: string; pages: string;
  pmid: string; summary: string; findings: [string, string, string[]][] };

const SOURCES: Src[] = [
  { key: "10.1056/nejmoa1911303", title: "Dapagliflozin in Patients with Heart Failure and Reduced Ejection Fraction", authors: [["McMurray", "JJV"], ["Solomon", "SD"], ["Inzucchi", "SE"]],
    journal: "N Engl J Med", year: 2019, volume: "381", issue: "21", pages: "1995-2008", pmid: "31535829",
    summary: "DAPA-HF randomised 4744 patients with heart failure and an ejection fraction of 40% or less to dapagliflozin 10 mg or placebo, with or without diabetes. Over a median of 18.2 months, worsening heart failure or cardiovascular death occurred in 16.3% of the dapagliflozin group and 21.2% of the placebo group (hazard ratio 0.74; 95% CI 0.65 to 0.85). Results were similar in patients with and without diabetes.",
    findings: [["Dapagliflozin lowered the risk of worsening heart failure or cardiovascular death in HFrEF", "worsening heart failure or cardiovascular death occurred in 16.3% of the dapagliflozin group and 21.2% of the placebo group (hazard ratio 0.74; 95% CI 0.65 to 0.85)", ["16.3%", "21.2%", "0.74", "0.65 to 0.85"]],
      ["The trial enrolled 4744 patients with an ejection fraction of 40% or less", "DAPA-HF randomised 4744 patients with heart failure and an ejection fraction of 40% or less", ["4744", "40%"]]] },
  { key: "10.1056/nejmoa2022190", title: "Cardiovascular and Renal Outcomes with Empagliflozin in Heart Failure", authors: [["Packer", "M"], ["Anker", "SD"], ["Butler", "J"]],
    journal: "N Engl J Med", year: 2020, volume: "383", issue: "15", pages: "1413-1424", pmid: "32865377",
    summary: "EMPEROR-Reduced randomised 3730 patients with heart failure and an ejection fraction of 40% or less to empagliflozin 10 mg or placebo. Over a median of 16 months, cardiovascular death or hospitalisation for heart failure occurred in 19.4% of the empagliflozin group and 24.7% of the placebo group (hazard ratio 0.75; 95% CI 0.65 to 0.86). Uncomplicated genital tract infection was reported more often with empagliflozin.",
    findings: [["Empagliflozin lowered cardiovascular death or hospitalisation for heart failure in HFrEF", "cardiovascular death or hospitalisation for heart failure occurred in 19.4% of the empagliflozin group and 24.7% of the placebo group (hazard ratio 0.75; 95% CI 0.65 to 0.86)", ["19.4%", "24.7%", "0.75", "0.65 to 0.86"]],
      ["Genital infections were more common with empagliflozin", "Uncomplicated genital tract infection was reported more often with empagliflozin", []]] },
  { key: "10.1056/nejmoa2024816", title: "Dapagliflozin in Patients with Chronic Kidney Disease", authors: [["Heerspink", "HJL"], ["Stefánsson", "BV"], ["Correa-Rotter", "R"]],
    journal: "N Engl J Med", year: 2020, volume: "383", issue: "15", pages: "1436-1446", pmid: "32970396",
    summary: "DAPA-CKD randomised 4304 patients with chronic kidney disease, with or without type 2 diabetes, to dapagliflozin 10 mg or placebo. Over a median of 2.4 years, a sustained decline in eGFR of at least 50%, end-stage kidney disease, or renal or cardiovascular death occurred in 9.2% of the dapagliflozin group and 14.5% of the placebo group (hazard ratio 0.61; 95% CI 0.51 to 0.72).",
    findings: [["Dapagliflozin lowered the risk of kidney failure, large eGFR decline, or renal or cardiovascular death in CKD", "occurred in 9.2% of the dapagliflozin group and 14.5% of the placebo group (hazard ratio 0.61; 95% CI 0.51 to 0.72)", ["9.2%", "14.5%", "0.61", "0.51 to 0.72"]]] },
  { key: "10.1056/nejmoa1504720", title: "Empagliflozin, Cardiovascular Outcomes, and Mortality in Type 2 Diabetes", authors: [["Zinman", "B"], ["Wanner", "C"], ["Lachin", "JM"]],
    journal: "N Engl J Med", year: 2015, volume: "373", issue: "22", pages: "2117-2128", pmid: "26378978",
    summary: "EMPA-REG OUTCOME randomised 7020 patients with type 2 diabetes and established cardiovascular disease to empagliflozin or placebo. Cardiovascular death, non-fatal myocardial infarction or non-fatal stroke occurred in 10.5% of the pooled empagliflozin group and 12.1% of the placebo group (hazard ratio 0.86; 95.02% CI 0.74 to 0.99). Genital infection was more frequent with empagliflozin.",
    findings: [["Empagliflozin lowered major adverse cardiovascular events in type 2 diabetes with cardiovascular disease", "occurred in 10.5% of the pooled empagliflozin group and 12.1% of the placebo group (hazard ratio 0.86; 95.02% CI 0.74 to 0.99)", ["10.5%", "12.1%", "0.86", "0.74 to 0.99"]],
      ["Genital infection was more frequent with empagliflozin", "Genital infection was more frequent with empagliflozin", []]] },
  { key: "10.1056/nejmoa1812389", title: "Dapagliflozin and Cardiovascular Outcomes in Type 2 Diabetes", authors: [["Wiviott", "SD"], ["Raz", "I"], ["Bonaca", "MP"]],
    journal: "N Engl J Med", year: 2019, volume: "380", issue: "4", pages: "347-357", pmid: "30415602",
    summary: "DECLARE-TIMI 58 randomised 17160 patients with type 2 diabetes and established cardiovascular disease or multiple risk factors to dapagliflozin or placebo. Cardiovascular death or hospitalisation for heart failure occurred in 4.9% of the dapagliflozin group and 5.8% of the placebo group (hazard ratio 0.83; 95% CI 0.73 to 0.95). Diabetic ketoacidosis was more common with dapagliflozin (0.3% vs 0.1%).",
    findings: [["Dapagliflozin lowered cardiovascular death or hospitalisation for heart failure in type 2 diabetes", "occurred in 4.9% of the dapagliflozin group and 5.8% of the placebo group (hazard ratio 0.83; 95% CI 0.73 to 0.95)", ["4.9%", "5.8%", "0.83", "0.73 to 0.95"]],
      ["Diabetic ketoacidosis was more common with dapagliflozin", "Diabetic ketoacidosis was more common with dapagliflozin (0.3% vs 0.1%)", ["0.3%", "0.1%"]]] },
];

export const DEMO_BRIEF = {
  objective: "Scientific exchange on heart failure and kidney outcomes with SGLT2 inhibitors",
  audience: "Cardiologists and nephrologists in India, via MSLs", country: "India", cutoff: "2026-12-01",
  approved: "Type 2 diabetes; heart failure; chronic kidney disease", products: "dapagliflozin, empagliflozin",
  scope: "Sample data for trying LuminaMed. Check every figure against the published papers before any real use.", slides: "8",
  plan: {
    concepts: [{ name: "SGLT2 inhibitors", terms: ["SGLT2", "dapagliflozin", "empagliflozin"], mesh: ["Sodium-Glucose Transporter 2 Inhibitors"] },
      { name: "Heart and kidney outcomes", terms: ["heart failure", "kidney", "cardiovascular"], mesh: ["Heart Failure", "Renal Insufficiency, Chronic"] }],
    pubmed: '("Sodium-Glucose Transporter 2 Inhibitors"[Mesh] OR dapagliflozin[tiab] OR empagliflozin[tiab]) AND ("Heart Failure"[Mesh] OR "Renal Insufficiency, Chronic"[Mesh] OR cardiovascular[tiab]) AND randomized controlled trial[pt]',
    europepmc: '(dapagliflozin OR empagliflozin) AND ("heart failure" OR "chronic kidney disease" OR cardiovascular) AND randomized',
    ctgov: "dapagliflozin OR empagliflozin heart failure kidney", openalex: '(dapagliflozin OR empagliflozin) AND ("heart failure" OR kidney) AND trial',
    drugs: ["dapagliflozin", "empagliflozin"], targets: ["SLC5A2"], include_types: ["Randomized Controlled Trial", "Systematic Review", "Meta-Analysis"], years: [2015, 2026],
    questions: ["Do SGLT2 inhibitors lower heart failure events in HFrEF?", "Do they slow kidney disease progression?", "What are the main safety findings?"],
  },
};

export function demoRecords() {
  return SOURCES.map((s) => ({ key: s.key, screen: "include", screen_reason: "Demo data", access: "abstract_only",
    data: { source: "pubmed", source_id: s.pmid, pmid: s.pmid, doi: s.key, title: s.title, authors: s.authors.map(([family, given]) => ({ family, given })),
      journal: s.journal, year: s.year, volume: s.volume, issue: s.issue, pages: s.pages, abstract: `Demo summary, not the published abstract. ${s.summary}`,
      publication_types: ["Randomized Controlled Trial"], url: `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/`, access: "abstract_only" } }));
}

export function demoFindings(): { key: string; claim: string; passage: string; numbers: string[] }[] {
  return SOURCES.flatMap((s) => s.findings.map(([claim, passage, numbers]) => ({ key: s.key, claim, passage, numbers })));
}

export function demoDeck(org: string): Deck {
  const [hf, emp, ckd, reg, dec] = SOURCES.map((s) => s.key);
  const c = (k: string) => `[[${k}]]`;
  return {
    title: "SGLT2 inhibitors: heart and kidney outcomes", client: org, draft: true, cite_style: "AMA",
    theme: { main: "#1f6fb2", dark: "#0f2f57", accent: "#f2a541", light: "#f6f2ec", ink: "#13201f", heading_font: "Plus Jakarta Sans", body_font: "Inter" },
    slides: [
      { id: newId(), layout: "cover", kicker: "Scientific exchange · sample deck", title: "SGLT2 inhibitors: heart failure and kidney outcomes", subtitle: "Evidence from five randomised trials, with safety and references" },
      { id: newId(), layout: "two_column", kicker: "Heart failure with reduced ejection fraction", title: "Dapagliflozin lowered worsening heart failure or cardiovascular death",
        blocks: [{ type: "chart", kind: "column", title: "Patients with an event", unit: "%", show_values: true, labels: ["Dapagliflozin", "Placebo"], series: [{ name: "DAPA-HF", values: [16.3, 21.2] }] },
          { type: "stat", value: "0.74", label: `Hazard ratio, 95% CI 0.65 to 0.85 ${c(hf)}`, detail: "4744 patients, ejection fraction 40% or less" }],
        notes: "Primary outcome of DAPA-HF. Results were similar with and without diabetes." },
      { id: newId(), layout: "content", kicker: "Heart failure with reduced ejection fraction", title: "Empagliflozin showed a similar reduction in EMPEROR-Reduced",
        blocks: [{ type: "evidence", value: "0.75", text: `hazard ratio for cardiovascular death or heart failure hospitalisation ${c(emp)}`,
          meta: [["Trial", "EMPEROR-Reduced"], ["Patients", "3730"], ["Events", "19.4% vs 24.7%"], ["Follow-up", "median 16 months"]] }] },
      { id: newId(), layout: "two_column", kicker: "Chronic kidney disease", title: "Dapagliflozin slowed kidney disease progression in DAPA-CKD",
        blocks: [{ type: "stat", value: "0.61", label: `Hazard ratio, 95% CI 0.51 to 0.72 ${c(ckd)}`, detail: "Composite of eGFR decline, kidney failure, renal or CV death" },
          { type: "bullets", items: [`Events in 9.2% with dapagliflozin and 14.5% with placebo ${c(ckd)}`, "Benefit seen with and without type 2 diabetes"] }] },
      { id: newId(), layout: "content", kicker: "Type 2 diabetes", title: "Cardiovascular outcome trials in type 2 diabetes",
        blocks: [{ type: "forest", rows: [["EMPA-REG OUTCOME, MACE", 0.86, 0.74, 0.99], ["DECLARE-TIMI 58, CV death or HHF", 0.83, 0.73, 0.95]] },
          { type: "text", text: `Hazard ratios with 95% CI ${c(reg)} ${c(dec)}` }] },
      { id: newId(), layout: "content", kicker: "Fair balance", title: "Safety to discuss",
        blocks: [{ type: "bullets", items: [`Genital infections were more frequent with empagliflozin ${c(emp)} ${c(reg)}`,
          `Diabetic ketoacidosis was more common with dapagliflozin: 0.3% vs 0.1% ${c(dec)}`, "Refer to the locally approved prescribing information"] }] },
      { id: newId(), layout: "section", kicker: "Summary", title: "Consistent heart and kidney results across the trials" },
      { id: newId(), layout: "references", title: "References" },
    ],
  };
}

export const demoSearches = [
  { library: "pubmed", query: DEMO_BRIEF.plan.pubmed, total: 1240, retrieved: 200 },
  { library: "europepmc", query: DEMO_BRIEF.plan.europepmc, total: 980, retrieved: 200 },
  { library: "ctgov", query: DEMO_BRIEF.plan.ctgov, total: 310, retrieved: 100 },
];
