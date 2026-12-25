"""The chat deck builder: deck tools run and are checked here; research tools come back for the web app."""
import asyncio
import json

from engine.agent import deckchat as dc
from engine.llm.router import Router

DECK = {"title": "SGLT2", "client": "C", "draft": True, "slides": [
    {"id": "a", "layout": "cover", "title": "SGLT2 inhibitors in heart failure"},
    {"id": "b", "layout": "content", "kicker": "Outcomes", "title": "Placeholder", "blocks": [{"type": "text", "text": "Old text"}]},
    {"id": "c", "layout": "content", "kicker": "Fair balance", "title": "Safety to discuss", "blocks": [{"type": "bullets", "items": ["Genital infections"]}]},
    {"id": "d", "layout": "references", "title": "References"}]}
SOURCES = [{"key": "10.1056/x", "title": "DAPA-HF", "abstract": "The primary outcome occurred in 16.3% and 21.2% of patients (hazard ratio 0.74).", "screen": "include"},
           {"key": "pmid:9", "title": "Excluded", "abstract": "", "screen": "exclude"}]
EVIDENCE = [{"key": "10.1056/x", "claim": "Dapagliflozin reduced worsening HF or CV death", "passage": "hazard ratio 0.74; 95% CI 0.65 to 0.85", "numbers": ["0.74"], "review": "Waiting"}]


def st():
    return dc.DeckState(DECK, SOURCES, EVIDENCE)


def test_supported_number_with_citation_is_kept():
    s = st()
    s.update_slide(2, {"title": "Dapagliflozin lowered the risk of worsening heart failure [[10.1056/x]]",
                       "blocks": [{"type": "stat", "value": "0.74", "label": "Hazard ratio [[10.1056/x]]"}]})
    assert s.deck["slides"][1]["blocks"][0]["value"] == "0.74" and s.deck["slides"][1]["id"] == "b" and s.changed


def test_made_up_number_wrong_key_promo_rejected():
    for fields, why in [({"blocks": [{"type": "stat", "value": "0.61", "label": "HR [[10.1056/x]]"}]}, "isn't in the cited"),
                        ({"blocks": [{"type": "text", "text": "A 26% reduction"}]}, "needs a citation"),
                        ({"title": "Shown in [[pmid:9]]"}, "aren't sources"),
                        ({"title": "The safest and best choice [[10.1056/x]]"}, "wording")]:
        try:
            st().update_slide(2, fields)
            raise AssertionError(fields)
        except ValueError as e:
            assert why in str(e), (why, str(e))


def test_design_move_delete_find():
    s = st()
    s.set_design(palette="berry", fonts="classic", cite_style="Vancouver")
    assert s.deck["theme"]["main"] == "#c94a6a" and s.deck["cite_style"] == "Vancouver"
    s.move_slide(4, 2)
    assert s.deck["slides"][1]["layout"] == "references"
    s.delete_slide(2)
    assert len(s.deck["slides"]) == 3
    assert "0.74" in s.find_evidence("hazard ratio heart failure")
    assert json.loads(s.check()) is not None


class FakeRouter(Router):
    def __init__(self, script):
        super().__init__({})
        self.script = list(script)
        self.seen = []

    async def _call(self, m, messages, **kw):
        self.seen.append(messages)
        item = self.script.pop(0)
        if isinstance(item, str):
            return item, {"prompt_tokens": 10, "completion_tokens": 5}, {"content": item}
        return "", {"prompt_tokens": 10, "completion_tokens": 5}, {"content": None, "tool_calls": [
            {"id": f"t{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}} for i, (n, a) in enumerate(item)]}


def test_step_runs_local_tools_and_returns_pending_research():
    r = FakeRouter([[("update_slide", {"number": 2, "fields": {"title": "Fewer heart failure events [[10.1056/x]]"}}), ("run_search", {"libraries": ["pubmed"]})]])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "update slide 2 and search"}], deck=DECK, project={"name": "P", "brief": {}},
                              sources=SOURCES, evidence=EVIDENCE, confidential=True))
    assert out["deck"]["slides"][1]["title"].startswith("Fewer") and out["pending"][0]["name"] == "run_search" and out["reply"] is None
    assert [m["role"] for m in out["messages"]] == ["assistant", "tool"]  # the run_search result is added by the web app


def test_step_feeds_errors_back_then_replies():
    r = FakeRouter([[("update_slide", {"number": 2, "fields": {"title": "A 50% cut [[10.1056/x]]"}})], "I couldn't use 50%, it isn't in DAPA-HF."])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "say 50%"}], deck=DECK, project={}, sources=SOURCES, evidence=EVIDENCE, confidential=True))
    assert out["deck"] is None and "50%" in out["reply"]
    tool_msg = [m for m in r.seen[1] if m.get("role") == "tool"][0]
    assert "isn't in the cited" in tool_msg["content"]


def test_write_deck_checks_every_slide():
    good = {"slides": [{"layout": "cover", "title": "SGLT2 in HF"},
                       {"layout": "content", "kicker": "Outcomes", "title": "Dapagliflozin lowered events [[10.1056/x]]", "blocks": [{"type": "stat", "value": "0.74", "label": "HR [[10.1056/x]]"}]},
                       {"layout": "content", "kicker": "Fair balance", "title": "Safety to discuss", "blocks": [{"type": "bullets", "items": ["Genital infections"]}]},
                       {"layout": "references", "title": "References"}]}
    bad = {"slides": good["slides"][:2] + [{"layout": "content", "title": "Made up 0.5 [[10.1056/x]]"}]}
    r = FakeRouter([[("write_deck", {"slides": 4})], json.dumps(bad), json.dumps(good), "Done."])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "build it"}], deck=DECK, project={"brief": {}}, sources=SOURCES, evidence=EVIDENCE, confidential=True))
    assert len(out["deck"]["slides"]) == 4 and out["deck"]["draft"] is True and out["reply"] == "Done."


def test_add_diagram_puts_safe_svg_on_slide():
    svg = '<svg viewBox="0 0 800 500" xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><script>x</script></svg>'
    r = FakeRouter([[("add_diagram", {"number": 2, "subject": "SGLT2 inhibitor mechanism in the kidney"})], svg, "Added."])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "add a mechanism diagram to slide 2"}], deck=DECK, project={}, sources=SOURCES, evidence=EVIDENCE, confidential=True))
    img = out["deck"]["slides"][1]["blocks"][-1]
    assert img["type"] == "image" and img["image"].startswith("data:image/svg+xml;base64,")
    import base64
    assert b"script" not in base64.b64decode(img["image"].split(",", 1)[1])
    assert any("Design agent" in a for a in out["actions"])


def test_add_diagram_refuses_new_numbers():
    r = FakeRouter([[("add_diagram", {"number": 2, "subject": "show a 45% drop"})], "OK."])
    out = asyncio.run(dc.step(r, messages=[{"role": "user", "content": "x"}], deck=DECK, project={}, sources=SOURCES, evidence=EVIDENCE, confidential=True))
    assert out["deck"] is None
