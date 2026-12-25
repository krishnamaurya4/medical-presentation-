import io
from pathlib import Path

from pptx import Presentation

from engine.export import Deck, build_pptx
from engine.export.template import analyze, style_notes

TPL = (Path(__file__).parent / "fixtures" / "company_template.pptx").read_bytes()
DECK = {"title": "T", "client": "Acme", "draft": True, "slides": [
    {"layout": "cover", "title": "SGLT2 inhibitors in heart failure", "subtitle": "Scientific exchange"},
    {"layout": "section", "title": "Efficacy"},
    {"layout": "content", "kicker": "Results", "title": "Fewer events with dapagliflozin [[k1]]",
     "blocks": [{"type": "bullets", "items": ["Risk fell 26% [[k1]]", "Similar with and without diabetes"]}, {"type": "stat", "value": "0.74", "label": "HR"}]},
    {"layout": "references", "title": "References"}],
    "references": {"k1": [["McMurray JJV et al. NEJM 2019.", False]]}}


def test_analyze_reads_size_theme_layouts_and_style():
    a = analyze(TPL)
    assert a["size"] == [10.0, 7.5]
    assert a["warnings"] and "16:9" in a["warnings"][0]
    assert a["use"]["cover"]["name"] == "Title Slide"
    assert a["use"]["content"]["name"] == "Title Only"
    assert a["theme"]["main"].startswith("#") and a["fonts"]["heading"]
    assert a["examples"]["title_case"] == "title"
    assert "Title Case" in style_notes(a)


def test_export_on_own_layouts_keeps_size_and_title_boxes():
    data = build_pptx(Deck(**DECK), TPL, use_layouts=True)
    prs = Presentation(io.BytesIO(data))
    assert round(prs.slide_width / 914400, 2) == 10.0
    assert len(prs.slides) == 4
    names = [s.slide_layout.name for s in prs.slides]
    assert names[0] == "Title Slide" and names[2] == "Title Only"
    assert prs.slides[0].shapes.title.text == "SGLT2 inhibitors in heart failure"
    t = prs.slides[2].shapes.title.text_frame.text
    assert t.startswith("Fewer events with dapagliflozin") and "[[" not in t
    texts = " ".join(sh.text_frame.text for sh in prs.slides[2].shapes if sh.has_text_frame)
    assert "Risk fell 26%" in texts and "0.74" in texts
    # every shape fits on the 4:3 slide
    for s in prs.slides:
        for sh in s.shapes:
            if sh.name == "Draft mark":
                continue
            assert (sh.left or 0) + (sh.width or 0) <= prs.slide_width + 914400 * 0.05, (sh.name, sh.left, sh.width)


def test_plain_export_unchanged_size():
    prs = Presentation(io.BytesIO(build_pptx(Deck(**DECK))))
    assert round(prs.slide_width / 914400, 2) == 13.33


def test_write_deck_follows_chosen_template_and_note_lists_choices():
    import asyncio, json
    from engine.agent import deckchat as dc
    from tests.test_deckchat import FakeRouter, DECK as D, SOURCES, EVIDENCE
    good = {"slides": [{"layout": "cover", "title": "SGLT2 in HF"},
                       {"layout": "content", "kicker": "Fair balance", "title": "Safety to discuss", "blocks": [{"type": "bullets", "items": ["Genital infections"]}]},
                       {"layout": "references", "title": "References"}]}
    tpl = {"chosen": {"name": "CME / CPD lecture", "for": "Accredited education", "plan": ["Cover", "Faculty disclosures"], "rules": ["Use generic names"], "slides": 12}}
    r = FakeRouter([[("write_deck", {})], json.dumps(good), "Done."])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "build it"}], deck=D, project={"brief": {}}, sources=SOURCES, evidence=EVIDENCE,
                              confidential=True, template=tpl))
    assert out["deck"] is not None
    prompt = json.dumps(r.seen)
    assert "Faculty disclosures" in prompt and "Use generic names" in prompt and "12-slide" in prompt
    r2 = FakeRouter(["Which template?"])
    asyncio.run(dc.step(r2, messages=[{"role": "user", "content": "hi"}], deck=D, project={}, sources=[], evidence=[], confidential=True,
                        template={"choices": [{"key": "cme", "name": "CME / CPD lecture"}]}))
    assert "none chosen yet" in json.dumps(r2.seen) and "cme: CME / CPD lecture" in json.dumps(r2.seen)


def test_read_attached_files(monkeypatch):
    import io, os, zipfile
    from fastapi.testclient import TestClient
    from engine import main
    os.environ.setdefault("LM_SERVICE_TOKEN", "t")
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("word/document.xml", '<w:document><w:body><w:p><w:r><w:t>Risk fell 26% &amp; more</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>')
    files = {"a.docx": b.getvalue(), "t.pptx": TPL, "n.txt": b"plain notes"}
    async def fake(url, limit=0):
        return files[url.split("/")[-1].split("?")[0]]
    monkeypatch.setattr(main, "fetch_file", fake)
    c = TestClient(main.app)
    h = {"x-service-token": os.environ["LM_SERVICE_TOKEN"]}
    r = c.post("/file/read_url", json={"url": "https://x.supabase.co/storage/v1/object/sign/files/a.docx?token=1", "name": "a.docx"}, headers=h).json()
    assert r["text"] == "Risk fell 26% & more\nSecond"
    r = c.post("/file/read_url", json={"url": "https://x/t.pptx", "name": "t.pptx"}, headers=h).json()
    assert r["pages"] == 2 and "Market Share Grew In Q3" in r["text"]
    assert c.post("/file/read_url", json={"url": "https://x/n.txt", "name": "n.txt"}, headers=h).json()["text"] == "plain notes"
