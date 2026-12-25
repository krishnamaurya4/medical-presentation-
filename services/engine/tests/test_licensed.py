"""Licensed (API key) and biomarker libraries parse their answers; keys are required and never leak."""
import asyncio

import httpx
import pytest

from engine.libraries import LIBRARIES
from engine.libraries.base import LibraryError
from engine.models import SearchQuery

ISRCTN_XML = """<allTrials xmlns="http://www.67bricks.com/isrctn" totalCount="1"><fullTrial><trial><isrctn>ISRCTN123</isrctn>
<trialDescription><title>Dapagliflozin trial</title><plainEnglishSummary>Background and study aims</plainEnglishSummary></trialDescription>
</trial></fullTrial></allTrials>"""

def handler(req: httpx.Request):
    h, path = req.url.host, req.url.path
    if h == "api.elsevier.com" and "scopus" in path:
        assert req.headers["X-ELS-APIKey"] == "K1"
        return httpx.Response(200, json={"search-results": {"opensearch:totalResults": "1", "entry": [{"dc:title": "SGLT2 in HF", "prism:doi": "10.1/ABC", "dc:creator": "Smith J.", "prism:coverDate": "2021-03-01", "pubmed-id": "99", "citedby-count": "5"}]}})
    if h == "api.elsevier.com" and "sciencedirect" in path:
        return httpx.Response(200, json={"resultsFound": 1, "results": [{"title": "SD paper", "doi": "10.2/x", "sourceTitle": "Lancet", "publicationDate": "2020-01-01", "authors": [{"name": "Lee A"}], "openAccess": True}]})
    if h == "api.springernature.com":
        assert req.url.params["api_key"] == "K1"
        return httpx.Response(200, json={"result": [{"total": "1"}], "records": [{"title": "Springer paper", "doi": "10.3/y", "publicationName": "Diabetologia", "publicationDate": "2019-05-01", "creators": [{"creator": "Patel, R"}], "abstract": "<p>Text</p>", "openaccess": "true"}]})
    if h == "api.clarivate.com":
        return httpx.Response(200, json={"metadata": {"total": 1}, "hits": [{"uid": "WOS:1", "title": "WoS paper", "source": {"sourceTitle": "JACC", "publishYear": 2022}, "identifiers": {"doi": "10.4/z"}, "names": {"authors": [{"wosStandard": "Kim, S"}]}}]})
    if h == "api.core.ac.uk":
        return httpx.Response(200, json={"totalHits": 1, "results": [{"id": 7, "title": "CORE paper", "yearPublished": 2018, "authors": [{"name": "Ng T"}], "abstract": "Open text"}]})
    if h == "api.zotero.org":
        assert path == "/users/123/items"
        return httpx.Response(200, json=[{"key": "AB", "data": {"title": "My saved paper", "DOI": "10.5/q", "date": "2017", "creators": [{"lastName": "Roe", "firstName": "J"}], "itemType": "journalArticle"}}], headers={"Total-Results": "1"})
    if h == "api.platform.opentargets.org":
        return httpx.Response(200, json={"data": {"search": {"total": 1, "hits": [{"id": "ENSG00000140675", "name": "SLC5A2", "entity": "target", "description": "Sodium glucose cotransporter"}]}}})
    if h == "eutils.ncbi.nlm.nih.gov" and "esearch" in path:
        return httpx.Response(200, json={"esearchresult": {"count": "1", "idlist": ["42"]}})
    if h == "eutils.ncbi.nlm.nih.gov" and "esummary" in path:
        return httpx.Response(200, json={"result": {"42": {"title": "NM_000.1(BRCA1):c.1A>G", "genes": [{"symbol": "BRCA1"}], "germline_classification": {"description": "Pathogenic", "trait_set": [{"trait_name": "Breast cancer"}]}}}})
    if h == "www.isrctn.com":
        return httpx.Response(200, text=ISRCTN_XML)
    return httpx.Response(500)


def run(lib, key=""):
    cls = LIBRARIES[lib]
    c = cls(httpx.AsyncClient(transport=httpx.MockTransport(handler)), key=key) if getattr(cls, "needs_key", False) else cls(httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    c.min_interval = 0
    return asyncio.run(c.search(SearchQuery(library=lib, query="dapagliflozin heart failure", max_results=10, date_from="2015")))


@pytest.mark.parametrize("lib,key", [("scopus", "K1"), ("sciencedirect", "K1"), ("springer", "K1"), ("wos", "K1"), ("core", "K1"), ("zotero", "123:K1"),
                                     ("opentargets", ""), ("clinvar", ""), ("isrctn", "")])
def test_parse(lib, key):
    res = run(lib, key)
    assert res.records and res.records[0].title, lib
    if lib == "scopus":
        assert res.records[0].doi == "10.1/abc" and res.records[0].pmid == "99"
    if lib == "clinvar":
        assert "Pathogenic" in res.records[0].abstract
    if lib == "isrctn":
        assert res.records[0].source_id == "ISRCTN123"


@pytest.mark.parametrize("lib", ["scopus", "springer", "wos", "core", "zotero"])
def test_key_required(lib):
    with pytest.raises(LibraryError):
        run(lib, "")
