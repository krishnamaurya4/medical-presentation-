"""More free libraries: scholarly indexes, preprints, drug labels and safety reports, and biotech databases.

Each returns Records like the others, so screening, the search log and citations work the same way.
Drug-label, safety-report and biotech records are reference data, not trials: their publication type says so,
and screening and the writer treat them as context, never as efficacy evidence.
"""
from __future__ import annotations

import re

from ..config import get_settings
from ..models import Access, Author, Record, SearchQuery, SearchResult
from .base import LibraryClient, LibraryError
from .europepmc import EuropePMC


def _year(s) -> int | None:
    m = re.search(r"(19|20)\d{2}", str(s or ""))
    return int(m.group(0)) if m else None


def _plain(q: str) -> str:
    """Boolean and field syntax removed, for APIs that take plain words."""
    q = re.sub(r"\[[^\]]*\]", " ", q)
    q = re.sub(r"\b(AND|OR|NOT)\b", " ", q)
    return " ".join(re.sub(r"[()\"*]", " ", q).split())[:300]


def _first_terms(q: str, n: int = 3) -> list[str]:
    """Quoted phrases first, then words, for drug and target look-ups."""
    phrases = re.findall(r'"([^"]+)"', q)
    words = [w for w in _plain(q).split() if len(w) > 3 and w.lower() not in {"with", "from", "versus", "trial", "study", "patients"}]
    return list(dict.fromkeys([*phrases, *words]))[:n]


def _openalex_abstract(inv: dict | None) -> str:
    if not inv:
        return ""
    pos = {}
    for w, idx in inv.items():
        for i in idx:
            pos[i] = w
    return " ".join(pos[i] for i in sorted(pos))


def parse_openalex(w: dict) -> Record:
    ids = w.get("ids") or {}
    pmid = str(ids.get("pmid") or "").rstrip("/").split("/")[-1]
    doi = (w.get("doi") or "").replace("https://doi.org/", "").lower()
    b = w.get("biblio") or {}
    loc = (w.get("primary_location") or {}).get("source") or {}
    pages = "-".join(x for x in (b.get("first_page"), b.get("last_page")) if x)
    oa = (w.get("open_access") or {}).get("is_oa")
    abstract = _openalex_abstract(w.get("abstract_inverted_index"))
    return Record(
        source="openalex", source_id=str(w.get("id", "")).split("/")[-1], title=(w.get("title") or w.get("display_name") or "").rstrip("."),
        authors=[Author(family=(a.get("author") or {}).get("display_name", "").split(" ")[-1],
                        given=" ".join((a.get("author") or {}).get("display_name", "").split(" ")[:-1])) for a in (w.get("authorships") or [])[:30]],
        journal=loc.get("display_name") or "", year=w.get("publication_year"), volume=str(b.get("volume") or ""), issue=str(b.get("issue") or ""),
        pages=pages, doi=doi, pmid=pmid, abstract=abstract, publication_types=[w.get("type") or ""],
        url=f"https://doi.org/{doi}" if doi else str(w.get("id", "")),
        access=Access.free_full_text if oa else Access.abstract_only if abstract else Access.unknown,
        retracted=bool(w.get("is_retracted")), extra={"cited_by": w.get("cited_by_count", 0)},
    )


class OpenAlex(LibraryClient):
    """OpenAlex: over 250 million works across medicine, biology and chemistry, with citation counts."""
    name = "openalex"
    min_interval = 0.12

    async def search(self, q: SearchQuery) -> SearchResult:
        p = {"search": _plain(q.query) if "[" in q.query else q.query[:500], "per-page": min(100, q.max_results)}
        f = []
        if q.date_from:
            f.append(f"from_publication_date:{q.date_from[:4]}-01-01")
        if q.date_to:
            f.append(f"to_publication_date:{q.date_to[:4]}-12-31")
        if f:
            p["filter"] = ",".join(f)
        if get_settings().contact_email:
            p["mailto"] = get_settings().contact_email
        d = (await self._get("https://api.openalex.org/works", p)).json()
        return SearchResult(library=self.name, query=p["search"], total=int((d.get("meta") or {}).get("count", 0)),
                            records=[parse_openalex(w) for w in d.get("results", [])], url="https://api.openalex.org/works")


def parse_s2(x: dict) -> Record:
    ext = x.get("externalIds") or {}
    names = [a.get("name", "") for a in x.get("authors") or []]
    return Record(
        source="semanticscholar", source_id=x.get("paperId", ""), title=(x.get("title") or "").rstrip("."),
        authors=[Author(family=n.split(" ")[-1], given=" ".join(n.split(" ")[:-1])) for n in names[:30]],
        journal=x.get("venue") or "", year=x.get("year"), doi=str(ext.get("DOI") or "").lower(), pmid=str(ext.get("PubMed") or ""),
        abstract=x.get("abstract") or "", publication_types=x.get("publicationTypes") or [], url=x.get("url") or "",
        access=Access.free_full_text if x.get("isOpenAccess") else Access.abstract_only if x.get("abstract") else Access.unknown,
        extra={"cited_by": x.get("citationCount", 0)},
    )


