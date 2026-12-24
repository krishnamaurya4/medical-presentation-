import asyncio
import json

import httpx
import respx

from conftest import FIX
from engine.libraries import ClinicalTrialsGov, EuropePMC, PubMed
from engine.libraries.pubmed import parse_pubmed_xml
from engine.models import SearchQuery


def test_parse_pubmed():
    recs = parse_pubmed_xml((FIX / "pubmed_efetch.xml").read_text())
    r = recs[0]
    assert r.pmid == "26378978" and r.doi == "10.1056/nejmoa1504720" and r.year == 2015
    assert r.journal == "N Engl J Med" and r.pages == "2117-28" and len(r.authors) == 8
    assert "RESULTS: The primary outcome" in r.abstract
    assert recs[1].retracted and recs[1].year == 2019 and recs[1].access.value == "free_full_text"


@respx.mock
def test_pubmed_search():
    respx.get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi").mock(
        return_value=httpx.Response(200, json={"esearchresult": {"count": "2", "idlist": ["26378978", "99999999"]}}))
    respx.get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi").mock(
        return_value=httpx.Response(200, text=(FIX / "pubmed_efetch.xml").read_text()))

    async def go():
        c = PubMed()
        try:
            return await c.search(SearchQuery(library="pubmed", query="empagliflozin[tiab]", date_from="2008", date_to="2026"))
        finally:
            await c.close()
    res = asyncio.run(go())
    assert res.total == 2 and len(res.records) == 2 and "mindate=2008" in res.url and "api_key" not in res.url


@respx.mock
def test_epmc_and_ctgov():
    respx.get("https://www.ebi.ac.uk/europepmc/webservices/rest/search").mock(return_value=httpx.Response(200, json=json.loads((FIX / "epmc.json").read_text())))
    respx.get("https://clinicaltrials.gov/api/v2/studies").mock(return_value=httpx.Response(200, json=json.loads((FIX / "ctgov.json").read_text())))

    async def go():
        e, c = EuropePMC(), ClinicalTrialsGov()
        try:
            return (await e.search(SearchQuery(library="europepmc", query="SGLT2", max_results=2)),
                    await c.search(SearchQuery(library="ctgov", query="empagliflozin")))
        finally:
            await e.close(); await c.close()
    ep, ct = asyncio.run(go())
    assert ep.total == 2 and ep.records[1].extra["preprint"] is True
    assert ct.records[0].nct_id == "NCT01131676" and ct.records[0].extra["enrollment"] == 7064 and ct.records[0].extra["has_results"]
