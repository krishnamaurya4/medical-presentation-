"""The deck spec: the one format the web editor saves and the exporter reads.

Text may hold citation markers like [[e1]]; export turns them into superscript numbers,
numbered by first use across the deck.
"""
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class Theme(BaseModel):
    main: str = "#0d5c63"
    dark: str = "#0b3f43"
    accent: str = "#ff6b4a"
    light: str = "#f6f2ec"
    ink: str = "#13201f"
    heading_font: str = "Plus Jakarta Sans"
    body_font: str = "Inter"


class Series(BaseModel):
    name: str
    values: list[float]


class Block(BaseModel):
    type: Literal["text", "bullets", "stat", "table", "chart", "steps", "forest", "evidence", "image", "info"]
    text: str = ""
    items: list = Field(default_factory=list)  # bullets: [str]; steps: [{"title","detail"}]
    value: str = ""
    label: str = ""
    detail: str = ""
    rows: list[list[str | float]] = Field(default_factory=list)  # table rows; forest: [[label, est, lo, hi]]
    header: bool = True
    highlight: int | None = None
    kind: str = "column"  # chart: column, bar, line, pie, donut; info: tiles, kpi, steps, compare
    labels: list[str] = Field(default_factory=list)
    series: list[Series] = Field(default_factory=list)
    title: str = ""
    unit: str = ""
    show_values: bool = True
    meta: list[list[str]] = Field(default_factory=list)  # evidence card: [[label, value]]
    image: str = ""  # data URL
    png: str = ""  # PNG copy of an SVG image, made in the browser, used when the server can't rasterise SVG
    caption: str = ""


class Element(Block):
    """A block placed freely by the editor, in % of the slide."""
    x: float
    y: float
    w: float
    h: float


class Slide(BaseModel):
    layout: Literal["cover", "section", "content", "two_column", "references"] = "content"
    kicker: str = ""
    title: str = ""
    subtitle: str = ""
    blocks: list[Block] = Field(default_factory=list)
    elements: list[Element] = Field(default_factory=list)
    background: Literal["white", "warm", "tint", "dark", "grad"] = "white"
    notes: str = ""
    skip: bool = False


class Deck(BaseModel):
    title: str
    client: str = "Sample Pharma"
    footer: str = "For scientific exchange only"
    theme: Theme = Field(default_factory=Theme)
    slides: list[Slide]
    references: dict[str, list[tuple[str, bool]]] = Field(default_factory=dict)  # key -> formatted runs
    draft: bool = True
