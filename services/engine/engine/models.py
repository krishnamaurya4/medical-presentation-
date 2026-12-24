"""Shared data shapes. The web app stores the same shapes in Supabase."""
from __future__ import annotations

from enum import Enum
from typing import Literal
from pydantic import BaseModel, Field


class Access(str, Enum):
    free_full_text = "free_full_text"
    abstract_only = "abstract_only"
    paid = "paid"
    unknown = "unknown"


class Author(BaseModel):
    family: str
    given: str = ""  # initials or given names

    def initials(self) -> str:
        parts = [p for p in self.given.replace(".", " ").replace("-", " ").split() if p]
        if len(parts) == 1 and parts[0].isupper() and len(parts[0]) <= 3:
            return parts[0]
        return "".join(p[0].upper() for p in parts)


class Record(BaseModel):
    """One source found by a library search, before or after screening."""

    source: str  # pubmed, europepmc, ctgov, crossref, openalex, upload
    source_id: str
    title: str
    authors: list[Author] = Field(default_factory=list)
    journal: str = ""
    year: int | None = None
    volume: str = ""
    issue: str = ""
    pages: str = ""
    doi: str = ""
    pmid: str = ""
    pmcid: str = ""
    nct_id: str = ""
    abstract: str = ""
    publication_types: list[str] = Field(default_factory=list)
    url: str = ""
    access: Access = Access.unknown
    language: str = ""
    retracted: bool = False
    extra: dict = Field(default_factory=dict)

    def key(self) -> str:
        return self.doi.lower() or (f"pmid:{self.pmid}" if self.pmid else "") or (
            f"nct:{self.nct_id}" if self.nct_id else f"{self.source}:{self.source_id}")


class SearchQuery(BaseModel):
    library: str
    query: str
    date_from: str | None = None  # YYYY or YYYY/MM/DD
    date_to: str | None = None
    max_results: int = 200


class SearchResult(BaseModel):
    library: str
    query: str  # exactly what was sent, so a reviewer can rerun it
    total: int
    records: list[Record]
    url: str = ""  # the request URL without keys


class Claim(BaseModel):
    """A sentence on a slide or in a document, linked to the passage that supports it."""

    text: str
    record_key: str | None = None
    passage: str = ""
    numbers: list[str] = Field(default_factory=list)
    status: Literal["supported", "mismatch", "no_source", "unchecked"] = "unchecked"
