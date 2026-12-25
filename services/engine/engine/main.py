"""HTTP API for the web app. Every endpoint is plain Python except /llm/*, which goes through the router."""
from __future__ import annotations

import hmac

import httpx
import asyncio
from typing import Any

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from . import __version__, checks, citations, stats
from .config import get_settings
from .evidence import apply_filters, dedupe, rule_screen
from .evidence.pipeline import search_log
from .export import Deck, build_pptx, pptx_to_pdf
from .export.pdf import PdfError
from .libraries import LIBRARIES, LibraryError
from .llm.router import TASKS, Budget, RouteError, Router
from .models import Record, SearchQuery
from .pdfread import read_pdf, read_tables

app = FastAPI(title="LuminaMed engine", version=__version__)


async def auth(x_service_token: str = Header(default=""), x_ai_key: str = Header(default="")):
    s = get_settings()
    from .llm.router import ORG_AI_KEY
    ORG_AI_KEY.set(x_ai_key.strip() if x_ai_key.strip().startswith("sk-") else "")
    tok = s.service_token.strip().strip('"').strip("'")
    x_service_token = (x_service_token or "").strip().strip('"').strip("'")
    if not tok:
        if s.local_dev:
            return
        raise HTTPException(503, "Set LM_SERVICE_TOKEN on the engine first")
    if not hmac.compare_digest(x_service_token.encode(), tok.encode()):
        raise HTTPException(401, "Wrong or missing service token")


@app.get("/health")
def health():
    from .export.pdf import soffice
    s = get_settings()
    return {"ok": True, "version": __version__, "openrouter": bool(s.openrouter_api_key), "pdf_export": bool(soffice()),
            "libraries": sorted(LIBRARIES)}


@app.get("/llm/credits", dependencies=[Depends(auth)])
async def llm_credits():
    """The OpenRouter key in use for this request (the organisation's, or the engine's), and what's left on it."""
    from .llm.router import ORG_AI_KEY
    s = get_settings()
    key = ORG_AI_KEY.get() or s.openrouter_api_key
    if not key:
        return {"key": "none"}
    async with httpx.AsyncClient(base_url=s.openrouter_base_url, timeout=20) as cl:
        r = await cl.get("/key", headers={"Authorization": f"Bearer {key}"})
    if r.status_code != 200:
        return {"key": "org" if ORG_AI_KEY.get() else "engine", "ok": False, "error": f"OpenRouter answered {r.status_code}"}
    d = (r.json() or {}).get("data") or {}
    return {"key": "org" if ORG_AI_KEY.get() else "engine", "ok": True, "label": d.get("label", ""), "usage": d.get("usage"),
            "limit": d.get("limit"), "limit_remaining": d.get("limit_remaining"), "is_free_tier": d.get("is_free_tier")}


@app.get("/libraries")
def libraries():
    from .libraries import LABELS
    return {"libraries": [{"key": k, "name": LABELS.get(k, k), "needs_key": getattr(LIBRARIES[k], "needs_key", False),
                           "about": (LIBRARIES[k].__doc__ or "").strip().split("\n")[0]} for k in LIBRARIES if k != "crossref"]}


class SearchIn(BaseModel):
    queries: list[SearchQuery]
    year_from: int | None = None
    year_to: int | None = None
    include_types: list[str] = []
    exclude_types: list[str] = []
    concept_groups: list[list[str]] = []
    keys: dict[str, str] = {}  # library -> the organisation's API key, sent by the web app's server only


