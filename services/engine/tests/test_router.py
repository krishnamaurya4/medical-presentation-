import asyncio
import json

import httpx
import pytest
import respx

from engine.llm.router import Budget, RouteError, Router, parse_json

URL = "https://openrouter.ai/api/v1/chat/completions"


def reply(content, cost=0.001):
    return httpx.Response(200, json={"choices": [{"message": {"content": content}}],
                                     "usage": {"prompt_tokens": 100, "completion_tokens": 50, "cost": cost}})


def test_parse_json():
    assert parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert parse_json('Here it is: {"a": [1, 2]} thanks') == {"a": [1, 2]}
    with pytest.raises(ValueError):
        parse_json("no json")


def test_free_models_never_for_quality_critical_or_confidential():
    r = Router({"screen": "glm-free", "chat": "glm-free"})
    assert [m.key for m in r.choose("screen")] == ["haiku", "sonnet"]  # screening is quality-critical
    assert r.choose("chat")[0].key == "glm-free"
    assert all(not m.free for m in r.choose("chat", confidential=True))
    assert r.choose("figs", confidential=True)[0].key == "sonnet"  # vision on a confidential page uses Claude
    assert r.choose("plan")[0].id == "anthropic/claude-sonnet-5.6"


@respx.mock
def test_fallback_when_answer_fails_check():
    calls = []

    def handler(req):
        body = json.loads(req.content)
        calls.append(body)
        return reply("not json") if body["model"].endswith(":free") else reply('{"ok": true}')
    respx.post(URL).mock(side_effect=handler)

    async def go():
        r = Router()
        return r, await r.run("chat", [{"role": "user", "content": "hi"}], json_mode=True)
    r, res = asyncio.run(go())
    assert res["data"] == {"ok": True} and res["model"] == "anthropic/claude-haiku-5.5" and len(res["tries"]) == 1
    assert "response_format" not in calls[0] and calls[1]["response_format"] == {"type": "json_object"}
    assert [c["ok"] for c in r.budget.calls] == [False, True]


@respx.mock
def test_confidential_asks_for_no_data_collection_and_budget_stops():
    seen = []
    respx.post(URL).mock(side_effect=lambda req: (seen.append(json.loads(req.content)), reply("fine", cost=0.5))[1])

    async def go():
        r = Router(budget=Budget(0.6))
        await r.run("write", [{"role": "user", "content": "x"}], confidential=True)
        await r.run("write", [{"role": "user", "content": "x"}])
        with pytest.raises(RouteError):
            await r.run("write", [{"role": "user", "content": "x"}])
        return r
    r = asyncio.run(go())
    assert seen[0]["provider"] == {"data_collection": "deny"} and "provider" not in seen[1]
    assert round(r.budget.spent_usd, 2) == 1.0 and len(seen) == 2


@respx.mock
def test_image():
    respx.post(URL).mock(return_value=httpx.Response(200, json={"choices": [{"message": {"content": "", "images": [
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}}]}}], "usage": {}}))
    res = asyncio.run(Router().image("a kidney diagram"))
    assert res["model"] == "meta/muse-image-2" and res["data_url"].startswith("data:image/png")
