/** Every library and connector LuminaMed knows, by category, and how each one connects.
 *  builtin: free, works now. apikey: works once an admin saves the organisation's key. mcp: through the
 *  provider's MCP server (or a bridge), added with its address and key. */
export type Method = "builtin" | "apikey" | "mcp";
export type Entry = { key: string; name: string; about: string; method: Method; keyHelp?: string; keyUrl?: string; note?: string };
export type Category = { name: string; about: string; items: Entry[] };

export const CATALOG: Category[] = [
  { name: "Medical literature", about: "Journals, abstracts and reviews", items: [
    { key: "pubmed", name: "PubMed", about: "MEDLINE journals, with MeSH", method: "builtin" },
    { key: "europepmc", name: "Europe PMC", about: "Journals, full text, grey literature", method: "builtin" },
    { key: "openalex", name: "OpenAlex", about: "250 million works across medicine and science", method: "builtin" },
    { key: "semanticscholar", name: "Semantic Scholar", about: "Biomedical papers with citation counts", method: "builtin" },
    { key: "preprints", name: "Preprints", about: "medRxiv, bioRxiv and others; not peer reviewed", method: "builtin" },
    { key: "cochrane", name: "Cochrane reviews", about: "Systematic reviews, through PubMed", method: "builtin" },
    { key: "core", name: "CORE", about: "Open-access papers from repositories, with full text", method: "apikey", keyHelp: "A free key from CORE", keyUrl: "https://core.ac.uk/services/api" },
  ] },
  { name: "Publishers and licensed databases", about: "Need your organisation's subscription", items: [
    { key: "scopus", name: "Scopus (Elsevier)", about: "Abstracts and citations across journals and conferences", method: "apikey", keyHelp: "An Elsevier API key linked to your Scopus subscription", keyUrl: "https://dev.elsevier.com" },
    { key: "sciencedirect", name: "ScienceDirect (Elsevier)", about: "Elsevier journals and book chapters", method: "apikey", keyHelp: "An Elsevier API key linked to your subscription", keyUrl: "https://dev.elsevier.com" },
    { key: "springer", name: "Springer Nature", about: "Springer, Nature, BMC and Adis journals and books", method: "apikey", keyHelp: "A Springer Nature API key", keyUrl: "https://dev.springernature.com" },
    { key: "wos", name: "Web of Science (Clarivate)", about: "Indexed journals with citation data", method: "apikey", keyHelp: "A Web of Science Starter API key", keyUrl: "https://developer.clarivate.com" },
    { key: "embase", name: "Embase (Elsevier)", about: "Biomedical and drug literature, strong on pharmacology", method: "mcp", note: "Embase's API needs an Elsevier institutional token. Connect it through an MCP server once Elsevier gives you access." },
    { key: "wiley", name: "Wiley Online Library", about: "Wiley journals; full text for papers found elsewhere", method: "mcp", note: "Wiley gives full-text tokens, not a search API. Connect it through an MCP server." },
    { key: "tandf", name: "Taylor & Francis", about: "Taylor & Francis and Routledge journals", method: "mcp" },
    { key: "ovid", name: "Ovid (Wolters Kluwer)", about: "MEDLINE, Embase and journals through Ovid", method: "mcp" },
    { key: "cortellis", name: "Cortellis (Clarivate)", about: "Drug pipelines, deals and regulatory intelligence", method: "mcp" },
    { key: "uptodate", name: "UpToDate and DynaMed", about: "Point-of-care clinical summaries", method: "mcp" },
  ] },
  { name: "Clinical trials", about: "Registries and trial results", items: [
    { key: "ctgov", name: "ClinicalTrials.gov", about: "Registered trials, designs and posted results", method: "builtin" },
    { key: "isrctn", name: "ISRCTN", about: "UK and international trials (a WHO primary registry)", method: "builtin" },
    { key: "ictrp", name: "WHO ICTRP", about: "Trials from every WHO primary registry", method: "mcp", note: "WHO gives its search service to registered partners only." },
    { key: "ctis", name: "EU CTIS", about: "Trials under the EU Clinical Trials Regulation", method: "mcp" },
    { key: "ctri", name: "CTRI India", about: "Clinical Trials Registry of India", method: "mcp", note: "CTRI has no public search service yet." },
  ] },
  { name: "Drugs and safety", about: "Labels, safety reports and regulators", items: [
    { key: "openfda_labels", name: "FDA drug labels", about: "US prescribing information", method: "builtin" },
    { key: "dailymed", name: "DailyMed", about: "Current US labels for each product", method: "builtin" },
    { key: "openfda_events", name: "FDA adverse event reports", about: "Most reported reactions (FAERS); can't show cause", method: "builtin" },
    { key: "drugbank", name: "DrugBank", about: "Drug targets, interactions and pharmacology", method: "mcp" },
    { key: "ema", name: "EMA medicines", about: "European public assessment reports", method: "mcp" },
  ] },
  { name: "Biotech and biomarkers", about: "Targets, proteins, variants and biomarkers", items: [
    { key: "chembl", name: "ChEMBL", about: "Drug molecules, targets and development phase", method: "builtin" },
    { key: "uniprot", name: "UniProt", about: "Proteins and drug targets", method: "builtin" },
    { key: "opentargets", name: "Open Targets", about: "Evidence linking targets and biomarkers to diseases", method: "builtin" },
    { key: "clinvar", name: "ClinVar", about: "Genetic variants and their clinical significance", method: "builtin" },
    { key: "cosmic", name: "COSMIC", about: "Cancer mutations and biomarkers", method: "mcp" },
    { key: "oncokb", name: "OncoKB", about: "Actionable cancer biomarkers", method: "mcp" },
  ] },
  { name: "Connectors: files and references", about: "Bring in your own documents and reference libraries", items: [
    { key: "zotero", name: "Zotero", about: "Search your team's saved references", method: "apikey", keyHelp: "Your Zotero user ID, a colon, then an API key, like 1234567:AbCd", keyUrl: "https://www.zotero.org/settings/keys" },
    { key: "gdrive", name: "Google Drive", about: "Briefs, PDFs and slide templates", method: "mcp" },
    { key: "sharepoint", name: "SharePoint and OneDrive", about: "Company documents and templates", method: "mcp" },
    { key: "dropbox", name: "Dropbox", about: "Shared files", method: "mcp" },
    { key: "mendeley", name: "Mendeley", about: "Reference library", method: "mcp" },
    { key: "endnote", name: "EndNote", about: "Reference library", method: "mcp" },
    { key: "veeva", name: "Veeva Vault PromoMats", about: "Approved claims and MLR submissions", method: "mcp" },
    { key: "notion", name: "Notion", about: "Team notes and plans", method: "mcp" },
  ] },
];
export const KEYED = CATALOG.flatMap((c) => c.items).filter((x) => x.method === "apikey");
export const API_BASE: Record<string, string> = { scopus: "https://api.elsevier.com", sciencedirect: "https://api.elsevier.com", springer: "https://api.springernature.com",
  wos: "https://api.clarivate.com", core: "https://api.core.ac.uk", zotero: "https://api.zotero.org" };