@app.post("/search", dependencies=[Depends(auth)])
async def search(body: SearchIn):
    async def one(q: SearchQuery):
        if q.library not in LIBRARIES:
            raise HTTPException(400, f"Unknown library {q.library}")
        cls = LIBRARIES[q.library]
        c = cls(key=body.keys.get(q.library, "")) if getattr(cls, "needs_key", False) else cls()
        try:
            return await c.search(q)
        finally:
            await c.close()
    results = await asyncio.gather(*[one(q) for q in body.queries], return_exceptions=True)
    ok = [r for r in results if not isinstance(r, Exception)]
    def scrub(t: str) -> str:  # an error must never carry an API key into the search log or the page
        for k in body.keys.values():
            if k:
                t = t.replace(k, "…")
        return t
    failed = [scrub(f"{q.library}: {r}") for q, r in zip(body.queries, results) if isinstance(r, Exception)]
    merged, removed = dedupe([rec for r in ok for rec in r.records])
    kept, why = apply_filters(merged, year_from=body.year_from, year_to=body.year_to,
                              include_types=body.include_types, exclude_types=body.exclude_types)
    inc = border = exc = None
    if body.concept_groups:
        inc, border, exc = rule_screen(kept, body.concept_groups)
    return {"log": search_log(ok, len(merged), removed, why), "failed": failed, "records": [r.model_dump() for r in kept],
            "screen": None if inc is None else {"include": [r.key() for r in inc], "borderline": [r.key() for r in border],
                                                "exclude": [r.key() for r in exc]}}


class CiteIn(BaseModel):
    records: list[Record]
    style: str = "AMA"


@app.post("/cite", dependencies=[Depends(auth)])
def cite(body: CiteIn):
    try:
        return {"style": body.style, "refs": [{"key": r.key(), "runs": citations.format_ref(r, body.style),
                                               "text": citations.plain(citations.format_ref(r, body.style))} for r in body.records]}
    except ValueError as e:
        raise HTTPException(400, str(e))


class CheckIn(BaseModel):
    text: str
    sources: dict[str, str] = {}  # claim key -> source passage
    claims: list[dict] = []  # [{"text": ..., "source_key": ...}]
    known_abbreviations: list[str] = []
    product_terms: list[str] = []
    approved: list[str] = []
    conditions: list[str] = []


@app.post("/check", dependencies=[Depends(auth)])
def check(body: CheckIn):
    f = checks.wording(body.text) + checks.abbreviations(body.text, set(body.known_abbreviations))
    for cl in body.claims:
        f += checks.check_claim(cl.get("text", ""), body.sources.get(cl.get("source_key", ""), ""))
    if body.product_terms:
        f += checks.off_label(body.text, body.product_terms, body.approved, body.conditions)
    return {"findings": [x.__dict__ for x in f]}


class DeckCheckIn(BaseModel):
    deck: Deck
    sources: dict[str, str] = {}  # citation key -> its abstract and accepted passages
    known_abbreviations: list[str] = []
    avoid: list[str] = []  # words the company's brand rules ban


@app.post("/check/deck", dependencies=[Depends(auth)])
def check_deck_ep(body: DeckCheckIn):
    from .deckcheck import check_deck
    f = check_deck(body.deck, body.sources, body.known_abbreviations)
    if body.avoid:
        from .agent.deckchat import DeckState, _texts, CITE
        st = DeckState({"slides": []}, [], [], [{"kind": "brand_rule", "avoid": body.avoid[:200]}])
        for i, s in enumerate(body.deck.slides):
            for b in st.banned(" ".join(CITE.sub("", t) for t in _texts(s.model_dump()))):
                f.append({"slide": i, "kind": "brand", "level": "high", "message": f'"{b}" is banned by the company\'s brand rules.', "text": b})
    return {"findings": f}


class PoolIn(BaseModel):
    effects: list[dict]  # [{"label","estimate","lower","upper"}]
    ratio: bool = True


@app.post("/stats/pool", dependencies=[Depends(auth)])
def pool(body: PoolIn):
    eff = [stats.Effect(e["label"], float(e["estimate"]), float(e["lower"]), float(e["upper"]), body.ratio) for e in body.effects]
    return {"pooled": stats.pool_fixed(eff), "forest": stats.forest_rows(eff)}


async def fetch_file(url: str, limit: int = 60 * 1024 * 1024) -> bytes:
    """Downloads a file the web app stored, from a short-lived signed Supabase Storage link only."""
    from urllib.parse import urlparse
    u = urlparse(url or "")
    if u.scheme != "https" or not (u.hostname or "").endswith(".supabase.co") or "/storage/v1/object/sign/" not in u.path:
        raise HTTPException(400, "Files can only come from the app's own storage.")
    async with httpx.AsyncClient(timeout=60, follow_redirects=False) as cl:
        r = await cl.get(url)
    if r.status_code != 200:
        raise HTTPException(400, f"The stored file couldn't be read ({r.status_code}). Try again.")
    if len(r.content) > limit:
        raise HTTPException(413, "The file is too big.")
    return r.content


