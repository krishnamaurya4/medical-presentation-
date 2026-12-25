"""De-duplication, filters and rule-based screening. Exact and repeatable, no model."""
from __future__ import annotations

import re
import unicodedata

from rapidfuzz import fuzz

from ..models import Access, Record

_ACCESS_RANK = {Access.free_full_text: 3, Access.abstract_only: 2, Access.paid: 1, Access.unknown: 0}


def norm_title(t: str) -> str:
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", re.sub(r"<[^>]+>", " ", t)).split())


def _merge(a: Record, b: Record) -> Record:
    m = a.model_copy(deep=True)
    for f in ("doi", "pmid", "pmcid", "nct_id", "journal", "volume", "issue", "pages", "language", "url"):
        if not getattr(m, f) and getattr(b, f):
            setattr(m, f, getattr(b, f))
    if len(b.abstract) > len(m.abstract):
        m.abstract = b.abstract
    if len(b.authors) > len(m.authors):
        m.authors = b.authors
    if m.year is None:
        m.year = b.year
    if _ACCESS_RANK[b.access] > _ACCESS_RANK[m.access]:
        m.access = b.access
    m.retracted = m.retracted or b.retracted
    m.publication_types = sorted(set(m.publication_types) | set(b.publication_types))
    m.extra = {**b.extra, **m.extra, "found_in": sorted(set(m.extra.get("found_in", [m.source])) | set(b.extra.get("found_in", [b.source])))}
    return m


def dedupe(records: list[Record], threshold: int = 95) -> tuple[list[Record], int]:
    """Merge records that are the same work. Returns (unique records, number removed).

    Same DOI, PMID or NCT id is a match. Otherwise titles that are at least `threshold`
    similar (token sort ratio) with the same year, or a year one apart, are a match.
    """
    out: list[Record] = []
    by_id: dict[str, int] = {}
    titles: list[tuple[str, int | None, int]] = []
    removed = 0
    for r in records:
        r = r.model_copy(deep=True)
        r.extra.setdefault("found_in", [r.source])
        ids = [x for x in (r.doi and "doi:" + r.doi.lower(), r.pmid and "pmid:" + r.pmid, r.nct_id and "nct:" + r.nct_id) if x]
        hit = next((by_id[i] for i in ids if i in by_id), None)
        nt = norm_title(r.title)
        if hit is None and len(r.title) > 20:
            for t, y, idx in titles:
                if (y is None or r.year is None or abs(y - r.year) <= 1) and fuzz.token_sort_ratio(nt, t) >= threshold:
                    hit = idx
                    break
        if hit is None:
            out.append(r)
            hit = len(out) - 1
            titles.append((nt, r.year, hit))
        else:
            out[hit] = _merge(out[hit], r)
            removed += 1
        for i in ids:
            by_id[i] = hit
        for i in (out[hit].doi and "doi:" + out[hit].doi, out[hit].pmid and "pmid:" + out[hit].pmid, out[hit].nct_id and "nct:" + out[hit].nct_id):
            if i:
                by_id[i] = hit
    return out, removed


# Sources whose records carry no reliable study-design tags (or are reference data, not studies):
# the design filter doesn't apply to them; screening decides.
NO_DESIGN_TAGS = {"ctgov", "openalex", "semanticscholar", "preprints", "openfda_labels", "openfda_events", "dailymed", "chembl", "uniprot",
                  "scopus", "sciencedirect", "springer", "wos", "core", "zotero", "isrctn", "opentargets", "clinvar"}
REFERENCE_SOURCES = {"openfda_labels", "openfda_events", "dailymed", "chembl", "uniprot", "opentargets", "clinvar"}


def apply_filters(records: list[Record], *, year_from: int | None = None, year_to: int | None = None,
                  include_types: list[str] | None = None, exclude_types: list[str] | None = None,
                  languages: list[str] | None = None, drop_retracted: bool = True,
                  drop_preprints: bool = False) -> tuple[list[Record], dict[str, int]]:
    """Keep records that pass every filter. Returns (kept, count dropped per reason) for the search log."""
    kept, why = [], {}
    inc = [t.lower() for t in include_types or []]
    exc = [t.lower() for t in exclude_types or []]

    def drop(reason):
        why[reason] = why.get(reason, 0) + 1

    for r in records:
        types = [t.lower() for t in r.publication_types]
        if drop_retracted and r.retracted:
            drop("retracted"); continue
        if year_from and r.year and r.year < year_from:
            drop("before date range"); continue
        if year_to and r.year and r.year > year_to:
            drop("after date range"); continue
        if inc and r.source not in NO_DESIGN_TAGS and not any(any(i in t for t in types) for i in inc):
            drop("study design not wanted"); continue
        if exc and any(any(e in t for t in types) for e in exc):
            drop("excluded publication type"); continue
        if languages and r.language and r.language.lower()[:2] not in [l.lower()[:2] for l in languages]:
            drop("language"); continue
        if drop_preprints and r.extra.get("preprint"):
            drop("preprint"); continue
        kept.append(r)
    return kept, why


def rule_screen(records: list[Record], concept_groups: list[list[str]]) -> tuple[list[Record], list[Record], list[Record]]:
    """First-pass screen with no model. Each group is a list of synonyms; a record must mention
    at least one term from every group in its title or abstract.

    Returns (include, borderline, exclude). Borderline means every group matched only in the
    abstract or only partly; those go to a model for a judgement instead of being dropped.
    """
    inc, border, exc = [], [], []
    for r in records:
        title, ab = r.title.lower(), r.abstract.lower()
        in_title = [any(t.lower() in title for t in g) for g in concept_groups]
        anywhere = [any(t.lower() in title or t.lower() in ab for t in g) for g in concept_groups]
        if all(anywhere) and sum(in_title) >= max(1, len(concept_groups) - 1):
            inc.append(r)
        elif sum(anywhere) >= max(1, len(concept_groups) - 1):
            border.append(r)
        elif r.source in REFERENCE_SOURCES:
            border.append(r)  # labels and database records are looked up by drug or target name, so a person decides
        else:
            exc.append(r)
    return inc, border, exc
