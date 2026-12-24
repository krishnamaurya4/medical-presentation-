import asyncio
import json

import httpx
import pytest
import respx

from engine.agent import explore as ex
from engine.llm.router import Router
from engine.mcp_client import McpClient, McpError, check_url
from engine.models import Record

OR = "https://openrouter.ai/api/v1/chat/completions"
MCP = "https://library.example.org/mcp"


def test_check_url_blocks_private_and_plain_http(monkeypatch):
    with pytest.raises(McpError):
        check_url("http://library.example.org/mcp")
    monkeypatch.setattr("socket.getaddrinfo", lambda *a, **k: [(0, 0, 0, "", ("10.0.0.5", 443))])
    with pytest.raises(McpError):
        check_url("https://internal.example.org/mcp")


@respx.mock
def test_mcp_client_reads_json_and_sse(monkeypatch):
    monkeypatch.setattr("socket.getaddrinfo", lambda *a, **k: [(0, 0, 0, "", ("93.184.216.34", 443))])
    def handler(req):
        b = json.loads(req.content)
        if b["method"] == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": b["id"], "result": {"serverInfo": {"name": "Lib"}}}, headers={"mcp-session-id": "s1"})
        if "id" not in b:
            return httpx.Response(202)
        assert req.headers["mcp-session-id"] == "s1" and req.headers["x-key"] == "k"
        if b["method"] == "tools/list":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": b["id"], "result": {"tools": [{"name": "search", "inputSchema": {"type": "object"}}]}})
        sse = f'event: message\ndata: {json.dumps({"jsonrpc": "2.0", "id": b["id"], "result": {"content": [{"type": "text", "text": "PMID 26378978"}]}})}\n\n'
        return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
    respx.post(MCP).mock(side_effect=handler)

    async def go():
        c = McpClient("My Lib", MCP, {"x-key": "k"})
        await c.start()
        tools = await c.tools()
        out = await c.call("search", {"q": "x"})
        await c.close()
        return tools, out
    tools, out = asyncio.run(go())
    assert tools[0]["name"] == "search" and "26378978" in out


@respx.mock
def test_explore_uses_tools_and_keeps_only_verified(monkeypatch):
    monkeypatch.setattr("socket.getaddrinfo", lambda *a, **k: [(0, 0, 0, "", ("93.184.216.34", 443))])
    answers = iter([
        {"choices": [{"message": {"content": "", "tool_calls": [{"id": "t1", "type": "function", "function": {"name": "search_pubmed", "arguments": json.dumps({"query": "empagliflozin outcomes"})}}]}}], "usage": {"cost": 0.01}},
        {"choices": [{"message": {"content": json.dumps({"candidates": [{"title": "EMPA-REG", "pmid": "26378978", "why": "CV death"},
                                                                          {"title": "Made up", "doi": "10.9999/fake", "why": "x"}], "summary": "ok"})}}], "usage": {"cost": 0.01}},
    ])
    respx.post(OR).mock(side_effect=lambda req: httpx.Response(200, json=next(answers)))

    class FakeSearch:
        def __init__(self, *a, **k): pass
        async def search(self, q):
            from engine.models import SearchResult
            return SearchResult(library="pubmed", query=q.query, total=1, records=[Record(source="pubmed", source_id="26378978", title="EMPA-REG", pmid="26378978")])
        async def close(self): pass
    monkeypatch.setitem(ex.BUILTIN, "search_pubmed", ("PubMed", FakeSearch, "q"))

    async def fake_verify(cands):
        keep = [Record(source="pubmed", source_id="26378978", title="EMPA-REG", pmid="26378978")] if any(c.get("pmid") == "26378978" for c in cands) else []
        return keep, [c for c in cands if c.get("pmid") != "26378978"]
    monkeypatch.setattr(ex, "verify", fake_verify)

    out = asyncio.run(ex.explore(Router(), {"objective": "x"}, connections=[], builtins=["search_pubmed"], confidential=True))
    assert [r["pmid"] for r in out["records"]] == ["26378978"]
    assert out["unverified"][0]["doi"] == "10.9999/fake"
    assert out["log"][0]["tool"] == "search_pubmed" and out["log"][0]["total"] == 1
