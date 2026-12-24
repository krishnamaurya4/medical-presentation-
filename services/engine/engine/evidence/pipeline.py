"""The research pipeline: Python does the search and bookkeeping, models do the judgement.

brief -> search terms (model) -> library searches (Python) -> dedupe and filters (Python)
-> rule screen (Python) -> model screen for borderline records -> evidence extraction (model,
checked in Python against the source text) -> evidence records with passages.
"""
from __future__ import annotations

import asyncio
from rapidfuzz import fuzz

from ..checks import numbers_in, number_supported
from ..libraries import LIBRARIES
from ..llm import prompts
from ..llm.router import Router
from ..models import Record, SearchQuery, SearchResult
from .dedupe import apply_filters, dedupe, rule_screen


def _brief_view(r: Record) -> dict:
    return {"key": r.key(), "title": r.title, "year": r.year, "journal": r.journal, "types": r.publication_types[:4],
            "abstract": r.abstract[:1500]}


async def plan_search(router: Router, brief: dict) -> dict:
    def ok(d):
        if not isinstance(d, dict) or not d.get("pubmed") or not d.get("concepts"):
            raise ValueError("missing pubmed query or concepts")
    return (await router.run("terms", prompts.search_terms(brief), json_mode=True, validate=ok))["data"]


async def run_searches(plan: dict, libraries: list[str], max_results: int = 200) -> list[SearchResult]:
    years = plan.get("years") or [None, None]
    qs = {"pubmed": plan.get("pubmed"), "europepmc": plan.get("europepmc") or plan.get("pubmed"), "ctgov": plan.get("ctgov")}

    async def one(lib):
        client = LIBRARIES[lib]()
        try:
            return await client.search(SearchQuery(library=lib, query=qs[lib], max_results=max_results,
                                                   date_from=str(years[0]) if years[0] else None,
                                                   date_to=str(years[1]) if len(years) > 1 and years[1] else None))
        finally:
            await client.close()
    return await asyncio.gather(*[one(l) for l in libraries if qs.get(l)])


async def screen(router: Router, brief: dict, records: list[Record], concept_groups: list[list[str]], batch: int = 25):
    inc, border, exc = rule_screen(records, concept_groups)
    decisions = {r.key(): ("include", "Matched every concept in title and abstract") for r in inc}
    decisions.update({r.key(): ("exclude", "Did not match the search concepts") for r in exc})
    for i in range(0, len(border), batch):
        chunk = border[i: i + batch]

        def ok(d, n=len(chunk)):
            if not isinstance(d, dict) or len(d.get("decisions", [])) != n:
                raise ValueError("one decision per record is required")
        res = await router.run("screen", prompts.screen(brief, [_brief_view(r) for r in chunk]), json_mode=True, validate=ok)
        for r, d in zip(chunk, res["data"]["decisions"]):
            decisions[r.key()] = ("include" if d.get("include") else "exclude", str(d.get("reason", ""))[:120])
    return decisions


def check_extraction(data: dict, text: str) -> list[str]:
    """Reject findings whose passage is not in the source or whose numbers are not in the passage."""
    problems = []
    low = " ".join(text.split()).lower()
    for f in data.get("findings", []):
        p = " ".join(str(f.get("passage", "")).split()).lower()
        if not p or (p not in low and fuzz.partial_ratio(p, low) < 92):
            problems.append(f"passage not found in source: {p[:60]}")
            continue
        for n in numbers_in(str(f.get("claim", ""))):
            if not number_supported(n, f.get("passage", "")):
                problems.append(f"{n} is not in its passage")
    return problems


async def extract(router: Router, question: str, record: Record, text: str, confidential: bool = False) -> dict:
    def ok(d):
        if not isinstance(d, dict) or not d.get("findings"):
            raise ValueError("no findings")
        bad = check_extraction(d, text)
        if bad:
            raise ValueError("; ".join(bad[:3]))
    res = await router.run("extract", prompts.extract(question, _brief_view(record), text), json_mode=True,
                           validate=ok, confidential=confidential, max_tokens=6000)
    return {**res["data"], "record_key": record.key(), "model": res["model"]}


def search_log(results: list[SearchResult], merged: int, removed: int, filtered: dict[str, int]) -> dict:
    """What the evidence screen shows under 'Search queries the agents ran'."""
    return {"searches": [{"library": r.library, "query": r.query, "total": r.total, "retrieved": len(r.records), "url": r.url} for r in results],
            "after_dedupe": merged, "duplicates_removed": removed, "filtered_out": filtered}
