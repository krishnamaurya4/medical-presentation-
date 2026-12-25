"""Libraries reached with the organisation's own API key (stored in Supabase Vault, sent only for one search),
plus free biomarker and registry sources. Each returns Records like the built-in libraries."""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET

from ..models import Access, Author, Record, SearchQuery, SearchResult
from .base import LibraryClient, LibraryError
from .more import _first_terms, _plain, _year
from .pubmed import PubMed


def _au(name: str) -> Author:
    name = name.strip()
    if "," in name:
        fam, giv = name.split(",", 1)
        return Author(family=fam.strip(), given=giv.strip())
    parts = name.split(" ")
    return Author(family=parts[-1], given=" ".join(parts[:-1]))


class KeyedClient(LibraryClient):
    """A library that needs an API key. The key is passed per search and never stored here."""
    needs_key = True

    def __init__(self, client=None, key: str = ""):
        super().__init__(client)
        self.key = (key or "").strip()

    def _need(self):
        if not self.key:
            raise LibraryError(f"{self.name}: add your API key on the Libraries page first")


class Scopus(KeyedClient):
    """Elsevier Scopus: abstracts and citations across journals, books and conferences."""
    name = "scopus"
    min_interval = 0.2

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        query = q.query if re.search(r"TITLE-ABS-KEY|AND|OR", q.query) else f"TITLE-ABS-KEY({_plain(q.query)})"
        if q.date_from:
            query += f" AND PUBYEAR > {int(q.date_from[:4]) - 1}"
        self.client.headers["X-ELS-APIKey"] = self.key
        d = (await self._get("https://api.elsevier.com/content/search/scopus", {"query": query, "count": min(25, q.max_results), "view": "STANDARD"})).json()
        sr = d.get("search-results") or {}
        recs = []
        for e in sr.get("entry") or []:
            if e.get("error"):
                continue
            doi = (e.get("prism:doi") or "").lower()
            recs.append(Record(source="scopus", source_id=str(e.get("dc:identifier", "")).replace("SCOPUS_ID:", ""), title=e.get("dc:title", ""),
                               authors=[_au(e["dc:creator"])] if e.get("dc:creator") else [], journal=e.get("prism:publicationName", ""),
                               year=_year(e.get("prism:coverDate")), volume=str(e.get("prism:volume") or ""), issue=str(e.get("prism:issueIdentifier") or ""),
                               pages=e.get("prism:pageRange") or "", doi=doi, pmid=str(e.get("pubmed-id") or ""),
                               publication_types=[e.get("subtypeDescription") or ""], url=f"https://doi.org/{doi}" if doi else "",
                               access=Access.unknown, extra={"cited_by": int(e.get("citedby-count") or 0)}))
        return SearchResult(library=self.name, query=query, total=int(sr.get("opensearch:totalResults") or 0), records=recs, url="https://api.elsevier.com/content/search/scopus")


class ScienceDirect(KeyedClient):
    """Elsevier ScienceDirect: full-text articles and book chapters from Elsevier journals."""
    name = "sciencedirect"
    min_interval = 0.2

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        body = {"qs": _plain(q.query), "display": {"show": min(25, q.max_results)}}
        if q.date_from or q.date_to:
            body["date"] = f"{(q.date_from or '1900')[:4]}-{(q.date_to or '2100')[:4]}"
        try:
            r = await self.client.put("https://api.elsevier.com/content/search/sciencedirect", json=body,
                                      headers={"X-ELS-APIKey": self.key, "Accept": "application/json"})
        except Exception as e:
            raise LibraryError(f"{self.name}: {e}") from e
        if r.status_code >= 400:
            raise LibraryError(f"{self.name}: HTTP {r.status_code}")
        d = r.json()
        recs = [Record(source="sciencedirect", source_id=x.get("pii", ""), title=x.get("title", ""), journal=x.get("sourceTitle", ""),
                       year=_year(x.get("publicationDate")), doi=(x.get("doi") or "").lower(), pages=f"{(x.get('pages') or {}).get('first', '')}",
                       authors=[_au(a.get("name", "")) for a in x.get("authors") or [] if a.get("name")], url=x.get("uri", ""),
                       access=Access.free_full_text if x.get("openAccess") else Access.paid) for x in d.get("results") or []]
        return SearchResult(library=self.name, query=body["qs"], total=int(d.get("resultsFound") or 0), records=recs, url="https://api.elsevier.com/content/search/sciencedirect")