class FileIn(BaseModel):
    url: str


@app.post("/template/analyze", dependencies=[Depends(auth)])
async def template_analyze(body: FileIn):
    """Reads an uploaded .pptx template: size, theme colours and fonts, logo, layouts and how its own slides are written."""
    from .export.template import analyze, style_notes
    data = await fetch_file(body.url)
    try:
        a = analyze(data)
    except Exception as e:  # a corrupt or non-PowerPoint file
        raise HTTPException(400, f"This doesn't look like a PowerPoint file (.pptx or .potx): {str(e)[:200]}")
    a["style"] = style_notes(a)
    return a


@app.post("/pdf/read_url", dependencies=[Depends(auth)])
async def pdf_read_url(body: FileIn):
    data = await fetch_file(body.url)
    out = read_pdf(data)
    out["tables"] = read_tables(data)
    return out


class ReadIn(BaseModel):
    url: str
    name: str = ""


def _docx_text(data: bytes) -> str:
    import io as _io, re as _re, zipfile
    with zipfile.ZipFile(_io.BytesIO(data)) as z:
        xml = z.read("word/document.xml").decode("utf8", "ignore")
    paras = [_re.sub(r"<[^>]+>", "", p) for p in _re.findall(r"<w:p[ >].*?</w:p>", xml, _re.S)]
    import html as _h
    return "\n".join(_h.unescape(p) for p in paras if p.strip())


def _pptx_text(data: bytes) -> tuple[str, int]:
    import io as _io
    from pptx import Presentation
    prs = Presentation(_io.BytesIO(data))
    out = []
    for i, sl in enumerate(prs.slides, 1):
        bits = [sh.text_frame.text.strip() for sh in sl.shapes if sh.has_text_frame and sh.text_frame.text.strip()]
        for sh in sl.shapes:
            if sh.has_table:
                bits.append("\n".join(" | ".join(c.text for c in r.cells) for r in sh.table.rows))
        if bits:
            out.append(f"Slide {i}: " + "\n".join(bits))
    return "\n\n".join(out), len(prs.slides)


@app.post("/file/read_url", dependencies=[Depends(auth)])
async def file_read_url(body: ReadIn):
    """Text from an attached file: PDF, Word, PowerPoint, or plain text. No model is used."""
    data = await fetch_file(body.url, limit=50 * 1024 * 1024)
    ext = (body.name.rsplit(".", 1)[-1] if "." in body.name else body.url.split("?")[0].rsplit(".", 1)[-1]).lower()
    try:
        if ext == "pdf":
            r = read_pdf(data)
            return {"kind": "pdf", "text": r["text"], "pages": r["pages"], "title": r.get("title", ""), "doi": r.get("doi", ""), "scanned_pages": r.get("scanned_pages", [])}
        if ext == "docx":
            return {"kind": "docx", "text": _docx_text(data), "pages": None, "title": "", "doi": ""}
        if ext == "pptx":
            t, n = _pptx_text(data)
            return {"kind": "pptx", "text": t, "pages": n, "title": "", "doi": ""}
        if ext in ("txt", "md", "csv", "tsv"):
            return {"kind": ext, "text": data.decode("utf-8", "ignore"), "pages": None, "title": "", "doi": ""}
    except Exception as e:
        raise HTTPException(400, f"The file couldn't be read: {str(e)[:200]}")
    raise HTTPException(400, "Attach a PDF, Word (.docx), PowerPoint (.pptx) or text file.")


class ExportIn(BaseModel):
    deck: Deck
    template_url: str = ""


async def _template_bytes(url: str) -> bytes | None:
    return await fetch_file(url) if url else None


@app.post("/export/pptx_t", dependencies=[Depends(auth)])
async def export_pptx_t(body: ExportIn):
    """Export on the company's own PowerPoint template."""
    data = build_pptx(body.deck, await _template_bytes(body.template_url), use_layouts=bool(body.template_url))
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": 'attachment; filename="deck.pptx"'})


