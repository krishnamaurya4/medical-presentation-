"""Read a company's own PowerPoint template: slide size, theme colours and fonts, logo, layouts, and how its example
slides are written. The export then builds slides on that template's own layouts, so masters, logos and footers stay."""
from __future__ import annotations

import base64
import io
import re
from collections import Counter

from lxml import etree
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE, PP_PLACEHOLDER
from pptx.opc.constants import RELATIONSHIP_TYPE as RT

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
EMU = 914400


def _hex(el) -> str | None:
    if el is None:
        return None
    for child in el:
        tag = child.tag.replace(A, "")
        if tag == "srgbClr":
            return "#" + child.get("val", "000000").lower()
        if tag == "sysClr":
            return "#" + (child.get("lastClr") or ("000000" if child.get("val") == "windowText" else "ffffff")).lower()
    return None


def _lum(h: str) -> float:
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _mix(h: str, o: str, p: float) -> str:
    a = [int(h[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(o[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * p):02x}" for x, y in zip(a, b))


def theme_of(prs) -> dict:
    """Colours and fonts from the master's theme part."""
    out: dict = {"colors": {}, "major": "", "minor": ""}
    try:
        part = prs.slide_master.part.part_related_by(RT.THEME)
        root = etree.fromstring(part.blob)
        cs = root.find(f".//{A}clrScheme")
        if cs is not None:
            for k in ("dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"):
                v = _hex(cs.find(f"{A}{k}"))
                if v:
                    out["colors"][k] = v
        for which, key in (("majorFont", "major"), ("minorFont", "minor")):
            el = root.find(f".//{A}{which}/{A}latin")
            if el is not None:
                out[key] = el.get("typeface", "")
    except (KeyError, etree.XMLSyntaxError):
        pass
    return out


def _ph(layout, *types):
    for ph in layout.placeholders:
        if ph.placeholder_format.type in types:
            return ph
    return None


def _box(s) -> list[float]:
    return [round((s.left or 0) / EMU, 3), round((s.top or 0) / EMU, 3), round((s.width or 0) / EMU, 3), round((s.height or 0) / EMU, 3)]


def layout_map(prs) -> dict[str, int]:
    """Which of the template's layouts to use for a cover, a section break and a content slide."""
    ls = list(prs.slide_layouts)
    name = lambda l: l.name.lower()
    T = (PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE)

    def pick(pred, default=None):
        return next((i for i, l in enumerate(ls) if pred(l)), default)

    cover = pick(lambda l: "title slide" in name(l) or name(l) in ("title", "cover")) \
        or pick(lambda l: _ph(l, PP_PLACEHOLDER.CENTER_TITLE) is not None and _ph(l, PP_PLACEHOLDER.SUBTITLE) is not None)
    section = pick(lambda l: "section" in name(l) or "divider" in name(l))
    content = pick(lambda l: "title only" in name(l)) or pick(lambda l: _ph(l, *T) is not None and "content" in name(l)) \
        or pick(lambda l: _ph(l, *T) is not None)
    blank = pick(lambda l: "blank" in name(l), len(ls) - 1)
    return {"cover": cover if cover is not None else blank, "section": section if section is not None else (cover if cover is not None else blank),
            "content": content if content is not None else blank, "blank": blank}


def _logo(prs) -> str | None:
    """The biggest picture on the master or title layout, small enough to show as a preview."""
    best = None
    for holder in [prs.slide_master, *list(prs.slide_layouts)[:3]]:
        for s in holder.shapes:
            if s.shape_type == MSO_SHAPE_TYPE.PICTURE:
                area = (s.width or 0) * (s.height or 0)
                if best is None or area > best[0]:
                    best = (area, s)
    if not best:
        return None
    img = best[1].image
    if len(img.blob) > 400_000:
        return None
    return f"data:{img.content_type};base64,{base64.b64encode(img.blob).decode()}"


def analyze(data: bytes) -> dict:
    prs = Presentation(io.BytesIO(data))
    w, h = prs.slide_width / EMU, prs.slide_height / EMU
    th = theme_of(prs)
    c = th["colors"]
    accents = [c[k] for k in ("accent1", "accent2", "accent3", "accent4") if k in c]
    main = accents[0] if accents else "#0d5c63"
    dark_candidates = [x for x in (c.get("dk2"), c.get("dk1")) if x and _lum(x) < 0.35]
    dark = dark_candidates[0] if dark_candidates else _mix(main, "#000000", 0.45)
    if _lum(dark) < 0.02:  # pure black reads badly as a cover colour
        dark = _mix(main, "#000000", 0.55)
    accent = next((a for a in accents[1:] if abs(_lum(a) - _lum(main)) > 0.05), accents[1] if len(accents) > 1 else "#ff6b4a")
    lm = layout_map(prs)
    layouts = []
    for i, l in enumerate(prs.slide_layouts):
        layouts.append({"index": i, "name": l.name, "placeholders": [
            {"type": str(p.placeholder_format.type).split(".")[-1].split(" ")[0].lower(), "box": _box(p)} for p in l.placeholders][:12]})
    titles, bullets, words = [], [], []
    for s in list(prs.slides)[:40]:
        t = s.shapes.title.text_frame.text.strip() if s.shapes.title is not None and s.shapes.title.has_text_frame else ""
        if t:
            titles.append(t[:140])
            words.append(len(t.split()))
        n = sum(len([p for p in sh.text_frame.paragraphs if p.text.strip()]) for sh in s.shapes if sh.has_text_frame and sh != s.shapes.title)
        bullets.append(n)
    case = Counter("title" if t.istitle() else "upper" if t.isupper() else "sentence" for t in titles).most_common(1)
    warnings = []
    if abs(w / h - 16 / 9) > 0.05:
        warnings.append(f"Slides are {w:.2f} x {h:.2f} inches, not 16:9. Slides will be laid out for this size.")
    if lm["cover"] == lm["blank"]:
        warnings.append("No title-slide layout was found, so the cover uses a plain layout.")
    if _ph(prs.slide_layouts[lm["content"]], PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE) is None:
        warnings.append("No layout with a title box was found, so titles are drawn as text.")
    return {
        "size": [round(w, 3), round(h, 3)],
        "colors": c, "fonts": {"heading": th["major"], "body": th["minor"]},
        "theme": {"main": main, "dark": dark, "accent": accent, "light": c.get("lt2") or "#f6f2ec", "ink": c.get("dk1") or "#13201f",
                  "heading_font": th["major"] or "Calibri", "body_font": th["minor"] or "Calibri"},
        "layouts": layouts, "use": {k: {"index": v, "name": prs.slide_layouts[v].name} for k, v in lm.items()},
        "logo": _logo(prs),
        "examples": {"slides": len(prs.slides), "titles": titles[:15], "title_words": round(sum(words) / len(words), 1) if words else None,
                     "title_case": case[0][0] if case else None, "lines_per_slide": round(sum(bullets) / len(bullets), 1) if bullets else None},
        "warnings": warnings,
    }


def style_notes(a: dict) -> str:
    """How the company's own slides read, for the writing agent."""
    ex = a.get("examples") or {}
    out = []
    if ex.get("title_case") == "title":
        out.append("Write slide titles in Title Case, like the company's own slides.")
    elif ex.get("title_case") == "upper":
        out.append("The company's own slide titles are in capitals; keep titles short.")
    if ex.get("title_words"):
        out.append(f"Their titles average {ex['title_words']} words; keep yours close to that.")
    if ex.get("lines_per_slide") is not None and ex["lines_per_slide"] <= 4:
        out.append("Their slides carry little text: keep body text sparse.")
    if ex.get("titles"):
        out.append("Example titles from their template: " + "; ".join(ex["titles"][:6]))
    return " ".join(out)
