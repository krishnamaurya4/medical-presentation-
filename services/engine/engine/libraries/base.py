from __future__ import annotations

import asyncio
import time
import httpx

from ..config import get_settings
from ..models import SearchQuery, SearchResult


class LibraryError(RuntimeError):
    pass


class LibraryClient:
    """Base for a public library API. Subclasses set name, base_url and rate."""

    name = "base"
    base_url = ""
    min_interval = 0.34  # seconds between requests (PubMed without a key allows 3 a second)

    def __init__(self, client: httpx.AsyncClient | None = None):
        s = get_settings()
        ua = f"{s.app_name}/0.1" + (f" (mailto:{s.contact_email})" if s.contact_email else "")
        self._own = client is None
        self.client = client or httpx.AsyncClient(timeout=s.http_timeout, headers={"User-Agent": ua})
        self._last = 0.0
        self._lock = asyncio.Lock()

    async def close(self):
        if self._own:
            await self.client.aclose()

    async def _get(self, url: str, params: dict | None = None, retries: int = 3) -> httpx.Response:
        for attempt in range(retries):
            async with self._lock:
                wait = self.min_interval - (time.monotonic() - self._last)
                if wait > 0:
                    await asyncio.sleep(wait)
                self._last = time.monotonic()
            try:
                r = await self.client.get(url, params=params)
            except httpx.HTTPError as e:
                if attempt == retries - 1:
                    raise LibraryError(f"{self.name}: {e}") from e
                await asyncio.sleep(1.5 * (attempt + 1))
                continue
            if r.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                await asyncio.sleep(float(r.headers.get("Retry-After", 1.5 * (attempt + 1))))
                continue
            if r.status_code >= 400:
                raise LibraryError(f"{self.name}: HTTP {r.status_code}")
            return r
        raise LibraryError(f"{self.name}: no response")

    async def search(self, q: SearchQuery) -> SearchResult:  # pragma: no cover - abstract
        raise NotImplementedError