class SpringerNature(KeyedClient):
    """Springer Nature: journals and books from Springer, Nature, BMC and Adis."""
    name = "springer"
    min_interval = 0.5

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        query = _plain(q.query)
        d = (await self._get("https://api.springernature.com/meta/v2/json", {"q": query, "p": min(25, q.max_results), "api_key": self.key})).json()
        recs = []
        for x in d.get("records") or []:
            doi = (x.get("doi") or "").lower()
            ab = x.get("abstract") or ""
            if isinstance(ab, dict):
                ab = " ".join(str(v) for v in ab.values())
            recs.append(Record(source="springer", source_id=doi or x.get("identifier", ""), title=x.get("title", ""), journal=x.get("publicationName", ""),
                               year=_year(x.get("publicationDate")), volume=str(x.get("volume") or ""), issue=str(x.get("number") or ""),
                               pages="-".join(p for p in (x.get("startingPage"), x.get("endingPage")) if p), doi=doi, abstract=re.sub(r"<[^>]+>", " ", str(ab)).strip(),
                               authors=[_au(c.get("creator", "")) for c in x.get("creators") or [] if c.get("creator")],
                               url=f"https://doi.org/{doi}" if doi else "", access=Access.free_full_text if x.get("openaccess") == "true" else Access.abstract_only))
        total = int(((d.get("result") or [{}])[0] or {}).get("total") or len(recs))
        return SearchResult(library=self.name, query=query, total=total, records=recs, url="https://api.springernature.com/meta/v2/json")


class WebOfScience(KeyedClient):
    """Clarivate Web of Science (Starter API): indexed journals with citation data."""
    name = "wos"
    min_interval = 1.0

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        query = q.query if re.match(r"^[A-Z]{2}=", q.query) else f"TS=({_plain(q.query)})"
        if q.date_from:
            query += f" AND PY=({q.date_from[:4]}-{(q.date_to or '2100')[:4]})"
        self.client.headers["X-ApiKey"] = self.key
        d = (await self._get("https://api.clarivate.com/apis/wos-starter/v1/documents", {"q": query, "limit": min(50, q.max_results), "db": "WOS"})).json()
        recs = []
        for h in d.get("hits") or []:
            src, ids = h.get("source") or {}, h.get("identifiers") or {}
            doi = (ids.get("doi") or "").lower()
            recs.append(Record(source="wos", source_id=h.get("uid", ""), title=h.get("title", ""), journal=src.get("sourceTitle", ""),
                               year=src.get("publishYear"), volume=str(src.get("volume") or ""), issue=str(src.get("issue") or ""),
                               pages=str((src.get("pages") or {}).get("range") or ""), doi=doi, pmid=str(ids.get("pmid") or ""),
                               authors=[_au(a.get("wosStandard") or a.get("displayName", "")) for a in ((h.get("names") or {}).get("authors") or [])[:30]],
                               publication_types=h.get("types") or [], url=f"https://doi.org/{doi}" if doi else ""))
        return SearchResult(library=self.name, query=query, total=int((d.get("metadata") or {}).get("total") or 0), records=recs, url="https://api.clarivate.com/apis/wos-starter/v1/documents")


