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


def test_research_plan_with_mocked_model():
    import json as _j
    import httpx
    import respx
    plan = {"concepts": [{"name": "SGLT2", "terms": ["empagliflozin"], "mesh": []}], "pubmed": "empagliflozin[tiab]",
            "europepmc": "empagliflozin", "ctgov": "empagliflozin", "include_types": [], "years": [2008, 2026], "questions": ["q"]}
    with respx.mock:
        route = respx.post("https://openrouter.ai/api/v1/chat/completions").mock(return_value=httpx.Response(200, json={
            "choices": [{"message": {"content": _j.dumps(plan)}}], "usage": {"cost": 0.01}}))
        out = c.post("/research/plan", json={"brief": {"objective": "x"}}).json()
        assert out["plan"]["pubmed"] == "empagliflozin[tiab]"
        assert _j.loads(route.calls[0].request.content)["model"] == "anthropic/claude-sonnet-5.6"


def test_engine_refuses_calls_without_a_token(monkeypatch):
    from fastapi.testclient import TestClient
    from engine import config
    from engine.main import app
    c = TestClient(app)
    monkeypatch.setenv("LM_LOCAL_DEV", "0")
    config.get_settings.cache_clear()
    assert c.post("/check", json={"text": "x"}).status_code == 503
    monkeypatch.setenv("LM_SERVICE_TOKEN", "s3cret")
    config.get_settings.cache_clear()
    assert c.post("/check", json={"text": "x"}).status_code == 401
    assert c.post("/check", json={"text": "x"}, headers={"x-service-token": "s3cret"}).status_code == 200
    monkeypatch.delenv("LM_SERVICE_TOKEN")
    monkeypatch.setenv("LM_LOCAL_DEV", "1")
    config.get_settings.cache_clear()
