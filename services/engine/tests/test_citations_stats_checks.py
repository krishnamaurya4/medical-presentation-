from conftest import FIX
from engine import checks, citations, stats
from engine.libraries.pubmed import parse_pubmed_xml

R = parse_pubmed_xml((FIX / "pubmed_efetch.xml").read_text())[0]


def test_styles():
    ama = citations.plain(citations.format_ref(R, "AMA"))
    assert ama == ("Zinman B, Wanner C, Lachin JM, et al. Empagliflozin, Cardiovascular Outcomes, and Mortality in Type 2 Diabetes. "
                   "N Engl J Med. 2015;373(22):2117-2128. doi:10.1056/nejmoa1504720")
    van = citations.plain(citations.format_ref(R, "Vancouver"))
    assert van.startswith("Zinman B, Wanner C, Lachin JM, Fitchett D, Bluhmki E, Hantel S, et al.") and van.endswith("2015;373(22):2117-28.")
    apa = citations.format_ref(R, "APA")
    assert ("N Engl J Med", True) in apa and citations.plain(apa).startswith("Zinman, B., Wanner, C., Lachin, J. M.,")
    mla = citations.plain(citations.format_ref(R, "MLA"))
    assert mla.startswith("Zinman, B, et al. \u201cEmpagliflozin") and "vol. 373, no. 22, 2015, pp. 2117-2128." in mla


def test_numbering():
    assert citations.number_by_first_use([["e3"], ["e1", "e3"], ["e2"]]) == {"e3": 1, "e1": 2, "e2": 3}


def test_stats():
    assert stats.relative_reduction(0.62) == 38.0
    assert stats.arr_nnt(0.121, 0.105) == (1.6, 62.5)
    eff = [stats.Effect("EMPA-REG", .86, .74, .99), stats.Effect("LEADER", .87, .78, .97),
           stats.Effect("SUSTAIN-6", .74, .58, .95), stats.Effect("DECLARE", .93, .84, 1.03)]
    p = stats.pool_fixed(eff)
    assert 0.85 < p["estimate"] < 0.9 and p["upper"] < 1 and abs(sum(p["weights"]) - 100) < 0.5
    assert not eff[3].significant and eff[0].significant
    assert stats.forest_rows(eff)["axis"][1] == 1.0


def test_checks():
    f = checks.wording("Empagliflozin is the best drug for all patients and is proven to work.")
    q = {x.quote.lower() for x in f}
    assert {"the best", "all patients", "proven to"} <= q and "best" not in q
    src = "hazard ratio, 0.62; 95% CI, 0.49 to 0.77; n = 7,020"
    assert checks.check_claim("Cardiovascular death was 38% lower (HR 0.62) in 7,020 people", src) == []
    assert checks.check_claim("Cardiovascular death was 45% lower", src)[0].quote == "45%"
    ab = checks.abbreviations("Major adverse cardiovascular events (MACE) fell. MACE again. HFrEF was not defined.")
    assert [a.quote for a in ab] == ["HFrEF"]
    assert checks.fits("x" * 100, 4, 1, 16)[0] and not checks.fits("x" * 2000, 4, 1, 16)[0]
    ol = checks.off_label("Empagliflozin reduced liver fat in NASH.", ["empagliflozin"], ["type 2 diabetes", "heart failure"], ["NASH"])
    assert ol and ol[0].kind == "offlabel"
    assert checks.fair_balance([{"kind": "evidence", "title": "x"}])[0].kind == "balance"
