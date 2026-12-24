"""The new libraries parse their APIs' answers into Records (answers recorded from the public docs' shapes)."""
import asyncio

import httpx
import pytest

from engine.libraries import LABELS, LIBRARIES
from engine.libraries.more import _first_terms, _openalex_abstract, _plain
from engine.models import SearchQuery

ANS = {
    "api.openalex.org": {"meta": {"count": 2}, "results": [{"id": "https://openalex.org/W1", "doi": "https://doi.org/10.1056/NEJMoa1911303",
        "title": "Dapagliflozin in Patients with Heart Failure", "publication_year": 2019, "authorships": [{"author": {"display_name": "John J V McMurray"}}],
        "primary_location": {"source": {"display_name": "New England Journal of Medicine"}}, "biblio": {"volume": "381", "issue": "21", "first_page": "1995", "last_page": "2008"},
        "ids": {"pmid": "https://pubmed.ncbi.nlm.nih.gov/31535829"}, "abstract_inverted_index": {"Heart": [0], "failure": [1], "outcomes": [2]},
        "open_access": {"is_oa": True}, "type": "article", "is_retracted": False, "cited_by_count": 4000}]},
    "api.semanticscholar.org": {"total": 1, "data": [{"paperId": "abc", "title": "SGLT2 trial", "year": 2020, "venue": "Lancet", "authors": [{"name": "A Smith"}],
        "externalIds": {"DOI": "10.1/X", "PubMed": "123"}, "abstract": "An abstract", "publicationTypes": ["JournalArticle"], "isOpenAccess": False, "url": "https://s2/abc"}]},
    "www.ebi.ac.uk/europepmc": {"hitCount": 1, "resultList": {"result": [{"id": "PPR1", "source": "PPR", "title": "A preprint", "pubYear": "2024", "doi": "10.1101/x"}]}},
    "api.fda.gov/drug/label": {"meta": {"results": {"total": 1}}, "results": [{"set_id": "s1", "effective_time": "20240105",
        "openfda": {"brand_name": ["Farxiga"], "generic_name": ["DAPAGLIFLOZIN"], "manufacturer_name": ["AstraZeneca"]},
        "indications_and_usage": ["To reduce the risk of ..."], "adverse_reactions": ["Genital mycotic infections"]}]},
    "api.fda.gov/drug/event": {"results": [{"term": "KETOACIDOSIS", "count": 900}, {"term": "NAUSEA", "count": 300}]},
    "dailymed.nlm.nih.gov": {"metadata": {"total_elements": 1}, "data": [{"setid": "d1", "title": "FARXIGA (dapagliflozin) tablet", "published_date": "Jan 05, 2024"}]},
    "www.ebi.ac.uk/chembl": {"page_meta": {"total_count": 1}, "molecules": [{"molecule_chembl_id": "CHEMBL429910", "pref_name": "DAPAGLIFLOZIN", "max_phase": "4",
        "molecule_type": "Small molecule", "first_approval": 2012, "molecule_properties": {"full_mwt": "408.88"}}]},
    "rest.uniprot.org": {"results": [{"primaryAccession": "P31639", "proteinDescription": {"recommendedName": {"fullName": {"value": "Sodium/glucose cotransporter 2"}}},
        "genes": [{"geneName": {"value": "SLC5A2"}}], "organism": {"scientificName": "Homo sapiens"},
        "comments": [{"commentType": "FUNCTION", "texts": [{"value": "Sodium-dependent glucose transporter."}]}]}]},
}


def transport(empty_fda=False):
    def h(req: httpx.Request):
        u = str(req.url)
        if empty_fda and "api.fda.gov" in u:
            return httpx.Response(404, json={"error": {"code": "NOT_FOUND"}})
        for k, v in ANS.items():
            host, _, path = k.partition("/")
            if req.url.host == host and (not path or req.url.path.startswith("/" + path)):
                return httpx.Response(200, json=v, headers={"x-total-results": "1"})
        return httpx.Response(500)
    return httpx.MockTransport(h)


NEW = ["openalex", "semanticscholar", "preprints", "openfda_labels", "openfda_events", "dailymed", "chembl", "uniprot"]


@pytest.mark.parametrize("lib", NEW)
def test_parses(lib):
    asyncio.run(_parses(lib))


async def _parses(lib):
    c = LIBRARIES[lib](httpx.AsyncClient(transport=transport()))
    c.min_interval = 0
    res = await c.search(SearchQuery(library=lib, query='"dapagliflozin" AND heart failure[tiab]', max_results=20, date_from="2015", date_to="2024"))
    assert res.records and res.records[0].title and res.library == lib and lib in LABELS
    r = res.records[0]
    if lib == "openalex":
        assert r.doi == "10.1056/nejmoa1911303" and r.pmid == "31535829" and r.abstract == "Heart failure outcomes" and r.pages == "1995-2008"
    if lib == "preprints":
        assert "SRC:PPR" in res.query and "Preprint" in r.publication_types
    if lib == "openfda_events":
        assert "Ketoacidosis 900" in r.abstract and "can't show" in r.abstract
    if lib == "openfda_labels":
        assert r.year == 2024 and "Adverse reactions" in r.abstract


def test_fda_nothing_found_is_empty():
    asyncio.run(_fda_empty())


async def _fda_empty():
    c = LIBRARIES["openfda_labels"](httpx.AsyncClient(transport=transport(empty_fda=True)))
    c.min_interval = 0
    res = await c.search(SearchQuery(library="openfda_labels", query="notadrug"))
    assert res.total == 0 and res.records == []


def test_helpers():
    assert _plain('("heart failure"[Mesh] OR HF[tiab]) AND dapagliflozin') == "heart failure HF dapagliflozin"
    assert _first_terms('"empagliflozin" OR dapagliflozin AND trial')[:2] == ["empagliflozin", "dapagliflozin"]
    assert _openalex_abstract({"b": [1], "a": [0]}) == "a b"
