"""PubMed through NCBI E-utilities: esearch for ids, efetch for full records."""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET

from ..config import get_settings
from ..models import Access, Author, Record, SearchQuery, SearchResult
from .base import LibraryClient

EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"


def _text(el) -> str:
    return "".join(el.itertext()).strip() if el is not None else ""


def parse_pubmed_xml(xml: str) -> list[Record]:
    root = ET.fromstring(xml)
    out: list[Record] = []
    for art in root.iter("PubmedArticle"):
        mc = art.find("MedlineCitation")
        a = mc.find("Article") if mc is not None else None
        if a is None:
            continue
        pmid = _text(mc.find("PMID"))
        parts = []
        for ab in a.findall("Abstract/AbstractText"):
            label = ab.get("Label")
            t = _text(ab)
            parts.append(f"{label}: {t}" if label else t)
        authors = []
        for au in a.findall("AuthorList/Author"):
            if au.find("CollectiveName") is not None:
                authors.append(Author(family=_text(au.find("CollectiveName"))))
            elif au.find("LastName") is not None:
                authors.append(Author(family=_text(au.find("LastName")),
                                      given=_text(au.find("Initials")) or _text(au.find("ForeName"))))
        ji = a.find("Journal/JournalIssue")
        year = _text(ji.find("PubDate/Year")) if ji is not None else ""
        if not year and ji is not None:
            m = re.search(r"\d{4}", _text(ji.find("PubDate/MedlineDate")))
            year = m.group(0) if m else ""
        ids = {i.get("IdType"): _text(i) for i in art.findall("PubmedData/ArticleIdList/ArticleId")}
        doi = ids.get("doi") or next((_text(e) for e in a.findall("ELocationID") if e.get("EIdType") == "doi"), "")
        ptypes = [_text(p) for p in a.findall("PublicationTypeList/PublicationType")]
        pmc = ids.get("pmc", "")
        out.append(Record(
            source="pubmed", source_id=pmid, pmid=pmid, title=_text(a.find("ArticleTitle")).rstrip("."),
            authors=authors, journal=_text(a.find("Journal/ISOAbbreviation")) or _text(a.find("Journal/Title")),
            year=int(year) if year.isdigit() else None,
            volume=_text(ji.find("Volume")) if ji is not None else "", issue=_text(ji.find("Issue")) if ji is not None else "",
            pages=_text(a.find("Pagination/MedlinePgn")), doi=doi.lower(), pmcid=pmc, abstract="\n".join(p for p in parts if p),
            publication_types=ptypes, url=f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
            access=Access.free_full_text if pmc else Access.abstract_only if parts else Access.unknown,
            language=_text(a.find("Language")), retracted="Retracted Publication" in ptypes,
        ))
    return out


class PubMed(LibraryClient):
    name = "pubmed"

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.key = get_settings().ncbi_api_key
        self.min_interval = 0.11 if self.key else 0.34

    def _p(self, **p):
        if self.key:
            p["api_key"] = self.key
        return p

    async def search(self, q: SearchQuery) -> SearchResult:
        params = self._p(db="pubmed", term=q.query, retmode="json", retmax=min(q.max_results, 10000), sort="relevance")
        if q.date_from or q.date_to:
            params.update(datetype="pdat", mindate=q.date_from or "1800", maxdate=q.date_to or "3000")
        r = await self._get(f"{EUTILS}/esearch.fcgi", params)
        es = r.json()["esearchresult"]
        ids = es.get("idlist", [])
        records = await self.fetch(ids)
        shown = {k: v for k, v in params.items() if k != "api_key"}
        return SearchResult(library=self.name, query=q.query, total=int(es.get("count", 0)), records=records,
                            url=f"{EUTILS}/esearch.fcgi?" + "&".join(f"{k}={v}" for k, v in shown.items()))

    async def fetch(self, pmids: list[str]) -> list[Record]:
        out: list[Record] = []
        for i in range(0, len(pmids), 200):
            r = await self._get(f"{EUTILS}/efetch.fcgi", self._p(db="pubmed", id=",".join(pmids[i:i + 200]), retmode="xml"))
            out += parse_pubmed_xml(r.text)
        return out
