"""Review a whole deck in Python: wording, numbers against cited sources, abbreviations, fair balance, text fit."""
from __future__ import annotations

import re

from . import checks
from .export.spec import Deck

CITE = re.compile(r"\[\[([\w:.\-/]+)\]\]")


def _texts(slide) -> list[str]:
    out = [slide.kicker or "", slide.title or "", slide.subtitle or ""]
    for b in slide.blocks:
        out += [b.text or "", b.label or "", b.detail or "", b.value or "", b.caption or ""]
        for it in b.items or []:
            out.append(it if isinstance(it, str) else " ".join(str(v) for k, v in dict(it).items() if k != "icon"))
        for r in b.rows or []:
            out += [str(c) for c in r]
        for m in b.meta or []:
            out += [str(c) for c in m]
    return [t for t in out if t and t.strip()]


def _kind(slide) -> str:
    types = {b.type for b in slide.blocks}
    if re.search(r"safety|adverse|fair balance|tolerab", slide.title or "", re.I):
        return "safety"
    if types & {"forest"}:
        return "forest"
    if types & {"evidence", "stat"} or any(checks.numbers_in(t) for t in _texts(slide)[1:]):
        return "evidence"
    return slide.layout


def _f(i, f) -> dict:
    return {"slide": i, "kind": f.kind, "level": f.severity, "message": f.message, "text": f.quote}


def check_deck(deck: Deck, sources: dict[str, str], known_abbreviations: list[str] | None = None) -> list[dict]:
    out: list[dict] = []
    all_text = " ".join(t for s in deck.slides for t in _texts(s))
    defined = set(re.findall(r"\(([A-Z][A-Za-z0-9-]{1,9})\)", all_text))
    known = set(known_abbreviations or []) | defined
    for i, s in enumerate(deck.slides):
        if s.skip:
            continue
        texts = _texts(s)
        for t in texts:
            for f in checks.wording(t):
                out.append(_f(i, f))
            nums = checks.numbers_in(CITE.sub("", t))
            keys = CITE.findall(t)
            if nums and not keys and s.layout not in ("cover", "section", "references"):
                # a number with no citation in the same sentence or the slide
                if not any(CITE.search(x) for x in texts):
                    out.append({"slide": i, "kind": "citation", "level": "high", "message": f'"{nums[0]}" has no citation on this slide', "text": nums[0]})
            if keys:
                src = " ".join(sources.get(k, "") for k in keys)
                if not src.strip():
                    out.append({"slide": i, "kind": "citation", "level": "medium", "message": "A cited source has no extracted passage yet, so its numbers can't be checked", "text": keys[0]})
                else:
                    for f in checks.check_claim(CITE.sub("", t), src):
                        out.append(_f(i, f))
            for k in keys:
                if k not in sources:
                    out.append({"slide": i, "kind": "citation", "level": "high", "message": f"Citation {k} is not in the project's references", "text": k})
        for f in checks.abbreviations(" ".join(texts), known):
            out.append(_f(i, f))
        ok, used = checks.fits(s.title or "", 11.5, 1.1, 28)
        if not ok:
            out.append({"slide": i, "kind": "fit", "level": "low", "message": "The headline is long and may wrap onto three lines", "text": ""})
    for f in checks.fair_balance([{"kind": _kind(s), "title": s.title} for s in deck.slides if not s.skip]):
        out.append(_f(None, f))
    # one finding per slide, kind and text
    seen, uniq = set(), []
    for f in out:
        k = (f["slide"], f["kind"], f.get("text"), f["message"])
        if k not in seen:
            seen.add(k)
            uniq.append(f)
    order = {"high": 0, "medium": 1, "low": 2}
    return sorted(uniq, key=lambda f: (order.get(f["level"], 3), f["slide"] if f["slide"] is not None else -1))
