"""Read text and tables from PDFs with PyMuPDF and pdfplumber. No model unless a page is a scan."""
from __future__ import annotations

import io


def read_pdf(data: bytes, max_pages: int = 300) -> dict:
    import pymupdf
    doc = pymupdf.open(stream=data, filetype="pdf")
    pages, scanned = [], []
    for i, p in enumerate(doc):
        if i >= max_pages:
            break
        t = p.get_text("text")
        pages.append(t)
        if len(t.strip()) < 40 and p.get_images():
            scanned.append(i + 1)
    meta = doc.metadata or {}
    return {"pages": len(doc), "text": "\n\n".join(pages), "page_text": pages, "scanned_pages": scanned,
            "title": meta.get("title") or "", "doi": _doi("\n".join(pages[:2]))}


def read_tables(data: bytes, max_pages: int = 60) -> list[dict]:
    import pdfplumber
    out = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for i, p in enumerate(pdf.pages[:max_pages]):
            for t in p.extract_tables():
                rows = [[(c or "").strip() for c in r] for r in t if any(c for c in r)]
                if len(rows) >= 2:
                    out.append({"page": i + 1, "rows": rows})
    return out


def _doi(text: str) -> str:
    import re
    m = re.search(r"\b(10\.\d{4,9}/[^\s\"<>]+)", text)
    return m.group(1).rstrip(".,;)").lower() if m else ""
