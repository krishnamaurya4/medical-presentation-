import os
from fastapi.testclient import TestClient


def test_org_key_reaches_openrouter_call(monkeypatch):
    os.environ.setdefault("LM_SERVICE_TOKEN", "t")
    from engine import main
    seen = {}

    class R:
        status_code = 200
        def json(self):
            return {"data": {"label": "x", "usage": 1.5, "limit": 10, "limit_remaining": 8.5}}

    async def fake_get(self, url, headers=None):
        seen["auth"] = headers["Authorization"]
        return R()
    monkeypatch.setattr("httpx.AsyncClient.get", fake_get)
    c = TestClient(main.app)
    h = {"x-service-token": os.environ["LM_SERVICE_TOKEN"], "x-ai-key": "sk-or-v1-orgkey"}
    r = c.get("/llm/credits", headers=h)
    assert r.status_code == 200 and r.json()["key"] == "org" and r.json()["limit_remaining"] == 8.5
    assert seen["auth"] == "Bearer sk-or-v1-orgkey"
    # a sync endpoint run in the thread pool sees the same key in its router
    from engine.llm import router as rt
    got = {}
    orig = rt.Router.__init__
    def spy(self, *a, **k):
        orig(self, *a, **k); got["h"] = self.headers["Authorization"]
    monkeypatch.setattr(rt.Router, "__init__", spy)
    c.post("/research/plan", json={"brief": {"objective": "x"}}, headers=h)
    assert got.get("h") == "Bearer sk-or-v1-orgkey"