class SemanticScholar(LibraryClient):
    """Semantic Scholar: biomedical and life-science papers with abstracts and citation counts."""
    name = "semanticscholar"
    min_interval = 1.1  # one request a second without an API key

    async def search(self, q: SearchQuery) -> SearchResult:
        query = _plain(q.query)
        p = {"query": query, "limit": min(100, q.max_results),
             "fields": "title,abstract,year,venue,authors,externalIds,publicationTypes,isOpenAccess,url,citationCount"}
        if q.date_from or q.date_to:
            p["year"] = f"{(q.date_from or '')[:4]}-{(q.date_to or '')[:4]}"
        d = (await self._get("https://api.semanticscholar.org/graph/v1/paper/search", p)).json()
        return SearchResult(library=self.name, query=query, total=int(d.get("total", 0)), records=[parse_s2(x) for x in d.get("data") or []],
                            url="https://api.semanticscholar.org/graph/v1/paper/search")


class Preprints(EuropePMC):
    """medRxiv, bioRxiv, Research Square and other preprint servers, through Europe PMC. Not peer reviewed."""
    name = "preprints"

    async def search(self, q: SearchQuery) -> SearchResult:
        res = await super().search(q.model_copy(update={"query": f"({q.query}) AND SRC:PPR"}))
        for r in res.records:
            r.source = "preprints"
            if "Preprint" not in r.publication_types:
                r.publication_types.append("Preprint")
        return res.model_copy(update={"library": self.name})


async def _fda(c: LibraryClient, url: str, params: dict):
    """openFDA answers 404 when nothing matches; that is an empty result, not an error."""
    try:
        return await c._get(url, params)
    except LibraryError as e:
        if "HTTP 404" in str(e):
            return None
        raise


def _of(x: dict, k: str) -> str:
    v = (x.get("openfda") or {}).get(k) or []
    return ", ".join(v[:2]) if isinstance(v, list) else str(v)


def _sec(x: dict, k: str, n: int) -> str:
    v = x.get(k) or []
    return " ".join(v)[:n] if isinstance(v, list) else str(v)[:n]


def parse_label(x: dict) -> Record:
    brand, generic, maker = _of(x, "brand_name"), _of(x, "generic_name"), _of(x, "manufacturer_name")
    setid = x.get("set_id", "") or x.get("id", "")
    parts = [("Indications", _sec(x, "indications_and_usage", 1500)), ("Boxed warning", _sec(x, "boxed_warning", 800)),
             ("Warnings", _sec(x, "warnings_and_cautions", 1200) or _sec(x, "warnings", 1200)), ("Adverse reactions", _sec(x, "adverse_reactions", 1500))]
    return Record(
        source="openfda_label", source_id=setid, title=f"{brand or generic} ({generic.lower()}) US prescribing information".strip(),
        authors=[Author(family=maker)] if maker else [], journal="US FDA drug label", year=_year(x.get("effective_time")),
        abstract=" ".join(f"{h}: {t}" for h, t in parts if t), publication_types=["Drug label"],
        url=f"https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid={setid}", access=Access.free_full_text,
        extra={"generic": generic, "brand": brand, "kind": "label"},
    )


class OpenFdaLabels(LibraryClient):
    """openFDA drug labels: indications, boxed warnings, warnings and adverse reactions from US prescribing information."""
    name = "openfda_labels"
    min_interval = 0.3

    async def search(self, q: SearchQuery) -> SearchResult:
        terms = _first_terms(q.query) or [q.query[:80]]
        s = " OR ".join(f'openfda.generic_name:"{t}" OR openfda.brand_name:"{t}"' for t in terms)
        r = await _fda(self, "https://api.fda.gov/drug/label.json", {"search": s, "limit": min(50, q.max_results)})
        if r is None:
            return SearchResult(library=self.name, query=s, total=0, records=[], url="https://api.fda.gov/drug/label.json")
        d = r.json()
        return SearchResult(library=self.name, query=s, total=int(((d.get("meta") or {}).get("results") or {}).get("total", 0)),
                            records=[parse_label(x) for x in d.get("results", [])], url="https://api.fda.gov/drug/label.json")


class OpenFdaEvents(LibraryClient):
    """FDA adverse event reports (FAERS): the reactions most often reported for a drug. Reports don't show the drug caused them."""
    name = "openfda_events"
    min_interval = 0.3

    async def search(self, q: SearchQuery) -> SearchResult:
        out, url = [], "https://api.fda.gov/drug/event.json"
        terms = _first_terms(q.query, 2) or [q.query[:80]]
        for t in terms:
            s = f'patient.drug.openfda.generic_name:"{t}"'
            r = await _fda(self, url, {"search": s, "count": "patient.reaction.reactionmeddrapt.exact", "limit": 25})
            if r is None:
                continue
            top = r.json().get("results", [])
            if not top:
                continue
            listing = "; ".join(f"{x['term'].capitalize()} {x['count']}" for x in top)
            out.append(Record(
                source="openfda_events", source_id=f"faers:{t.lower()}", title=f"FDA adverse event reports for {t}: most reported reactions",
                journal="FDA Adverse Event Reporting System (FAERS)",
                abstract=(f"Number of spontaneous reports listing each reaction for {t}: {listing}. Spontaneous reports can't show "
                          "that a drug caused an event, and counts can't be used as incidence."),
                publication_types=["Adverse event reports"], url=f"https://open.fda.gov/apis/drug/event/", access=Access.free_full_text,
                extra={"kind": "safety_reports", "drug": t}))
        return SearchResult(library=self.name, query=" | ".join(terms), total=len(out), records=out, url=url)


