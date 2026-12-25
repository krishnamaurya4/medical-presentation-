/** Ready-made deck templates for every common pharma, medical, CRO and hospital deck. Each sets the look and the slide plan the agents follow. */
export type Tpl = {
  key: string; name: string; group: string; for: string; about: string;
  palette: string; fonts: string; slides: number;
  plan: string[];         // the slide plan, in order; the writing agent fills each from the evidence
  rules: string[];        // what this kind of deck must do
};

export const GROUPS = ["Medical affairs", "Commercial and brand", "Education and CME", "Clinical research and CRO", "Hospital and payer", "Regulatory"];

export const TEMPLATES: Tpl[] = [
  // Medical affairs
  { key: "sci-exchange", name: "Scientific exchange", group: "Medical affairs", for: "MSL to HCP", about: "Balanced, non-promotional data discussion for MSL meetings.", palette: "Teal and coral", fonts: "Modern", slides: 10,
    plan: ["Cover", "Disclaimer: for scientific exchange, on-label context", "Disease burden and unmet need", "Mechanism of action", "Pivotal trial design", "Primary endpoint results (chart)", "Key secondary and subgroup results (forest)", "Safety and tolerability", "Summary and open questions", "References"],
    rules: ["Non-promotional, balanced tone", "Include limitations of the data", "Fair-balance safety slide is required"] },
  { key: "moa", name: "Mechanism of action deep dive", group: "Medical affairs", for: "HCPs and internal teams", about: "Explains how the molecule works, step by step, with a pathway diagram.", palette: "Clinical blue", fonts: "Modern", slides: 8,
    plan: ["Cover", "Pathophysiology in brief", "Target and pathway (diagram)", "Mechanism step by step", "Pharmacokinetics and dosing basics", "Clinical evidence that the mechanism matters", "Safety linked to mechanism", "References"],
    rules: ["Use a diagram for the pathway", "Only label-supported dosing"] },
  { key: "trial-results", name: "Clinical trial results", group: "Medical affairs", for: "HCPs, KOLs, internal", about: "One trial, told clearly: design, population, endpoints, results, safety.", palette: "Slate", fonts: "Clean", slides: 10,
    plan: ["Cover", "Trial at a glance (study design steps)", "Baseline characteristics (table)", "Primary endpoint (chart)", "Secondary endpoints", "Subgroups (forest plot)", "Safety (table of adverse events)", "Strengths and limitations", "Conclusions", "References"],
    rules: ["Report absolute and relative effects", "State confidence intervals", "Name the limitations"] },
  { key: "congress", name: "Congress highlights", group: "Medical affairs", for: "Field teams and HCPs", about: "Key new data from a congress, one study per slide.", palette: "Plum", fonts: "Modern", slides: 9,
    plan: ["Cover with congress name and dates", "What's new at a glance (info tiles)", "Study highlight 1", "Study highlight 2", "Study highlight 3", "Guideline or practice updates", "What it means for practice", "Questions to discuss", "References"],
    rules: ["Mark data as presented at the congress, not peer-reviewed, where true"] },
  { key: "journal-club", name: "Journal club", group: "Medical affairs", for: "Clinicians and trainees", about: "Critical appraisal of one paper: PICO, methods, results, bias, verdict.", palette: "Forest", fonts: "Classic", slides: 9,
    plan: ["Cover with the paper's citation", "Clinical question (PICO)", "Methods", "Results (chart)", "Risk of bias", "Strengths and weaknesses", "Applicability", "Verdict and discussion points", "References"],
    rules: ["Appraise critically, don't promote"] },
  { key: "adboard", name: "Advisory board", group: "Medical affairs", for: "KOL advisory board", about: "Frames the questions you want expert advice on, with just enough data.", palette: "Berry", fonts: "Modern", slides: 9,
    plan: ["Cover", "Objectives of the meeting", "Disease landscape", "Current treatment pathway (steps)", "Key data to discuss", "Discussion question 1", "Discussion question 2", "Discussion question 3", "Summary and next steps"],
    rules: ["Questions, not conclusions", "Leave room for discussion on each question slide"] },
  // Commercial
  { key: "launch", name: "Product launch (internal)", group: "Commercial and brand", for: "Brand and sales teams", about: "Launch story: market, patient, product, evidence, positioning, plan.", palette: "Teal and coral", fonts: "Modern", slides: 12,
    plan: ["Cover", "Market and patient need", "Patient journey (steps)", "The product at a glance (info tiles)", "Mechanism of action", "Key efficacy evidence (chart)", "Safety profile", "Positioning versus competitors (table)", "Target customers", "Launch timeline (steps)", "Key messages", "References"],
    rules: ["Claims only within approved indications", "Internal use only footer"] },
  { key: "sales-training", name: "Sales force training", group: "Commercial and brand", for: "Medical representatives", about: "Teaches the disease, product and approved messages, with checks.", palette: "Clinical blue", fonts: "Clean", slides: 12,
    plan: ["Cover", "Learning objectives", "Disease basics", "How the product works", "Approved indications and dosing", "Key evidence (chart)", "Safety and how to discuss it", "Approved key messages", "Handling common questions", "Do's and don'ts (compare)", "Quick quiz", "References"],
    rules: ["Only approved messages", "Include the full safety information summary"] },
  { key: "competitor", name: "Competitor landscape", group: "Commercial and brand", for: "Brand and strategy teams", about: "Side-by-side view of the treatment options and their evidence.", palette: "Slate", fonts: "Clean", slides: 8,
    plan: ["Cover", "Treatment landscape overview", "Comparison of mechanisms (table)", "Efficacy across trials (chart, with caution on cross-trial comparison)", "Safety comparison (table)", "Dosing and convenience", "Implications", "References"],
    rules: ["Warn that cross-trial comparisons are indirect", "Internal use only"] },
  // Education
  { key: "cme", name: "CME / CPD lecture", group: "Education and CME", for: "Accredited education", about: "Independent, learning-objective led lecture with disclosures and a quiz.", palette: "Forest", fonts: "Classic", slides: 12,
    plan: ["Cover", "Faculty disclosures", "Learning objectives", "Case to start", "Epidemiology and burden", "Diagnosis", "Guideline-based management (steps)", "Evidence for treatment options (chart)", "Safety considerations", "Case resolved", "Key take-aways and quiz", "References"],
    rules: ["Independent and non-promotional: use generic names", "Disclosures slide is required", "Learning objectives must be measurable"] },
  { key: "patient-ed", name: "Patient education", group: "Education and CME", for: "Patients and carers", about: "Plain language, large visuals, what to do and when to get help.", palette: "Berry", fonts: "Clean", slides: 8,
    plan: ["Cover", "What is the condition (in plain words)", "What causes it (diagram)", "Treatment options", "Living with it day to day (info tiles)", "When to call your doctor", "Questions to ask your doctor", "Where to learn more"],
    rules: ["Plain language, reading age about 11", "No product promotion", "Short sentences and big numbers"] },
  { key: "grand-rounds", name: "Grand rounds / case-based", group: "Education and CME", for: "Hospital clinicians", about: "A real-style case walked through with the evidence at each decision.", palette: "Slate", fonts: "Classic", slides: 10,
    plan: ["Cover", "The case: presentation", "Investigations (table)", "Differential diagnosis", "Decision point 1 and the evidence", "Decision point 2 and the evidence", "Outcome", "Lessons learned", "Discussion", "References"],
    rules: ["De-identify the case", "Evidence for each decision"] },
  { key: "nurse-training", name: "Nurse or pharmacist training", group: "Education and CME", for: "Nurses and pharmacists", about: "Practical: administration, monitoring, side effects, counselling.", palette: "Clinical blue", fonts: "Clean", slides: 9,
    plan: ["Cover", "Learning objectives", "The medicine at a glance", "Preparation and administration (steps)", "Monitoring", "Managing side effects (table)", "Patient counselling points", "Quick check", "References"],
    rules: ["Follow the label exactly for administration"] },
  // Clinical research
  { key: "investigator", name: "Investigator meeting", group: "Clinical research and CRO", for: "Investigators and site staff", about: "Study rationale, design, eligibility, procedures and safety reporting.", palette: "Teal and coral", fonts: "Clean", slides: 12,
    plan: ["Cover", "Study rationale", "Study design (steps)", "Objectives and endpoints (table)", "Key inclusion criteria", "Key exclusion criteria", "Visit schedule (table)", "Investigational product handling", "Safety reporting timelines (steps)", "Data entry and queries", "Recruitment tips", "Contacts"],
    rules: ["Match the protocol exactly", "SAE reporting timelines must be explicit"] },
  { key: "siv", name: "Site initiation visit", group: "Clinical research and CRO", for: "Site teams", about: "Everything a site needs before the first patient: GCP, procedures, logs.", palette: "Forest", fonts: "Clean", slides: 11,
    plan: ["Cover", "Agenda", "Study overview", "Roles and delegation", "Informed consent process (steps)", "Eligibility", "Study procedures by visit", "IP storage and accountability", "AE and SAE reporting", "Essential documents and monitoring", "Questions"],
    rules: ["ICH GCP aligned", "No efficacy claims"] },
  { key: "bid-defence", name: "Bid defence / feasibility", group: "Clinical research and CRO", for: "Sponsors (CRO pitch)", about: "Why your team can run this study: capability, countries, timelines, risks.", palette: "Plum", fonts: "Modern", slides: 10,
    plan: ["Cover", "Understanding of the study", "Our approach (steps)", "Country and site strategy (table)", "Recruitment plan and evidence (chart)", "Timelines (steps)", "Team", "Risks and mitigations (table)", "Quality and compliance", "Why us"],
    rules: ["Evidence for recruitment estimates", "Name the risks honestly"] },
  { key: "dsmb", name: "Data review / DSMB", group: "Clinical research and CRO", for: "Safety committees", about: "Enrolment, safety and efficacy data laid out for a review meeting.", palette: "Slate", fonts: "Classic", slides: 9,
    plan: ["Cover", "Study status and enrolment (chart)", "Disposition (table)", "Exposure", "Adverse events overview (table)", "Serious adverse events", "Deaths and discontinuations", "Efficacy snapshot if in charter", "Questions for the committee"],
    rules: ["Blinded or unblinded status stated on every slide", "Tables over prose"] },
  // Hospital and payer
  { key: "formulary", name: "Formulary submission", group: "Hospital and payer", for: "Pharmacy and therapeutics committee", about: "Clinical and economic case for adding a medicine to a hospital formulary.", palette: "Clinical blue", fonts: "Classic", slides: 10,
    plan: ["Cover", "Request summary", "Clinical need in our hospital", "Product and indication", "Efficacy evidence (chart)", "Safety evidence", "Comparison with current options (table)", "Cost and budget impact (table)", "Proposed use criteria", "References"],
    rules: ["Local cost data clearly labelled as estimates", "Balanced comparison"] },
  { key: "value-story", name: "Payer value story", group: "Hospital and payer", for: "Payers and HTA", about: "Burden, unmet need, clinical value, economic value and budget impact.", palette: "Teal and coral", fonts: "Clean", slides: 10,
    plan: ["Cover", "Burden of disease (stat cards)", "Unmet need", "Clinical value (chart)", "Patient-reported outcomes", "Economic value", "Budget impact (table)", "Real-world evidence", "Value summary", "References"],
    rules: ["Separate trial data from modelled estimates"] },
  { key: "quality-review", name: "Hospital quality review", group: "Hospital and payer", for: "Hospital management", about: "Audit results, gaps and an improvement plan.", palette: "Forest", fonts: "Clean", slides: 8,
    plan: ["Cover", "Scope of the review", "Key metrics (stat cards)", "Trends (chart)", "Gaps found (table)", "Root causes", "Improvement plan (steps)", "Next review"],
    rules: ["Numbers with their period and source"] },
  // Regulatory
  { key: "reg-meeting", name: "Regulatory meeting", group: "Regulatory", for: "Pre-submission or authority meeting", about: "Product, data package, questions for the agency and proposed answers.", palette: "Slate", fonts: "Classic", slides: 10,
    plan: ["Cover", "Purpose of the meeting", "Product overview", "Development programme (steps)", "Key clinical data (chart)", "Safety summary", "Question 1 and our position", "Question 2 and our position", "Proposed next steps", "References"],
    rules: ["Factual, no promotional wording", "Each question has the company's proposed position"] },
];

