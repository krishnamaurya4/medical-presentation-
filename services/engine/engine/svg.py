"""Safe SVG: strip anything that can run code or load outside content, then rasterise for export."""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET

BAD = {"script", "foreignObject", "iframe", "image", "a", "style", "animate", "animateTransform", "animateMotion", "set",
       "audio", "video", "object", "embed", "use"}
SVG_NS = "http://www.w3.org/2000/svg"


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def sanitize_svg(text: str, max_len: int = 400_000) -> str | None:
    m = re.search(r"<svg[\s\S]*</svg>", text or "", re.I)
    if not m or len(m.group(0)) > max_len or "<!ENTITY" in m.group(0) or "<!DOCTYPE" in m.group(0).upper():
        return None
    try:
        ET.register_namespace("", SVG_NS)
        root = ET.fromstring(m.group(0))
    except ET.ParseError:
        return None
    if _local(root.tag) != "svg":
        return None

    def clean(el):
        for child in list(el):
            if _local(child.tag) in BAD:
                el.remove(child)
            else:
                clean(child)
        for k in list(el.attrib):
            v, lk = el.attrib[k], _local(k).lower()
            if lk.startswith("on") or (lk == "href" and not v.strip().startswith("#")) or re.search(r"url\(\s*['\"]?\s*(?!#)", v, re.I) or "javascript:" in v.lower():
                del el.attrib[k]
    clean(root)
    if "viewBox" not in root.attrib:
        w = re.sub(r"[^\d.]", "", root.attrib.get("width", "800")) or "800"
        h = re.sub(r"[^\d.]", "", root.attrib.get("height", "500")) or "500"
        root.set("viewBox", f"0 0 {w} {h}")
    for k in ("width", "height"):
        root.attrib.pop(k, None)
    return ET.tostring(root, encoding="unicode")


def svg_to_png(svg: str, width: int = 1600) -> bytes:
    import cairosvg
    return cairosvg.svg2png(bytestring=svg.encode(), output_width=width)