class Core(KeyedClient):
    """CORE: open-access research papers from repositories worldwide, with full text."""
    name = "core"
    min_interval = 1.0

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        query = _plain(q.query)
        self.client.headers["Authorization"] = f"Bearer {self.key}"
        d = (await self._get("https://api.core.ac.uk/v3/search/works", {"q": query, "limit": min(50, q.max_results)})).json()
        recs = [Record(source="core", source_id=str(x.get("id", "")), title=x.get("title", "") or "", year=x.get("yearPublished"), doi=(x.get("doi") or "").lower(),
                       authors=[_au(a.get("name", "")) for a in x.get("authors") or [] if a.get("name")][:30], journal=x.get("publisher") or "",
                       abstract=x.get("abstract") or "", url=x.get("downloadUrl") or "", access=Access.free_full_text) for x in d.get("results") or []]
        return SearchResult(library=self.name, query=query, total=int(d.get("totalHits") or 0), records=recs, url="https://api.core.ac.uk/v3/search/works")


class Zotero(KeyedClient):
    """Zotero: the team's own reference library. Key format: user ID, a colon, then the API key."""
    name = "zotero"
    min_interval = 0.3

    async def search(self, q: SearchQuery) -> SearchResult:
        self._need()
        uid, _, key = self.key.partition(":")
        if not uid.isdigit() or not key:
            raise LibraryError("zotero: the key must be your Zotero user ID, a colon, then the API key")
        self.client.headers["Zotero-API-Key"] = key
        query = _plain(q.query)
        r = await self._get(f"https://api.zotero.org/users/{uid}/items", {"q": query, "qmode": "everything", "format": "json", "limit": min(50, q.max_results), "itemType": "-attachment || note"})
        recs = []
        for it in r.json():
            d = it.get("data") or {}
            doi = (d.get("DOI") or "").lower()
            recs.append(Record(source="zotero", source_id=it.get("key", ""), title=d.get("title", ""), journal=d.get("publicationTitle") or d.get("bookTitle") or "",
                               year=_year(d.get("date")), volume=str(d.get("volume") or ""), issue=str(d.get("issue") or ""), pages=str(d.get("pages") or ""),
                               doi=doi, abstract=d.get("abstractNote") or "", url=d.get("url") or (f"https://doi.org/{doi}" if doi else ""),
                               authors=[Author(family=c.get("lastName") or c.get("name", ""), given=c.get("firstName", "")) for c in d.get("creators") or []][:30],
                               publication_types=[d.get("itemType", "")]))
        return SearchResult(library=self.name, query=query, total=int(r.headers.get("Total-Results", len(recs))), records=recs, url="https://api.zotero.org")


# ---- free biomarker, registry and evidence-synthesis sources

class Cochrane(PubMed):
    """Cochrane systematic reviews, searched through PubMed."""
    name = "cochrane"

    async def search(self, q: SearchQuery) -> SearchResult:
        res = await super().search(q.model_copy(update={"query": f'({q.query}) AND "Cochrane Database Syst Rev"[Journal]'}))
        for r in res.records:
            r.source = "cochrane"
        return res.model_copy(update={"library": self.name})


class OpenTargets(LibraryClient):
    """Open Targets: evidence linking drug targets and biomarkers to diseases."""
    name = "opentargets"
    min_interval = 0.3

    async def search(self, q: SearchQuery) -> SearchResult:
        term = " ".join(_first_terms(q.query, 2)) or _plain(q.query)
        gql = {"query": "query($q:String!){search(queryString:$q,entityNames:[\"target\",\"disease\",\"drug\"],page:{index:0,size:15}){total hits{id name entity description}}}",
               "variables": {"q": term}}
        try:
            r = await self.client.post("https://api.platform.opentargets.org/api/v4/graphql", json=gql)
        except Exception as e:
            raise LibraryError(f"{self.name}: {e}") from e
        if r.status_code >= 400:
            raise LibraryError(f"{self.name}: HTTP {r.status_code}")
        s = ((r.json().get("data") or {}).get("search")) or {}
        recs = [Record(source="opentargets", source_id=h["id"], title=f"{h.get('name', '')} ({h.get('entity', '')}): Open Targets record", journal="Open Targets Platform",
                       abstract=(h.get("description") or "")[:2000], publication_types=["Database record"], access=Access.free_full_text,
                       url=f"https://platform.opentargets.org/{h.get('entity', 'target')}/{h['id']}", extra={"kind": h.get("entity")}) for h in s.get("hits") or [] if h.get("id")]
        return SearchResult(library=self.name, query=term, total=int(s.get("total") or 0), records=recs, url="https://api.platform.opentargets.org/api/v4/graphql")


