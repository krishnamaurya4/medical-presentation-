import asyncio, json
from engine.agent import deckchat
from engine.agent.deckchat import DeckState


KN = [
    {"id": "k1", "kind": "claim", "title": "DAPA-HF primary endpoint", "body": "Dapagliflozin reduced worsening heart failure or CV death", "in_project": True, "key": "library:k1"},
    {"id": "k2", "kind": "reference", "title": "EMPA-KIDNEY trial", "body": "Empagliflozin in CKD"},
    {"id": "r1", "kind": "brand_rule", "title": "Tone", "body": "Never say breakthrough", "avoid": ["breakthrough", "game changer"]},
]


def test_search_and_rules():
    st = DeckState({"slides": []}, [], [], KN)
    hits = json.loads(st.search_knowledge("dapagliflozin heart failure"))
    assert hits[0]["id"] == "k1" and hits[0]["cite_key"] == "library:k1"
    assert "breakthrough" in st.rules_text()
    assert st.banned("A breakthrough therapy") == ["breakthrough"]
    assert st.banned("Breakthroughs") == []


def test_banned_word_blocks_slide():
    st = DeckState({"slides": []}, [], [], KN)
    try:
        st.check_slide({"layout": "content", "title": "A game changer for heart failure", "blocks": []})
        assert False
    except ValueError as e:
        assert "brand rules" in str(e)
    st.deck.update(title="T", slides=[{"id": "a", "layout": "content", "title": "A breakthrough in care", "blocks": []}])
    f = json.loads(st.check())
    assert any(x["kind"] == "brand" for x in f)


def test_check_endpoint_avoid():
    from fastapi.testclient import TestClient
    from engine.main import app
    import os
    os.environ.setdefault("LM_SERVICE_TOKEN", "t")
    c = TestClient(app)
    deck = {"title": "T", "slides": [{"layout": "content", "title": "A breakthrough", "blocks": []}]}
    r = c.post("/check/deck", json={"deck": deck, "avoid": ["breakthrough"]}, headers={"x-service-token": os.environ["LM_SERVICE_TOKEN"]})
    assert r.status_code == 200, r.text
    assert any(x["kind"] == "brand" for x in r.json()["findings"])
