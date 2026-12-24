from .base import LibraryClient, LibraryError
from .pubmed import PubMed
from .europepmc import EuropePMC
from .ctgov import ClinicalTrialsGov
from .crossref import Crossref
from .more import ChEMBL, DailyMed, OpenAlex, OpenFdaEvents, OpenFdaLabels, Preprints, SemanticScholar, UniProt

LIBRARIES = {c.name: c for c in (PubMed, EuropePMC, ClinicalTrialsGov, Crossref, OpenAlex, SemanticScholar, Preprints,
                                  OpenFdaLabels, OpenFdaEvents, DailyMed, ChEMBL, UniProt)}
# What each library is for, shown in the app
LABELS = {"pubmed": "PubMed", "europepmc": "Europe PMC", "ctgov": "ClinicalTrials.gov", "crossref": "Crossref", "openalex": "OpenAlex",
          "semanticscholar": "Semantic Scholar", "preprints": "Preprints (medRxiv, bioRxiv)", "openfda_labels": "FDA drug labels",
          "openfda_events": "FDA adverse event reports", "dailymed": "DailyMed labels", "chembl": "ChEMBL (drugs and targets)", "uniprot": "UniProt (proteins)"}
__all__ = ["LibraryClient", "LibraryError", "PubMed", "EuropePMC", "ClinicalTrialsGov", "Crossref", "LIBRARIES", "LABELS"]
