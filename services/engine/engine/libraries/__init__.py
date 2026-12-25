from .base import LibraryClient, LibraryError
from .pubmed import PubMed
from .europepmc import EuropePMC
from .ctgov import ClinicalTrialsGov
from .crossref import Crossref
from .licensed import ClinVar, Cochrane, Core, Isrctn, OpenTargets, Scopus, ScienceDirect, SpringerNature, WebOfScience, Zotero
from .more import ChEMBL, DailyMed, OpenAlex, OpenFdaEvents, OpenFdaLabels, Preprints, SemanticScholar, UniProt

LIBRARIES = {c.name: c for c in (PubMed, EuropePMC, ClinicalTrialsGov, Crossref, OpenAlex, SemanticScholar, Preprints,
                                  OpenFdaLabels, OpenFdaEvents, DailyMed, ChEMBL, UniProt,
                                  Cochrane, Isrctn, OpenTargets, ClinVar, Scopus, ScienceDirect, SpringerNature, WebOfScience, Core, Zotero)}
# What each library is for, shown in the app
LABELS = {"pubmed": "PubMed", "europepmc": "Europe PMC", "ctgov": "ClinicalTrials.gov", "crossref": "Crossref", "openalex": "OpenAlex",
          "semanticscholar": "Semantic Scholar", "preprints": "Preprints (medRxiv, bioRxiv)", "openfda_labels": "FDA drug labels",
          "openfda_events": "FDA adverse event reports", "dailymed": "DailyMed labels", "chembl": "ChEMBL (drugs and targets)", "uniprot": "UniProt (proteins)",
          "cochrane": "Cochrane reviews", "isrctn": "ISRCTN registry", "opentargets": "Open Targets", "clinvar": "ClinVar", "scopus": "Scopus (Elsevier)",
          "sciencedirect": "ScienceDirect (Elsevier)", "springer": "Springer Nature", "wos": "Web of Science", "core": "CORE", "zotero": "Zotero"}
__all__ = ["LibraryClient", "LibraryError", "PubMed", "EuropePMC", "ClinicalTrialsGov", "Crossref", "LIBRARIES", "LABELS"]