class DailyMed(LibraryClient):
    """DailyMed (US National Library of Medicine): current labels for prescription and over-the-counter medicines."""
    name = "dailymed"
    min_interval = 0.25

    async def search(self, q: SearchQuery) -> SearchResult:
        terms = _first_terms(q.query, 2) or [q.query[:80]]
        recs, total = [], 0
        for t in terms:
            d = (await self._get("https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json", {"drug_name": t, "pagesize": min(50, q.max_results)})).json()
            total += int((d.get("metadata") or {}).get("total_elements", 0) or 0)
            for x in d.get("data", []):
                recs.append(Record(source="dailymed", source_id=x.get("setid", ""), title=(x.get("title") or "").strip(), journal="DailyMed label",
                                   year=_year(x.get("published_date")), publication_types=["Drug label"], access=Access.free_full_text,
                                   url=f"https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid={x.get('setid', '')}", extra={"kind": "label"}))
        return SearchResult(library=self.name, query=" | ".join(terms), total=total, records=recs, url="https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json")


class ChEMBL(LibraryClient):
    """ChEMBL (EMBL-EBI): drug molecules, their targets, development phase and indications."""
    name = "chembl"
    min_interval = 0.2

    async def search(self, q: SearchQuery) -> SearchResult:
        term = (_first_terms(q.query, 1) or [_plain(q.query)])[0]
        d = (await self._get("https://www.ebi.ac.uk/chembl/api/data/molecule/search.json", {"q": term, "limit": min(30, q.max_results)})).json()
        recs = []
        for m in d.get("molecules", []):
            cid, name = m.get("molecule_chembl_id", ""), m.get("pref_name") or m.get("molecule_chembl_id", "")
            props = m.get("molecule_properties") or {}
            facts = [f"Type: {m.get('molecule_type') or 'not given'}", f"Highest development phase: {m.get('max_phase')}",
                     f"First approval: {m.get('first_approval') or 'none recorded'}", f"Indication class: {m.get('indication_class') or 'not given'}",
                     f"Molecular weight: {props.get('full_mwt') or 'not given'}"]
            recs.append(Record(source="chembl", source_id=cid, title=f"{str(name).title()} ({cid}): ChEMBL compound record", journal="ChEMBL",
                               year=m.get("first_approval"), abstract=". ".join(facts) + ".", publication_types=["Database record"],
                               url=f"https://www.ebi.ac.uk/chembl/compound_report_card/{cid}/", access=Access.free_full_text, extra={"kind": "compound"}))
        return SearchResult(library=self.name, query=term, total=int((d.get("page_meta") or {}).get("total_count", len(recs))), records=recs,
                            url="https://www.ebi.ac.uk/chembl/api/data/molecule/search.json")


class UniProt(LibraryClient):
    """UniProt: reviewed protein records (drug targets, genes, function)."""
    name = "uniprot"
    min_interval = 0.2

    async def search(self, q: SearchQuery) -> SearchResult:
        term = _plain(q.query)
        r = await self._get("https://rest.uniprot.org/uniprotkb/search",
                            {"query": f"({term}) AND reviewed:true", "size": min(25, q.max_results), "format": "json",
                             "fields": "accession,protein_name,gene_names,organism_name,cc_function"})
        recs = []
        for x in r.json().get("results", []):
            acc = x.get("primaryAccession", "")
            name = (((x.get("proteinDescription") or {}).get("recommendedName") or {}).get("fullName") or {}).get("value", acc)
            gene = ((x.get("genes") or [{}])[0].get("geneName") or {}).get("value", "")
            org = (x.get("organism") or {}).get("scientificName", "")
            fn = " ".join(t.get("value", "") for c in x.get("comments", []) if c.get("commentType") == "FUNCTION" for t in c.get("texts", []))
            recs.append(Record(source="uniprot", source_id=acc, title=f"{name}{f' ({gene})' if gene else ''}, {org}: UniProt entry {acc}", journal="UniProtKB",
                               abstract=fn[:2000], publication_types=["Database record"], url=f"https://www.uniprot.org/uniprotkb/{acc}/entry",
                               access=Access.free_full_text, extra={"kind": "protein", "gene": gene}))
        return SearchResult(library=self.name, query=f"({term}) AND reviewed:true", total=int(r.headers.get("x-total-results", len(recs))),
                            records=recs, url="https://rest.uniprot.org/uniprotkb/search")
