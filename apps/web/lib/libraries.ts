/** The built-in free libraries, grouped as the research page shows them, with the query each starts from. */
export type Plan = { concepts: { name: string; terms: string[]; mesh?: string[] }[]; pubmed: string; europepmc?: string; ctgov?: string; openalex?: string;
  drugs?: string[]; targets?: string[]; include_types?: string[]; years?: (number | null)[]; questions?: string[] };
export type Lib = { key: string; name: string; group: string; about: string; on: boolean; query: (p: Plan) => string };

const words = (p: Plan) => p.concepts.map((c) => c.terms[0] ?? c.name).join(" ");
const drugs = (p: Plan) => (p.drugs?.length ? p.drugs : [p.concepts[0]?.terms[0] ?? ""]).filter(Boolean);

export const LIBS: Lib[] = [
  { key: "pubmed", name: "PubMed", group: "Medical literature", about: "MEDLINE journals, with MeSH", on: true, query: (p) => p.pubmed },
  { key: "europepmc", name: "Europe PMC", group: "Medical literature", about: "Journals, full text and grey literature", on: true, query: (p) => p.europepmc ?? "" },
  { key: "openalex", name: "OpenAlex", group: "Medical literature", about: "Over 250 million works across medicine, biology and chemistry", on: true, query: (p) => p.openalex ?? words(p) },
  { key: "semanticscholar", name: "Semantic Scholar", group: "Medical literature", about: "Biomedical papers with citation counts; slower", on: false, query: words },
  { key: "preprints", name: "Preprints", group: "Medical literature", about: "medRxiv, bioRxiv and others; not peer reviewed", on: false, query: (p) => p.europepmc ?? words(p) },
  { key: "ctgov", name: "ClinicalTrials.gov", group: "Clinical trials", about: "Registered trials, designs and posted results", on: true, query: (p) => p.ctgov ?? "" },
  { key: "openfda_labels", name: "FDA drug labels", group: "Drugs and safety", about: "US prescribing information: indications, warnings, adverse reactions", on: true, query: (p) => drugs(p).map((d) => `"${d}"`).join(" OR ") },
  { key: "dailymed", name: "DailyMed", group: "Drugs and safety", about: "Current US labels for each product", on: false, query: (p) => drugs(p).slice(0, 2).map((d) => `"${d}"`).join(" ") },
  { key: "openfda_events", name: "FDA adverse event reports", group: "Drugs and safety", about: "Most reported reactions (FAERS); can't show cause", on: false, query: (p) => drugs(p).slice(0, 2).map((d) => `"${d}"`).join(" ") },
  { key: "chembl", name: "ChEMBL", group: "Biotech", about: "Drug molecules, targets and development phase", on: false, query: (p) => drugs(p)[0] ?? "" },
  { key: "uniprot", name: "UniProt", group: "Biotech", about: "Proteins and drug targets", on: false, query: (p) => (p.targets ?? []).join(" OR ") },
];
export const LIB_KEYS = LIBS.map((l) => l.key);
export const libName = (k: string) => LIBS.find((l) => l.key === k)?.name ?? k;
