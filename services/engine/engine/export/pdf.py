"""PDF through LibreOffice, so the PDF matches the PowerPoint exactly. The Docker image installs it."""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path


class PdfError(RuntimeError):
    pass


def soffice() -> str | None:
    return shutil.which("soffice") or shutil.which("libreoffice")


def pptx_to_pdf(pptx_bytes: bytes, timeout: int = 120) -> bytes:
    exe = soffice()
    if not exe:
        raise PdfError("LibreOffice is not installed on this server, so PDF export is off. Use the Docker image.")
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "deck.pptx"
        src.write_bytes(pptx_bytes)
        r = subprocess.run([exe, "--headless", "--convert-to", "pdf", "--outdir", d, str(src)],
                           capture_output=True, timeout=timeout)
        out = Path(d) / "deck.pdf"
        if r.returncode != 0 or not out.exists():
            raise PdfError("LibreOffice could not convert the deck: " + r.stderr.decode(errors="ignore")[:300])
        return out.read_bytes()
