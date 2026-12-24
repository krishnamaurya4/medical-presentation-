from fastapi.testclient import TestClient

from conftest import FIX
from engine.libraries.pubmed import parse_pubmed_xml
from engine.main import app
from test_export import DECK

c = TestClient(app)


def test_health_and_routes():
    h = c.get("/health").json()
    assert h["ok"] and "pubmed" in h["libraries"]
    r = c.get("/llm/routes").json()["tasks"]
    assert r["extract"]["free_models_allowed"] is False and r["small"]["free_models_allowed"] is True


def test_cite_check_pool_export():
    rec = parse_pubmed_xml((FIX / "pubmed_efetch.xml").read_text())[0]
    out = c.post("/cite", json={"records": [rec.model_dump(mode="json")], "style": "Vancouver"}).json()
    assert out["refs"][0]["text"].endswith("2117-28.")
    f = c.post("/check", json={"text": "The best drug.", "claims": [{"text": "45% lower", "source_key": "a"}], "sources": {"a": "HR 0.62"}}).json()
    assert {x["kind"] for x in f["findings"]} == {"wording", "number"}
    p = c.post("/stats/pool", json={"effects": [{"label": "a", "estimate": .86, "lower": .74, "upper": .99},
                                               {"label": "b", "estimate": .87, "lower": .78, "upper": .97}]}).json()
    assert p["pooled"]["estimate"] < 1
    r = c.post("/export/pptx", json=DECK.model_dump(mode="json"))
    assert r.status_code == 200 and r.content[:2] == b"PK"
