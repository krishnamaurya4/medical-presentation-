"""Crossref: DOI metadata, used to complete and check citations."""
from __future__ import annotations

from urllib.parse import quote

from ..config import get_settings
from ..models import Author, Record, SearchQuery, SearchResult
from .base import LibraryClient

BASE = "https://api.crossref.org"


def parse_work(w: dict) -> Record:
    parts = ((w.get("issued") or {}).get("date-parts") or [[None]])[0]
    title = (w.get("title") or [""])[0]
    rel = w.get("relation") or {}
    return Record(
        source="crossref", source_id=w.get("DOI", ""), doi=(w.get("DOI") or "").lower(), title=title.rstrip("."),
        authors=[Author(family=a.get("family") or a.get("name", ""), given=a.get("given", "")) for a in w.get("author", [])],
        journal=(w.get("short-container-title") or w.get("container-title") or [""])[0], year=parts[0] if parts else None,
        volume=w.get("volume", ""), issue=w.get("issue", ""), pages=w.get("page", ""), url=f"https://doi.org/{w.get('DOI', '')}",
        retracted=title.lower().startswith("retracted") or "is-retracted-by" in rel,
        extra={"type": w.get("type", ""), "updated_by": [u.get("type") for u in w.get("update-to", [])]},
    )


class Crossref(LibraryClient):
    name = "crossref"
    min_interval = 0.05

    def _p(self, p):
        if get_settings().contact_email:
            p["mailto"] = get_settings().contact_email
        return p

    async def search(self, q: SearchQuery) -> SearchResult:
        d = (await self._get(f"{BASE}/works", self._p({"query.bibliographic": q.query, "rows": min(q.max_results, 100)}))).json()
        msg = d.get("message", {})
        return SearchResult(library=self.name, query=q.query, total=msg.get("total-results", 0),
                            records=[parse_work(w) for w in msg.get("items", [])], url=f"{BASE}/works")

    async def by_doi(self, doi: str) -> Record | None:
        try:
            d = (await self._get(f"{BASE}/works/{quote(doi, safe='/')}", self._p({}))).json()
        except Exception:
            return None
        return parse_work(d.get("message", {}))