export const tplByKey = (k?: string) => TEMPLATES.find((t) => t.key === k);

import type { Block, Deck, Slide, Theme } from "./deck";

/** A sample deck that shows a template's whole slide plan, with placeholder content, so it can be judged before use. */
export function sampleDeck(name: string, plan: string[], theme: Theme, client = "Your company"): Deck {
  const S = "Sample";
  const block = (p: string): Block[] => {
    const l = p.toLowerCase();
    if (/forest|subgroup/.test(l)) return [{ type: "forest", rows: [["Overall", 0.74, 0.65, 0.85], ["Age ≥65", 0.77, 0.64, 0.92], ["Diabetes", 0.75, 0.63, 0.9]] }];
    if (/chart|result|endpoint|efficacy|enrolment|trend|burden|evidence for/.test(l)) return [{ type: "chart", kind: "column", title: S, unit: "%", labels: ["Treatment", "Control"], series: [{ name: S, values: [16.3, 21.2] }], show_values: true }];
    if (/table|baseline|characteristics|comparison|schedule|budget|adverse|disposition|gaps|risks|endpoints/.test(l)) return [{ type: "table", header: true, rows: [["", "Group A", "Group B"], ["Row one", "—", "—"], ["Row two", "—", "—"]] }];
    if (/steps|design|pathway|timeline|process|journey|administration|approach|programme|plan|management/.test(l)) return [{ type: "steps", items: [{ title: "Step one", detail: S }, { title: "Step two", detail: S }, { title: "Step three", detail: S }] }];
    if (/stat|key metrics|at a glance|summary|take-away|conclusion|value/.test(l)) return [{ type: "info", kind: "kpi", items: [{ t: "Key point", v: "00%", icon: "chart" }, { t: "Key point", v: "0.00", icon: "heart" }, { t: "Key point", v: "00", icon: "people" }] }];
    if (/safety|tolerab|side effect/.test(l)) return [{ type: "bullets", items: ["Most common adverse events", "Serious adverse events", "Discontinuations"] }];
    if (/question|discussion/.test(l)) return [{ type: "text", text: "A question for the audience to discuss." }];
    if (/diagram|mechanism|cause|target/.test(l)) return [{ type: "info", kind: "steps", items: [{ t: "Target", icon: "pill" }, { t: "Effect", icon: "drop" }, { t: "Outcome", icon: "check" }] }];
    return [{ type: "bullets", items: ["First point", "Second point", "Third point"] }];
  };
  const slides: Slide[] = plan.map((p, i): Slide => {
    const title = p.replace(/\s*\(.*\)$/, "");
    if (i === 0 || /^cover/i.test(p)) return { layout: "cover", kicker: name, title: name, subtitle: "Your topic, audience and date", background: "dark" };
    if (/^references|contacts|where to learn more/i.test(p)) return { layout: "references", title };
    if (/^section/i.test(p)) return { layout: "section", kicker: name, title: "Section title", background: "dark" };
    if (/disclaimer|disclosure|objectives of the meeting|agenda|purpose/i.test(p)) return { layout: "content", kicker: S, title, blocks: [{ type: "bullets", items: ["First item", "Second item", "Third item"] }] };
    return { layout: "content", kicker: S, title, blocks: block(p) };
  });
  return { title: name, client, theme, draft: false, slides };
}
