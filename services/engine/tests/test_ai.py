import asyncio
import base64
import io
import json

import httpx
import respx
from pptx import Presentation

from engine import ai
from engine.export import Deck, build_pptx
from engine.export.spec import Block, Slide
from engine.llm.router import Router
from engine.svg import sanitize_svg

URL = "https://openrouter.ai/api/v1/chat/completions"


def r(content):
    return httpx.Response(200, json={"choices": [{"message": {"content": content}}], "usage": {"cost": 0.001}})


def test_sanitize_svg():
    bad = '<svg viewBox="0 0 10 10"><script>x()</script><rect onclick="x()" width="5" height="5" fill="url(https://e/x)"/><image href="https://e/a.png"/><a href="javascript:1"><text>t</text></a></svg>'
    s = sanitize_svg(bad)
    assert s and "script" not in s and "onclick" not in s and "https://e" not in s and "<image" not in s and "javascript" not in s
    assert sanitize_svg('<!DOCTYPE x [<!ENTITY a "b">]><svg/>') is None and sanitize_svg("no svg") is None


@respx.mock
def test_slide_edit_rejects_new_numbers_then_falls_back():
    answers = iter([json.dumps({"texts": ["Cut deaths by 50%", "x"], "note": ""}), json.dumps({"texts": ["Deaths fell 38%", "Safety"], "note": "Shorter."})])
    respx.post(URL).mock(side_effect=lambda req: r(next(answers)))
    out = asyncio.run(ai.slide_edit(Router(), ["Cardiovascular deaths were 38% lower", "Safety information"], "shorter", confidential=True))
    assert out["texts"] == ["Deaths fell 38%", "Safety"] and out["model"] == "anthropic/claude-opus-5.6"


@respx.mock
def test_visual_and_diagram():
    respx.post(URL).mock(side_effect=[r(json.dumps({"title": "T", "items": [{"t": "Deaths", "d": "lower", "v": "38%", "icon": "zzz"}]})),
                                      r('```svg\n<svg viewBox="0 0 800 500"><rect width="800" height="500" fill="#0d5c63"/></svg>\n```')])
    v = asyncio.run(ai.text_to_visual(Router(), "Deaths were 38% lower.", "kpi", confidential=False))
    assert v["items"][0]["v"] == "38%" and v["items"][0]["icon"] == "check"
    d = asyncio.run(ai.diagram(Router(), "kidney", ["#0d5c63"], confidential=False))
    assert d["svg"].startswith("<svg")


def test_export_embeds_svg_image():
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 50"><rect width="80" height="50" fill="#0d5c63"/></svg>'
    url = "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode()
    deck = Deck(title="t", slides=[Slide(title="Image", blocks=[Block(type="image", image=url, caption="AI-generated, illustrative")])], draft=False)
    prs = Presentation(io.BytesIO(build_pptx(deck)))
    assert any(sh.shape_type == 13 for sh in prs.slides[0].shapes)  # picture


def test_deck_check_and_info_export():
    from engine.deckcheck import check_deck
    deck = Deck(title="t", slides=[
        Slide(title="Empagliflozin reduced deaths", blocks=[Block(type="text", text="Cardiovascular deaths were 38% lower [[10.1/x]]"),
                                                           Block(type="text", text="The best treatment for HFrEF patients, 25% fewer visits")]),
        Slide(title="Mechanism", blocks=[Block(type="info", kind="kpi", items=[{"t": "Deaths", "d": "lower", "v": "38%"}, {"t": "Visits", "v": "35%"}])]),
    ], draft=False)
    f = check_deck(deck, {"10.1/x": "Death from cardiovascular causes was 38% lower."})
    kinds = {x["kind"] for x in f}
    assert "wording" in kinds and "balance" in kinds and "abbreviation" in kinds
    assert not any(x["kind"] == "number" and x["text"] == "38%" for x in f)
    prs = Presentation(io.BytesIO(build_pptx(deck)))
    assert "38%" in " ".join(sh.text_frame.text for sh in prs.slides[1].shapes if sh.has_text_frame)
