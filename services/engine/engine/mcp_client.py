"""A small client for remote MCP servers (streamable HTTP), used to search libraries a customer connects.

Only https addresses on the public internet are allowed. Results are untrusted text: the explore agent treats them
as data, and every source it keeps is checked against PubMed, Crossref or ClinicalTrials.gov before it counts.
"""
from __future__ import annotations

import ipaddress
import json
import re
import socket
from urllib.parse import urlparse

import httpx

PROTOCOL = "2025-06-18"
MAX_BYTES = 2_000_000


class McpError(RuntimeError):
    pass


def check_url(url: str) -> str:
    u = urlparse(url.strip())
    if u.scheme != "https" or not u.hostname or u.username or u.password:
        raise McpError("Use an https address with no user name or password in it.")
    try:
        infos = socket.getaddrinfo(u.hostname, u.port or 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise McpError(f"Can't find {u.hostname}") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise McpError("That address points to a private network, which isn't allowed.")
    return url.strip()


def _safe_name(s: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "_", s)[:40] or "x"


class McpClient:
    def __init__(self, name: str, url: str, headers: dict[str, str] | None = None, timeout: float = 45.0):
        self.name = _safe_name(name)
        self.url = check_url(url)
        self.headers = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json",
                        **{k: v for k, v in (headers or {}).items() if k and v}}
        self.http = httpx.AsyncClient(timeout=timeout, follow_redirects=False)
        self.session: str | None = None
        self._id = 0

    async def close(self):
        await self.http.aclose()

    async def _rpc(self, method: str, params: dict | None = None, notify: bool = False):
        body: dict = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notify:
            self._id += 1
            body["id"] = self._id
        h = dict(self.headers)
        if self.session:
            h["Mcp-Session-Id"] = self.session
        h["MCP-Protocol-Version"] = PROTOCOL
        try:
            r = await self.http.post(self.url, json=body, headers=h)
        except httpx.HTTPError as e:
            raise McpError(f"{self.name}: {e}") from e
        if r.headers.get("mcp-session-id"):
            self.session = r.headers["mcp-session-id"]
        if notify:
            return None
        if r.status_code in (401, 403):
            raise McpError(f"{self.name}: the server refused the key (HTTP {r.status_code})")
        if r.status_code >= 400:
            raise McpError(f"{self.name}: HTTP {r.status_code}")
        if len(r.content) > MAX_BYTES:
            raise McpError(f"{self.name}: answer too large")
        msg = self._read(r, body["id"])
        if "error" in msg:
            raise McpError(f"{self.name}: {msg['error'].get('message', 'error')}")
        return msg.get("result", {})

    @staticmethod
    def _read(r: httpx.Response, want_id: int) -> dict:
        if "text/event-stream" in r.headers.get("content-type", ""):
            for block in r.text.split("\n\n"):
                data = "\n".join(l[5:].lstrip() for l in block.splitlines() if l.startswith("data:"))
                if not data:
                    continue
                try:
                    m = json.loads(data)
                except ValueError:
                    continue
                if isinstance(m, dict) and m.get("id") == want_id:
                    return m
            raise McpError("no answer in the event stream")
        m = r.json()
        if isinstance(m, list):
            m = next((x for x in m if x.get("id") == want_id), {})
        return m

    async def start(self) -> dict:
        info = await self._rpc("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                              "clientInfo": {"name": "LuminaMed", "version": "0.1"}})
        await self._rpc("notifications/initialized", notify=True)
        return info

    async def tools(self) -> list[dict]:
        out, cursor = [], None
        for _ in range(5):
            res = await self._rpc("tools/list", {"cursor": cursor} if cursor else {})
            out += res.get("tools", [])
            cursor = res.get("nextCursor")
            if not cursor:
                break
        return out[:40]

    async def call(self, tool: str, args: dict) -> str:
        res = await self._rpc("tools/call", {"name": tool, "arguments": args})
        parts = []
        for c in res.get("content", []):
            if c.get("type") == "text":
                parts.append(c.get("text", ""))
            elif c.get("type") == "resource":
                parts.append(str(c.get("resource", {}).get("text", "")))
        if res.get("structuredContent"):
            parts.append(json.dumps(res["structuredContent"])[:20000])
        text = "\n".join(parts)
        return ("[tool reported an error] " if res.get("isError") else "") + text
