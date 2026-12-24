"""Rule checks on slide and document text. They run on every model answer before it reaches a slide."""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

# Promotional or absolute wording, with a neutral replacement where one exists ("" means delete).
SUPERLATIVES: dict[str, str | None] = {
    r"\bthe best\b": "an", r"\bbest\b": "", r"\bsafest\b": None, r"\bsuperior\b": None, r"\bproven to\b": "shown in a trial to",
    r"\bguaranteed?\b": None, r"\bcures?\b": None, r"\bno side effects\b": None, r"\bcompletely safe\b": None,
    r"\bfirst[- ]choice\b": None, r"\brevolutionary\b": "", r"\bbreakthrough\b": "", r"\bevery patient\b": "patients",
    r"\ball patients\b": "patients in the trial population", r"\bunmatched\b": "", r"\bmiracle\b": None,
}
NUM = re.compile(r"(?<![\w.])[-+−]?\d+(?:[.,]\d+)?\s?%|(?<![\w.])0?\.\d+\b|(?<![\w.])\d+(?:[.,]\d{3})*(?:\.\d+)?\b")


@dataclass
class Finding:
    kind: str  # wording, number, citation, balance, abbreviation, fit, offlabel
    severity: str  # high, medium, low
    message: str
    quote: str = ""
    fix: str | None = None
    meta: dict = field(default_factory=dict)


def wording(text: str) -> list[Finding]:
    out = []
    for pat, fix in SUPERLATIVES.items():
        for m in re.finditer(pat, text, re.I):
            out.append(Finding("wording", "high", f'Promotional or absolute wording: "{m.group(0)}"', m.group(0), fix))
    # "the best" also matches "best": keep the longer one only
    spans = {(f.quote.lower()) for f in out}
    return [f for f in out if not (f.quote.lower() == "best" and "the best" in spans)]


def numbers_in(text: str) -> list[str]:
    return [n.strip().replace("−", "-") for n in NUM.findall(text) if not re.fullmatch(r"(19|20)\d{2}", n.strip())]


def _num(s: str) -> float | None:
    try:
        return float(s.replace("%", "").replace(",", "").strip())
    except ValueError:
        return None


def number_supported(n: str, source: str) -> bool:
    """True when the number appears in the source text, or is the % reduction of a ratio there."""
    src = source.replace("−", "-")
    v = _num(n)
    if v is None:
        return False
    if n.endswith("%"):
        if any(abs(_num(x) - v) < 1e-9 for x in re.findall(r"\d+(?:\.\d+)?(?=\s?%)", src)):
            return True
        for r in re.findall(r"(?<![\d.])0?\.\d+", src):  # 38% vs HR 0.62
            if abs(round((1 - float(r)) * 100) - v) < 0.6:
                return True
        return False
    for x in re.findall(r"(?<![\w.])[-+]?\d+(?:,\d{3})*(?:\.\d+)?|(?<![\w\d])\.\d+", src):
        xv = _num(x)
        if xv is not None and abs(xv - v) < 1e-9:
            return True
    return False


def check_claim(claim: str, source_text: str) -> list[Finding]:
    out = []
    for n in numbers_in(claim):
        if not number_supported(n, source_text):
            out.append(Finding("number", "high", f"{n} is not in the linked source", n))
    return out


def abbreviations(text: str, known: set[str] | None = None) -> list[Finding]:
    known = {k.upper() for k in (known or set())} | {"I", "A", "US", "UK", "EU", "WHO", "FDA", "EMA", "DNA", "RNA", "HIV", "COVID-19"}
    defined = set(re.findall(r"\(([A-Z][A-Za-z0-9-]{1,9})\)", text))
    seen, out = set(), []
    for m in re.finditer(r"\b([A-Z][A-Za-z0-9]{1,6}(?:-\d+)?)\b", text):
        a = m.group(1)
        if sum(ch.isupper() for ch in a) < 2 or a in seen or a in known:
            continue
        seen.add(a)
        before = text[: m.start()]
        if a not in defined or f"({a})" not in before + text[m.start(): m.end() + 1]:
            if f"({a})" not in text[: m.end() + 1]:
                out.append(Finding("abbreviation", "low", f'"{a}" is not spelled out at first use', a))
    return out


def fair_balance(slides: list[dict]) -> list[Finding]:
    """A deck with efficacy claims needs at least one safety slide."""
    has_eff = any(s.get("kind") in ("evidence", "key_message", "forest", "comparison") for s in slides)
    has_safe = any(s.get("kind") == "safety" or re.search(r"safety|adverse|fair balance", s.get("title", ""), re.I) for s in slides)
    return [] if not has_eff or has_safe else [Finding("balance", "high", "The deck has efficacy claims but no safety slide")]


def fits(text: str, box_w_in: float, box_h_in: float, font_pt: float, line_spacing: float = 1.2, char_w: float = 0.52) -> tuple[bool, float]:
    """Rough text-fit check. Returns (fits, share of the box height used)."""
    if not text.strip():
        return True, 0.0
    cpl = max(1, int(box_w_in * 72 / (font_pt * char_w)))
    lines = sum(max(1, math.ceil(len(p) / cpl)) for p in text.split("\n"))
    used = lines * font_pt * line_spacing / 72 / box_h_in
    return used <= 1.0, round(used, 2)


def off_label(text: str, product_terms: list[str], approved: list[str], conditions: list[str]) -> list[Finding]:
    """Flag a sentence that names the product and a condition outside its approved indications."""
    out = []
    for sent in re.split(r"(?<=[.!?])\s+", text):
        s = sent.lower()
        if any(p.lower() in s for p in product_terms):
            for c in conditions:
                if c.lower() in s and not any(c.lower() in a.lower() for a in approved):
                    out.append(Finding("offlabel", "high", f'"{c}" may be outside the approved indications', sent.strip()[:160]))
    return out
