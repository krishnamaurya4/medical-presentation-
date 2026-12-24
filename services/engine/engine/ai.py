"""Editor AI actions. Each answer is checked in Python before the editor uses it."""
from __future__ import annotations

from .checks import numbers_in, wording
from .llm.prompts import RULES, sys
from .llm.router import Router
from .svg import sanitize_svg

ICONS = ["heart", "kidney", "people", "pill", "chart", "shield", "clock", "flask", "drop", "check"]


def _nums(texts: list[str]) -> set[str]:
    return {n.replace(" ", "") for t in texts for n in numbers_in(t)}


async def slide_edit(router: Router, texts: list[str], instruction: str, *, confidential: bool) -> dict:
    """Rewrite a slide's text pieces in place. Rejects answers that add numbers or promotional wording."""
    src = _nums(texts)

    def ok(d):
        if not isinstance(d, dict) or not isinstance(d.get("texts"), list) or len(d["texts"]) != len(texts):
            raise ValueError("must return the same number of text pieces")
        new = _nums([str(t) for t in d["texts"]])
        if new - src:
            raise ValueError(f"added numbers not on the slide: {sorted(new - src)[:3]}")
        if any(wording(str(t)) for t in d["texts"]) and not any(wording(t) for t in texts):
            raise ValueError("added promotional wording")
    msgs = [sys("Keep safety and fair-balance text. Keep roughly the same length, because the text must fit the layout."),
            {"role": "user", "content": f'Instruction: "{instruction}"\nThe slide\'s text pieces, in order, as a JSON array:\n{texts}\n'
             'Reply with only JSON: {"texts":[the same number of pieces, edited],"note":"one sentence on what changed and what a medical reviewer should check"}'}]
    res = await router.run("write", msgs, json_mode=True, validate=ok, confidential=confidential)
    return {"texts": [str(t) for t in res["data"]["texts"]], "note": str(res["data"].get("note", "")), "model": res["model"]}


async def text_to_visual(router: Router, text: str, kind: str, *, confidential: bool) -> dict:
    """Turn text into infographic items. Every number must come from the text."""
    src = _nums([text])

    def ok(d):
        items = d.get("items") if isinstance(d, dict) else None
        if not items or not isinstance(items, list):
            raise ValueError("no items")
        if _nums([f"{i.get('t', '')} {i.get('d', '')} {i.get('v', '')}" for i in items]) - src:
            raise ValueError("a number is not in the text")
    msgs = [sys(), {"role": "user", "content": (
        f"Turn this text into an infographic of type {kind}. Reply with only JSON: "
        '{"title":"short title or empty","items":[{"t":"heading, at most 5 words","d":"detail, at most 14 words",'
        f'"v":"the key number copied exactly from the text, or empty","icon":"one of {"|".join(ICONS)}"}}]}} with 2 to 6 items.\n\nText:\n' + text[:8000])}]
    res = await router.run("chat", msgs, json_mode=True, validate=ok, confidential=confidential)
    d = res["data"]
    return {"title": str(d.get("title", "")), "items": [{"t": str(i.get("t", "")), "d": str(i.get("d", "")), "v": str(i.get("v", "")),
            "icon": i.get("icon") if i.get("icon") in ICONS else "check"} for i in d["items"][:6]], "model": res["model"]}


async def diagram(router: Router, prompt: str, palette: list[str], *, edit_of: str | None = None, confidential: bool) -> dict:
    """An editable SVG diagram, drawn as code. Unsafe or broken SVG is rejected and retried."""
    holder: dict = {}

    def ok(text):
        svg = sanitize_svg(text)
        if not svg:
            raise ValueError("not a usable SVG")
        holder["svg"] = svg
    if edit_of:
        ask = f'Here is an SVG from a pharmaceutical slide. Apply this edit precisely and change nothing else: "{prompt}". Keep the viewBox and style. Reply with only the full SVG.\n\n{edit_of[:120000]}'
    else:
        ask = (f"Draw one professional scientific diagram as a single SVG for a pharmaceutical slide. Subject: {prompt}. "
               f'Use viewBox="0 0 800 500", only these colours plus white and #13201f: {", ".join(palette)}. Flat shapes, rounded corners, '
               "Arial text, at most 6 labels of 1 to 3 words. No images, links, scripts, CSS or fonts. No real people, logos or product packs, "
               "and no data that is not in the subject. Reply with only the SVG.")
    res = await router.run("diagram", [sys(), {"role": "user", "content": ask}], validate=ok, confidential=confidential, max_tokens=12000)
    return {"svg": holder["svg"], "model": res["model"]}