@app.post("/export/pdf_t", dependencies=[Depends(auth)])
async def export_pdf_t(body: ExportIn):
    try:
        data = pptx_to_pdf(build_pptx(body.deck, await _template_bytes(body.template_url), use_layouts=bool(body.template_url)))
    except PdfError as e:
        raise HTTPException(503, str(e))
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="deck.pdf"'})


@app.post("/export/pptx", dependencies=[Depends(auth)])
def export_pptx(deck: Deck):
    data = build_pptx(deck)
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": 'attachment; filename="deck.pptx"'})


@app.post("/export/pdf", dependencies=[Depends(auth)])
def export_pdf(deck: Deck):
    try:
        data = pptx_to_pdf(build_pptx(deck))
    except PdfError as e:
        raise HTTPException(503, str(e))
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="deck.pdf"'})


@app.post("/pdf/read", dependencies=[Depends(auth)])
async def pdf_read(file: UploadFile = File(...)):
    data = await file.read()
    out = read_pdf(data)
    out["tables"] = read_tables(data)
    return out


class LlmIn(BaseModel):
    task: str
    messages: list[dict[str, Any]]
    json_mode: bool = False
    confidential: bool = False
    routes: dict[str, str] = {}
    limit_usd: float | None = None


@app.post("/llm/run", dependencies=[Depends(auth)])
async def llm_run(body: LlmIn):
    if body.task not in TASKS:
        raise HTTPException(400, f"Unknown task {body.task}")
    r = Router(body.routes, budget=Budget(body.limit_usd or get_settings().max_spend_per_run_usd))
    try:
        res = await r.run(body.task, body.messages, json_mode=body.json_mode, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {**res, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class PlanIn(BaseModel):
    brief: dict
    routes: dict[str, str] = {}
    confidential: bool = True
    limit_usd: float | None = None


def _router(routes, limit):
    return Router(routes, budget=Budget(limit or get_settings().max_spend_per_run_usd))


@app.post("/research/plan", dependencies=[Depends(auth)])
async def research_plan(body: PlanIn):
    """Brief -> concepts, MeSH terms and one query per library. Shown to the user before any search runs."""
    from .evidence.pipeline import plan_search
    r = _router(body.routes, body.limit_usd)
    try:
        plan = await plan_search(r, body.brief)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {"plan": plan, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class ScreenIn(PlanIn):
    records: list[Record]
    concept_groups: list[list[str]]


@app.post("/research/screen", dependencies=[Depends(auth)])
async def research_screen(body: ScreenIn):
    """Python screens the clear cases; Claude decides the borderline ones, with a reason for each."""
    from .evidence.pipeline import screen
    r = _router(body.routes, body.limit_usd)
    try:
        d = await screen(r, body.brief, body.records, body.concept_groups)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {"decisions": {k: {"decision": v[0], "reason": v[1]} for k, v in d.items()},
            "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class ExtractIn(PlanIn):
    question: str
    record: Record
    text: str


@app.post("/research/extract", dependencies=[Depends(auth)])
async def research_extract(body: ExtractIn):
    """Findings with exact passages; rejected and retried if a passage or number is not in the source."""
    from .evidence.pipeline import extract
    r = _router(body.routes, body.limit_usd)
    try:
        out = await extract(r, body.question, body.record, body.text, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {"evidence": out, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class SlideEditIn(PlanIn):
    texts: list[str]
    instruction: str


@app.post("/ai/slide-edit", dependencies=[Depends(auth)])
async def ai_slide_edit(body: SlideEditIn):
    from .ai import slide_edit
    r = _router(body.routes, body.limit_usd)
    try:
        out = await slide_edit(r, body.texts, body.instruction, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {**out, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class VisualIn(PlanIn):
    text: str
    kind: str = "tiles"


@app.post("/ai/visual", dependencies=[Depends(auth)])
async def ai_visual(body: VisualIn):
    from .ai import text_to_visual
    r = _router(body.routes, body.limit_usd)
    try:
        out = await text_to_visual(r, body.text, body.kind, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {**out, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class DiagramIn(PlanIn):
    prompt: str
    palette: list[str] = ["#0d5c63", "#0b3f43", "#ff6b4a"]
    edit_of: str | None = None


@app.post("/ai/diagram", dependencies=[Depends(auth)])
async def ai_diagram(body: DiagramIn):
    from .ai import diagram
    r = _router(body.routes, body.limit_usd)
    try:
        out = await diagram(r, body.prompt, body.palette, edit_of=body.edit_of, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {**out, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class McpTestIn(BaseModel):
    name: str
    url: str
    header: str = "Authorization"
    secret: str = ""


@app.post("/mcp/test", dependencies=[Depends(auth)])
async def mcp_test(body: McpTestIn):
    """Connect to a library's MCP server and list its tools, so an admin can check the connection."""
    from .mcp_client import McpClient, McpError
    try:
        c = McpClient(body.name, body.url, {body.header or "Authorization": body.secret})
        try:
            info = await c.start()
            tools = await c.tools()
        finally:
            await c.close()
    except McpError as e:
        raise HTTPException(400, str(e))
    return {"server": (info.get("serverInfo") or {}).get("name", ""), "tools": [{"name": t.get("name"), "description": (t.get("description") or "")[:200]} for t in tools]}


class ExploreIn(PlanIn):
    connections: list[dict] = []  # [{"name","url","header","secret"}], sent by the web app's server only
    builtins: list[str] = ["search_pubmed", "search_europepmc", "search_ctgov"]
    concept_groups: list[list[str]] = []


@app.post("/research/explore", dependencies=[Depends(auth)])
async def research_explore(body: ExploreIn):
    from .agent.explore import explore
    r = _router(body.routes, body.limit_usd)
    try:
        out = await explore(r, body.brief, connections=body.connections, builtins=body.builtins, confidential=body.confidential)
    except RouteError as e:
        raise HTTPException(502, str(e))
    recs = [Record(**x) for x in out["records"]]
    screen = None
    if body.concept_groups:
        inc, border, exc = rule_screen(recs, body.concept_groups)
        screen = {"include": [x.key() for x in inc], "borderline": [x.key() for x in border], "exclude": [x.key() for x in exc]}
    return {**out, "screen": screen, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


class ChatStepIn(PlanIn):
    messages: list[dict] = []
    deck: dict
    project: dict = {}
    sources: list[dict] = []
    evidence: list[dict] = []
    knowledge: list[dict] = []  # approved, unexpired library items and brand rules
    template: dict | None = None  # {"chosen": {...}} or {"choices": [...]}


@app.post("/agent/step", dependencies=[Depends(auth)])
async def agent_step(body: ChatStepIn):
    """One step of the chat deck builder. Deck tools run here; database and research tools come back as `pending`."""
    from .agent.deckchat import step
    r = _router(body.routes, body.limit_usd)
    try:
        out = await step(r, messages=body.messages[-60:], deck=body.deck, project=body.project, sources=body.sources[:400],
                         evidence=body.evidence[:600], confidential=body.confidential, knowledge=body.knowledge[:400], template=body.template)
    except RouteError as e:
        raise HTTPException(502, str(e))
    return {**out, "spent_usd": round(r.budget.spent_usd, 5), "calls": r.budget.calls}


@app.get("/llm/routes")
def routes():
    """Models a person may pick for each task, with a readable name and a rough cost for one run."""
    from .llm.models import MODELS, display_name
    usage = {"terms": (3000, 1500), "screen": (20000, 3000), "figs": (3000, 800), "small": (1500, 400), "chat": (2000, 1000),
             "plan": (8000, 3000), "extract": (15000, 2000), "write": (3000, 1200), "review": (30000, 4000), "web": (2000, 1500),
             "diagram": (1500, 8000), "image": (0, 0), "explore": (60000, 6000), "agent": (40000, 4000)}

    def m(k, task):
        x = MODELS[k]
        tin, tout = usage.get(task, (3000, 1000))
        est = x.per_image if x.kind == "image" else (tin * x.in_per_m + tout * x.out_per_m) / 1e6
        return {"key": k, "id": x.id, "name": display_name(k), "free": x.free, "est_usd": round(est, 4), "note": x.note}
    return {"tasks": {k: {"label": t.label, "default": m(t.default, k), "allowed": [m(a, k) for a in t.allowed],
                          "free_models_allowed": not t.quality_critical} for k, t in TASKS.items()}}