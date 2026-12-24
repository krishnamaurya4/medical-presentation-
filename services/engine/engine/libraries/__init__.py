from .base import LibraryClient, LibraryError
from .pubmed import PubMed
from .europepmc import EuropePMC
from .ctgov import ClinicalTrialsGov
from .crossref import Crossref

LIBRARIES = {c.name: c for c in (PubMed, EuropePMC, ClinicalTrialsGov, Crossref)}
__all__ = ["LibraryClient", "LibraryError", "PubMed", "EuropePMC", "ClinicalTrialsGov", "Crossref", "LIBRARIES"]