class ClinVar(LibraryClient):
    """ClinVar (NCBI): genetic variants and their clinical significance."""
    name = "clinvar"
    min_interval = 0.34

    async def search(self, q: SearchQuery) -> SearchResult:
        term = _plain(q.query)
        base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
        es = (await self._get(f"{base}/esearch.fcgi", {"db": "clinvar", "term": term, "retmax": min(20, q.max_results), "retmode": "json"})).json().get("esearchresult", {})
        ids = es.get("idlist") or []
        recs = []
        if ids:
            sm = (await self._get(f"{base}/esummary.fcgi", {"db": "clinvar", "id": ",".join(ids), "retmode": "json"})).json().get("result", {})
            for i in ids:
                x = sm.get(i) or {}
                sig = (x.get("germline_classification") or x.get("clinical_significance") or {}).get("description", "")
                genes = ", ".join(g.get("symbol", "") for g in x.get("genes") or [])
                traits = "; ".join(t.get("trait_name", "") for t in (x.get("germline_classification") or {}).get("trait_set", []) or [])
                recs.append(Record(source="clinvar", source_id=i, title=f"{x.get('title', i)}: ClinVar variant", journal="ClinVar",
                                   abstract=f"Gene: {genes or 'not given'}. Clinical significance: {sig or 'not given'}. Conditions: {traits or 'not given'}.",
                                   publication_types=["Database record"], url=f"https://www.ncbi.nlm.nih.gov/clinvar/variation/{i}/", access=Access.free_full_text,
                                   extra={"kind": "variant"}))
        return SearchResult(library=self.name, query=term, total=int(es.get("count") or 0), records=recs, url=f"{base}/esearch.fcgi?db=clinvar")


class Isrctn(LibraryClient):
    """ISRCTN registry: trials registered in the UK and worldwide (a WHO primary registry)."""
    name = "isrctn"
    min_interval = 0.5

    async def search(self, q: SearchQuery) -> SearchResult:
        term = _plain(q.query)
        r = await self._get("https://www.isrctn.com/api/query/format/default", {"q": term, "limit": min(50, q.max_results)})
        try:
            root = ET.fromstring(r.text)
        except ET.ParseError as e:
            raise LibraryError(f"{self.name}: the answer couldn't be read") from e
        ns = {"i": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {}
        p = "i:" if ns else ""
        recs = []
        for t in root.findall(f".//{p}fullTrial", ns):
            num = t.findtext(f".//{p}isrctn", default="", namespaces=ns)
            title = t.findtext(f".//{p}title", default="", namespaces=ns) or t.findtext(f".//{p}scientificTitle", default="", namespaces=ns)
            summ = t.findtext(f".//{p}plainEnglishSummary", default="", namespaces=ns)
            recs.append(Record(source="isrctn", source_id=num, title=title.strip(), journal="ISRCTN registry", abstract=" ".join(summ.split())[:2500],
                               year=_year(t.findtext(f".//{p}dateAssigned", default="", namespaces=ns)), publication_types=["Clinical trial registration"],
                               url=f"https://www.isrctn.com/ISRCTN{num.replace('ISRCTN', '')}", access=Access.free_full_text))
        total = int(root.attrib.get("totalCount", len(recs)) or len(recs))
        return SearchResult(library=self.name, query=term, total=total, records=recs, url="https://www.isrctn.com/api/query/format/default")
