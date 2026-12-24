"""Europe PMC REST search: open-access full text, preprints and citation links."""
from __future__ import annotations

from ..models import Access, Author, Record, SearchQuery, SearchResult
from .base import LibraryClient

BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest"


def parse_epmc(item: dict) -> Record:
    ji = item.get("journalInfo") or {}
    authors = []
    for au in (item.get("authorList") or {}).get("author", []):
        if au.get("collectiveName"):
            authors.append(Author(family=au["collectiveName"]))
        elif au.get("lastName"):
            authors.append(Author(family=au["lastName"], given=au.get("initials") or au.get("firstName", "")))
    ptypes = (item.get("pubTypeList") or {}).get("pubType", [])
    oa = item.get("isOpenAccess") == "Y" or bool(item.get("pmcid"))
    y = item.get("pubYear") or ""
    return Record(
        source="europepmc", source_id=str(item.get("id", "")), title=(item.get("title") or "").rstrip("."),
        authors=authors, journal=((ji.get("journal") or {}).get("isoabbreviation") or (ji.get("journal") or {}).get("title") or ""),
        year=int(y) if str(y).isdigit() else None, volume=str(ji.get("volume") or ""), issue=str(ji.get("issue") or ""),
        pages=item.get("pageInfo") or "", doi=(item.get("doi") or "").lower(), pmid=item.get("pmid") or "",
        pmcid=item.get("pmcid") or "", abstract=item.get("abstractText") or "", publication_types=ptypes,
        url=f"https://europepmc.org/article/{item.get('source', 'MED')}/{item.get('id', '')}",
        access=Access.free_full_text if oa else Access.abstract_only if item.get("abstractText") else Access.unknown,
        language=item.get("language") or "", retracted="retracted publication" in [p.lower() for p in ptypes],
        extra={"preprint": item.get("source") == "PPR", "cited_by": item.get("citedByCount", 0)},
    )


class EuropePMC(LibraryClient):
    name = "europepmc"
    min_interval = 0.1

    async def search(self, q: SearchQuery) -> SearchResult:
        query = q.query
        if q.date_from or q.date_to:
            query += f" AND PUB_YEAR:[{(q.date_from or '1800')[:4]} TO {(q.date_to or '3000')[:4]}]"
        records, cursor, total = [], "*", 0
        while len(records) < q.max_results:
            r = await self._get(f"{BASE}/search", {"query": query, "format": "json", "resultType": "core",
                                                   "pageSize": min(100, q.max_results - len(records)), "cursorMark": cursor})
            d = r.json()
            total = int(d.get("hitCount", 0))
            page = d.get("resultList", {}).get("result", [])
            records += [parse_epmc(x) for x in page]
            nxt = d.get("nextCursorMark")
            if not page or not nxt or nxt == cursor:
                break
            cursor = nxt
        return SearchResult(library=self.name, query=query, total=total, records=records, url=f"{BASE}/search")
