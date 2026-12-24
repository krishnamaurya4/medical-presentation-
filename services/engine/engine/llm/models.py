"""The models LuminaMed can use through OpenRouter.

Ids and prices were checked on openrouter.ai on 24 Dec 2026. Prices change: in production,
refresh them from GET /api/v1/models on start and once a day (see Router.refresh_prices).
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Model:
    key: str
    id: str  # OpenRouter model id
    kind: str  # text, vision, rank, web, image
    free: bool
    in_per_m: float = 0.0  # USD per million input tokens
    out_per_m: float = 0.0
    per_image: float = 0.0
    note: str = ""


MODELS: dict[str, Model] = {m.key: m for m in [
    Model("glm-free", "z-ai/glm-5.3:free", "text", True, note="Strong free model for routine text"),
    Model("nemo-ultra-free", "nvidia/nemotron-3-ultra-550b-a55b:free", "text", True, note="Free reasoning model"),
    Model("nemo-light-free", "nvidia/nemotron-3.5-lightning:free", "text", True, note="Fast free model for short text"),
    Model("nemo-vl-free", "nvidia/nemotron-3.5-super-vl:free", "vision", True, note="Free model that reads images and PDF pages"),
    Model("rerank-free", "nvidia/nemotron-3.5-rerank-8b:free", "rank", True, note="Free reranker"),
    Model("haiku", "anthropic/claude-haiku-5.5", "text", False, 0.10, 0.50),
    Model("sonnet", "anthropic/claude-sonnet-5.6", "text", False, 2.0, 10.0),
    Model("opus", "anthropic/claude-opus-5.6", "text", False, 4.0, 20.0),
    Model("sonar", "perplexity/sonar", "web", False, 1.0, 1.0),
    Model("sonar-pro", "perplexity/sonar-pro-search", "web", False, 3.0, 15.0),
    Model("muse", "meta/muse-image-2", "image", False, per_image=0.01),
    Model("recraft", "recraft/recraft-v4.1-flash-v2", "image", False, per_image=0.007),
    Model("nano", "google/gemini-3.1-flash-image", "image", False, 0.5, 60.0),
]}
# Claude models also read images, so they can stand in for the free vision model on confidential pages.
VISION_CAPABLE = {"nemo-vl-free", "haiku", "sonnet", "opus"}


NAMES = {"glm-free": "GLM 5.3", "nemo-ultra-free": "Nemotron 3 Ultra", "nemo-light-free": "Nemotron 3.5 Lightning",
         "nemo-vl-free": "Nemotron 3.5 Vision", "rerank-free": "Nemotron Rerank", "haiku": "Claude Haiku 5.5",
         "sonnet": "Claude Sonnet 5.6", "opus": "Claude Opus 5.6", "sonar": "Perplexity Sonar", "sonar-pro": "Perplexity Sonar Pro",
         "muse": "Muse Image 2", "recraft": "Recraft 4.1 Flash", "nano": "Gemini 3.1 Flash Image"}


def display_name(key: str) -> str:
    return NAMES.get(key, MODELS[key].id if key in MODELS else key)
