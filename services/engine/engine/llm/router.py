"""Picks the model for each task, calls it through OpenRouter, checks the answer, and falls back.

Principles (set by the product owner, 24 Dec 2026):
- Python does every step that code can do exactly; those steps never reach this module.
- Free models only where they are as good as a paid one for that task, and never with confidential data.
- Claude wherever quality depends on the model: planning, evidence, writing, review.
- Every answer passes a validator. A free model's failure falls back to Claude Haiku, then Sonnet.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable

import httpx

from ..config import get_settings
from .models import MODELS, VISION_CAPABLE, Model


@dataclass(frozen=True)
class Task:
    key: str
    label: str
    default: str
    allowed: tuple[str, ...]
    quality_critical: bool  # True: free models are never chosen, whatever the settings say
    fallback: tuple[str, ...] = ("haiku", "sonnet")


TASKS: dict[str, Task] = {t.key: t for t in [
    Task("terms", "Turn the brief into search terms", "sonnet", ("sonnet", "haiku", "glm-free"), False, ("sonnet",)),
    Task("screen", "Screen abstracts in or out", "haiku", ("haiku", "sonnet", "glm-free"), True, ("sonnet",)),
    Task("figs", "Read figures and scanned pages", "nemo-vl-free", ("nemo-vl-free", "sonnet", "haiku"), False, ("sonnet",)),
    Task("small", "Titles, summaries, alt text, file names", "nemo-light-free", ("nemo-light-free", "glm-free", "haiku"), False, ("haiku",)),
    Task("chat", "Simple chat replies and small edits", "glm-free", ("glm-free", "haiku", "sonnet"), False, ("haiku", "sonnet")),
    Task("plan", "Research planning", "sonnet", ("sonnet", "opus"), True, ("opus",)),
    Task("extract", "Evidence extraction", "sonnet", ("sonnet", "opus"), True, ("opus",)),
    Task("write", "Medical writing", "sonnet", ("sonnet", "opus"), True, ("opus",)),
    Task("review", "Medical and regulatory review", "opus", ("opus", "sonnet"), True, ("sonnet",)),
    Task("agent", "Chat deck builder", "sonnet", ("sonnet", "opus"), True, ("opus",)),
    Task("explore", "Explore agent across connected libraries", "sonnet", ("sonnet", "opus"), True, ("opus",)),
    Task("web", "Web search for new or grey sources", "sonar", ("sonar", "sonar-pro"), True, ("sonar-pro",)),
    Task("diagram", "Diagrams and infographics as SVG", "sonnet", ("sonnet", "glm-free", "haiku"), False, ("sonnet",)),
    Task("image", "Illustrations and image edits", "muse", ("muse", "recraft", "nano"), False, ("nano",)),
]}


class RouteError(RuntimeError):
    pass


@dataclass
class Budget:
    limit_usd: float
    spent_usd: float = 0.0
    calls: list[dict] = field(default_factory=list)

    def add(self, model: Model, usage: dict, task: str, ok: bool):
        cost = usage.get("cost")
        if cost is None:
            cost = (usage.get("prompt_tokens", 0) * model.in_per_m + usage.get("completion_tokens", 0) * model.out_per_m) / 1e6
            cost += model.per_image * usage.get("images", 0)
        self.spent_usd += float(cost or 0)
        self.calls.append({"task": task, "model": model.id, "cost_usd": round(float(cost or 0), 5), "ok": ok,
                           "tokens_in": usage.get("prompt_tokens", 0), "tokens_out": usage.get("completion_tokens", 0)})

    def check(self, model: Model):
        if not model.free and self.spent_usd >= self.limit_usd:
            raise RouteError(f"Spend limit of ${self.limit_usd:.2f} for this run reached; nothing more was sent.")


def parse_json(text: str) -> Any:
    """Read a JSON value from a model answer: whole text, a fenced block, or the outermost braces."""
    t = text.strip()
    for cand in (t, *re.findall(r"```(?:json)?\s*([\s\S]*?)```", t)):
        try:
            return json.loads(cand)
        except (ValueError, TypeError):
            pass
    for o, c in (("{", "}"), ("[", "]")):
        i, j = t.find(o), t.rfind(c)
        if i != -1 and j > i:
            try:
                return json.loads(t[i: j + 1])
            except ValueError:
                pass
    raise ValueError("no JSON in answer")


import contextvars

# The organisation's own OpenRouter key for this request, sent by the web app's server; the engine's key is the fallback.
ORG_AI_KEY: contextvars.ContextVar[str] = contextvars.ContextVar("org_ai_key", default="")


class Router:
    def __init__(self, routes: dict[str, str] | None = None, *, budget: Budget | None = None,
                 client: httpx.AsyncClient | None = None, allow_free_with_confidential: bool = False):
        s = get_settings()
        self.routes = routes or {}
        self.budget = budget or Budget(s.max_spend_per_run_usd)
        self.allow_free_conf = allow_free_with_confidential
        self.client = client or httpx.AsyncClient(base_url=s.openrouter_base_url, timeout=180)
        self.headers = {"Authorization": f"Bearer {ORG_AI_KEY.get() or s.openrouter_api_key}", "HTTP-Referer": s.app_url, "X-Title": s.app_name}

    def choose(self, task: str, *, confidential: bool = False, needs_vision: bool = False) -> list[Model]:
        """The ordered list of models to try for this task: the chosen one, then fallbacks."""
        t = TASKS[task]
        first = self.routes.get(task, t.default)
        if first not in t.allowed:
            first = t.default
        chain = list(dict.fromkeys([first, t.default, *t.fallback]))
        out = []
        for k in chain:
            m = MODELS[k]
            if m.free and (t.quality_critical or (confidential and not self.allow_free_conf)):
                continue
            if needs_vision and k not in VISION_CAPABLE:
                continue
            out.append(m)
        if not out:
            raise RouteError(f"No model allowed for {task} with these settings")
        return out

    async def _call(self, m: Model, messages: list[dict], *, confidential: bool, json_mode: bool, max_tokens: int,
                    temperature: float, extra: dict | None) -> tuple[str, dict, dict]:
        body: dict[str, Any] = {"model": m.id, "messages": messages, "max_tokens": max_tokens,
                                "temperature": temperature, "usage": {"include": True}}
        if json_mode and not m.free:
            body["response_format"] = {"type": "json_object"}
        if confidential:
            # Only providers that do not store or train on prompts.
            body["provider"] = {"data_collection": "deny"}
        if extra:
            body.update(extra)
        r = await self.client.post("/chat/completions", json=body, headers=self.headers)
        if r.status_code >= 400:
            raise RouteError(f"{m.id}: HTTP {r.status_code} {r.text[:200]}")
        d = r.json()
        if d.get("error"):
            raise RouteError(f"{m.id}: {d['error']}")
        msg = (d.get("choices") or [{}])[0].get("message") or {}
        return msg.get("content") or "", d.get("usage") or {}, msg

    async def run(self, task: str, messages: list[dict], *, confidential: bool = False, json_mode: bool = False,
                  validate: Callable[[Any], None] | None = None, needs_vision: bool = False, max_tokens: int = 4000,
                  temperature: float = 0.2, extra: dict | None = None) -> dict:
        """Run a task. Returns {"text", "data" (parsed JSON when json_mode), "model", "tries"}.

        validate(data_or_text) should raise ValueError when the answer is not good enough;
        the router then tries the next model in the chain.
        """
        errors = []
        for m in self.choose(task, confidential=confidential, needs_vision=needs_vision):
            self.budget.check(m)
            try:
                text, usage, _ = await self._call(m, messages, confidential=confidential, json_mode=json_mode,
                                                  max_tokens=max_tokens, temperature=temperature, extra=extra)
            except (RouteError, httpx.HTTPError) as e:
                errors.append(f"{m.id}: {e}")
                continue
            try:
                data = parse_json(text) if json_mode else text
                if not text.strip():
                    raise ValueError("empty answer")
                if validate:
                    validate(data)
            except ValueError as e:
                self.budget.add(m, usage, task, ok=False)
                errors.append(f"{m.id}: answer failed the check ({e})")
                continue
            self.budget.add(m, usage, task, ok=True)
            return {"text": text, "data": data, "model": m.id, "tries": errors}
        raise RouteError(f"{TASKS[task].label} failed on every allowed model: " + " | ".join(errors))

    async def image(self, prompt: str, *, edit_of: str | None = None) -> dict:
        """Generate or edit an image. Returns {"data_url", "model"}. edit_of is a data URL of the image to change."""
        for m in self.choose("image"):
            self.budget.check(m)
            content: Any = prompt if not edit_of else [{"type": "text", "text": prompt},
                                                       {"type": "image_url", "image_url": {"url": edit_of}}]
            try:
                _, usage, msg = await self._call(m, [{"role": "user", "content": content}], confidential=False, json_mode=False,
                                                 max_tokens=1000, temperature=0.7, extra={"modalities": ["image", "text"]})
            except (RouteError, httpx.HTTPError):
                continue
            imgs = msg.get("images") or []
            url = imgs[0].get("image_url", {}).get("url") if imgs else None
            self.budget.add(m, {**usage, "images": len(imgs)}, "image", ok=bool(url))
            if url:
                return {"data_url": url, "model": m.id}
        raise RouteError("No image model returned an image")

    async def refresh_prices(self):  # pragma: no cover - network
        """Read current prices from OpenRouter so cost estimates stay right."""
        r = await self.client.get("/models", headers=self.headers)
        live = {m["id"]: m for m in r.json().get("data", [])}
        return {k: live.get(v.id, {}).get("pricing") for k, v in MODELS.items()}
