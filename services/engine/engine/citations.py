"""Reference formatting (AMA 11, Vancouver/ICMJE, APA 7, MLA 9) and first-use numbering.

Each formatter returns runs: a list of (text, italic) pairs, so Word and PowerPoint export can
set the journal or title in italics where the style asks for it.
"""
from __future__ import annotations

from .models import Author, Record

Runs = list[tuple[str, bool]]
STYLES = ("AMA", "Vancouver", "APA", "MLA")


def _short_pages(p: str) -> str:
    """Vancouver shortens 2117-2128 to 2117-28."""
    if "-" not in p:
        return p
    a, b = [x.strip() for x in p.split("-", 1)]
    if a.isdigit() and b.isdigit() and len(a) == len(b):
        i = 0
        while i < len(a) - 1 and a[i] == b[i]:
            i += 1
        return f"{a}-{b[i:]}"
    return p


def _full_pages(p: str) -> str:
    """AMA and APA want 2117-2128 in full."""
    if "-" not in p:
        return p
    a, b = [x.strip() for x in p.split("-", 1)]
    if a.isdigit() and b.isdigit() and len(b) < len(a):
        b = a[: len(a) - len(b)] + b
    return f"{a}-{b}"


def _van_name(a: Author) -> str:
    return f"{a.family} {a.initials()}".strip()


def _ama_authors(au: list[Author]) -> str:
    if not au:
        return ""
    names = [_van_name(a) for a in au]
    return ", ".join(names if len(names) <= 6 else names[:3] + ["et al"])


def _van_authors(au: list[Author]) -> str:
    names = [_van_name(a) for a in au]
    return ", ".join(names if len(names) <= 6 else names[:6] + ["et al"])


def _apa_name(a: Author) -> str:
    ini = " ".join(f"{c}." for c in a.initials())
    return f"{a.family}, {ini}".strip().rstrip(",")


def _apa_authors(au: list[Author]) -> str:
    n = [_apa_name(a) for a in au]
    if not n:
        return ""
    if len(n) == 1:
        return n[0]
    if len(n) <= 20:
        return ", ".join(n[:-1]) + ", & " + n[-1]
    return ", ".join(n[:19]) + ", . . . " + n[-1]


def _vol(r: Record) -> str:
    return f"{r.volume}({r.issue})" if r.volume and r.issue else r.volume


def format_ref(r: Record, style: str = "AMA") -> Runs:
    t = r.title.rstrip(".?! ")
    end = "?" if r.title.rstrip().endswith("?") else "."
    if r.source == "ctgov":
        return [(f"{t}{end} ClinicalTrials.gov identifier: {r.nct_id}. Accessed via ClinicalTrials.gov.", False)]
    if style == "AMA":
        a = _ama_authors(r.authors)
        loc = f"{r.year}" + (f";{_vol(r)}" if r.volume else "") + (f":{_full_pages(r.pages)}" if r.pages else "")
        runs: Runs = [((a + ". ") if a else "", False), (f"{t}{end} ", False), (r.journal, True), (f". {loc}.", False)]
        if r.doi:
            runs.append((f" doi:{r.doi}", False))
        return [x for x in runs if x[0]]
    if style == "Vancouver":
        a = _van_authors(r.authors)
        loc = f"{r.year}" + (f";{_vol(r)}" if r.volume else "") + (f":{_short_pages(r.pages)}" if r.pages else "")
        return [x for x in [((a + ". ") if a else "", False), (f"{t}{end} {r.journal}. {loc}.", False)] if x[0]]
    if style == "APA":
        a = _apa_authors(r.authors)
        runs = [(f"{a} " if a else "", False), (f"({r.year or 'n.d.'}). {t}{end} ", False), (r.journal, True)]
        if r.volume:
            runs += [(", ", False), (r.volume, True)]
            if r.issue:
                runs.append((f"({r.issue})", False))
        if r.pages:
            runs.append((f", {_full_pages(r.pages).replace('-', '–')}", False))
        runs.append((".", False))
        if r.doi:
            runs.append((f" https://doi.org/{r.doi}", False))
        return [x for x in runs if x[0]]
    if style == "MLA":
        au = r.authors
        if not au:
            a = ""
        elif len(au) == 1:
            a = f"{au[0].family}, {au[0].given}"
        elif len(au) == 2:
            a = f"{au[0].family}, {au[0].given}, and {au[1].given} {au[1].family}"
        else:
            a = f"{au[0].family}, {au[0].given}, et al"
        parts = [x for x in [f"vol. {r.volume}" if r.volume else "", f"no. {r.issue}" if r.issue else "",
                             str(r.year or ""), f"pp. {_full_pages(r.pages)}" if r.pages else ""] if x]
        runs = [(f"{a.strip().rstrip('.')}. " if a else "", False), (f"\u201c{t}{end}\u201d ", False), (r.journal, True),
                (", " + ", ".join(parts) + "." if parts else ".", False)]
        if r.doi:
            runs.append((f" https://doi.org/{r.doi}.", False))
        return [x for x in runs if x[0]]
    raise ValueError(f"Unknown style {style}; use one of {STYLES}")


def plain(runs: Runs) -> str:
    return "".join(t for t, _ in runs)


def number_by_first_use(slides_citations: list[list[str]]) -> dict[str, int]:
    """Given the citation keys on each slide in deck order, number each source by first use."""
    order: dict[str, int] = {}
    for keys in slides_citations:
        for k in keys:
            if k not in order:
                order[k] = len(order) + 1
    return order
