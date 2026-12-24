"""Prompts for the model steps. Each asks for JSON so the answer can be checked in Python."""
from __future__ import annotations

import json

RULES = (
    "You work for a pharmaceutical medical affairs team. Everything you write goes through medical and MLR review. "
    "Never invent numbers, studies, quotes or references. Use only the sources given. Keep every number exactly as "
    "the source has it. No superlatives (best, safest, superior) or absolute claims. Use generic drug names. "
    "Stay within the approved indications given. Plain British English."
)


def sys(extra: str = "") -> dict:
    return {"role": "system", "content": RULES + (" " + extra if extra else "")}


def search_terms(brief: dict) -> list[dict]:
    return [sys(), {"role": "user", "content": (
        "Plan the literature search for this brief. Reply with only JSON: "
        '{"concepts":[{"name":"...","terms":["synonyms and drug names"],"mesh":["MeSH headings"]}],'
        '"pubmed":"a PubMed query using [Mesh] and [tiab] tags",'
        '"europepmc":"a Europe PMC query","ctgov":"a ClinicalTrials.gov search term",'
        '"openalex":"plain-word query with AND/OR","drugs":["generic drug names in the brief"],"targets":["gene or protein targets, if any"],'
        '"include_types":["Randomized Controlled Trial", "Systematic Review", ...],"years":[from,to],'
        '"questions":["the evidence questions the deck must answer"]}\n\nBrief:\n' + json.dumps(brief, ensure_ascii=False))}]


def screen(brief: dict, items: list[dict]) -> list[dict]:
    return [sys(), {"role": "user", "content": (
        "Screen these records against the brief. Include a record only if it can answer one of the evidence questions. "
        'Reply with only JSON: {"decisions":[{"key":"...","include":true|false,"reason":"at most 12 words"}]} '
        "with one decision for every record, in the same order.\n\nBrief:\n" + json.dumps(brief, ensure_ascii=False)
        + "\n\nRecords:\n" + json.dumps(items, ensure_ascii=False))}]


def extract(question: str, record: dict, text: str) -> list[dict]:
    return [sys("Copy passages word for word."), {"role": "user", "content": (
        "From this source, extract the findings that answer the question. For each finding give the exact passage "
        "copied word for word from the text, and the numbers in it. Reply with only JSON: "
        '{"design":"...","population":"...","n":"...","arms":"...","follow_up":"...",'
        '"findings":[{"claim":"one sentence in plain words","passage":"exact words from the text","numbers":["0.86","95% CI 0.74 to 0.99"]}],'
        '"limitations":"..."}\n\nQuestion: ' + question + "\n\nSource: " + json.dumps(record, ensure_ascii=False)
        + "\n\nText:\n" + text[:120000])}]


def write_deck(brief: dict, outline: list[dict], evidence: list[dict], layouts: list[str]) -> list[dict]:
    return [sys("Each slide makes one point. Headlines are full-sentence claims of at most 15 words. At most 40 words of body text per slide."),
            {"role": "user", "content": (
        "Write the slides for this outline from the evidence only. Every claim cites the evidence keys it rests on. "
        "Include a safety slide for fair balance and end with references. Reply with only JSON: "
        '{"slides":[{"layout":"one of ' + "|".join(layouts) + '","kicker":"short label","title":"headline",'
        '"blocks":[{"type":"text|bullets|stat|table|chart|steps","...":"..."}],"cites":["evidence keys"],"notes":"speaker notes"}]}'
        "\n\nBrief:\n" + json.dumps(brief, ensure_ascii=False) + "\n\nOutline:\n" + json.dumps(outline, ensure_ascii=False)
        + "\n\nEvidence:\n" + json.dumps(evidence, ensure_ascii=False))}]


def review(deck_text: str, evidence: list[dict], approved: list[str]) -> list[dict]:
    return [sys(), {"role": "user", "content": (
        "Review this deck as a medical and regulatory reviewer. Find claims the evidence does not support, numbers that "
        "do not match, missing fair balance, promotional wording and possible off-label statements. Reply with only JSON: "
        '{"findings":[{"slide":1,"severity":"high|medium|low","issue":"...","quote":"exact words","fix":"replacement or null"}]}'
        "\n\nApproved indications: " + "; ".join(approved) + "\n\nEvidence:\n" + json.dumps(evidence, ensure_ascii=False)
        + "\n\nDeck:\n" + deck_text)}]
