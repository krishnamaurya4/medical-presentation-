"""ClinicalTrials.gov API v2: trial design, arms, outcomes and whether results are posted."""
from __future__ import annotations

from ..models import Access, Record, SearchQuery, SearchResult
from .base import LibraryClient

BASE = "https://clinicaltrials.gov/api/v2"


def parse_study(st: dict) -> Record:
    ps = st.get("protocolSection", {})
    idm, sm, dm = ps.get("identificationModule", {}), ps.get("statusModule", {}), ps.get("designModule", {})
    nct = idm.get("nctId", "")
    start = (sm.get("startDateStruct") or {}).get("date", "")
    arms = [i.get("name", "") for i in (ps.get("armsInterventionsModule") or {}).get("interventions", [])]
    prim = [o.get("measure", "") for o in (ps.get("outcomesModule") or {}).get("primaryOutcomes", [])]
    return Record(
        source="ctgov", source_id=nct, nct_id=nct, title=idm.get("officialTitle") or idm.get("briefTitle", ""),
        year=int(start[:4]) if start[:4].isdigit() else None, url=f"https://clinicaltrials.gov/study/{nct}",
        access=Access.free_full_text, publication_types=["Clinical trial registration"],
        extra={"status": sm.get("overallStatus", ""), "phases": dm.get("phases", []),
               "enrollment": (dm.get("enrollmentInfo") or {}).get("count"),
               "conditions": (ps.get("conditionsModule") or {}).get("conditions", []), "interventions": arms,
               "primary_outcomes": prim, "sponsor": ((ps.get("sponsorCollaboratorsModule") or {}).get("leadSponsor") or {}).get("name", ""),
               "has_results": bool(st.get("hasResults"))},
    )


class ClinicalTrialsGov(LibraryClient):
    name = "ctgov"
    min_interval = 0.2

    async def search(self, q: SearchQuery) -> SearchResult:
        params = {"query.term": q.query, "pageSize": min(100, q.max_results), "format": "json", "countTotal": "true"}
        if q.date_from or q.date_to:
            params["filter.advanced"] = f"AREA[StartDate]RANGE[{(q.date_from or 'MIN').replace('/', '-')},{(q.date_to or 'MAX').replace('/', '-')}]"
        records, total, token = [], 0, None
        while len(records) < q.max_results:
            if token:
                params["pageToken"] = token
            d = (await self._get(f"{BASE}/studies", params)).json()
            total = d.get("totalCount", total)
            records += [parse_study(s) for s in d.get("studies", [])]
            token = d.get("nextPageToken")
            if not token:
                break
        return SearchResult(library=self.name, query=q.query, total=total, records=records[: q.max_results], url=f"{BASE}/studies")

    async def by_nct(self, nct: str) -> Record | None:
        try:
            return parse_study((await self._get(f"{BASE}/studies/{nct.upper()}", {"format": "json"})).json())
        except Exception:
            return None
