import json

from conftest import FIX
from engine.evidence import apply_filters, dedupe, rule_screen
from engine.evidence.pipeline import check_extraction
from engine.libraries.europepmc import parse_epmc
from engine.libraries.pubmed import parse_pubmed_xml


def recs():
    pm = parse_pubmed_xml((FIX / "pubmed_efetch.xml").read_text())
    ep = [parse_epmc(x) for x in json.loads((FIX / "epmc.json").read_text())["resultList"]["result"]]
    return pm + ep


def test_dedupe_merges_by_doi_and_keeps_best_fields():
    out, removed = dedupe(recs())
    assert removed == 1 and len(out) == 3
    m = next(r for r in out if r.pmid == "26378978")
    assert m.extra["found_in"] == ["europepmc", "pubmed"]
    assert "RESULTS" in m.abstract and len(m.authors) == 8 and m.pages == "2117-28"


def test_dedupe_by_title_when_no_ids():
    a, b = recs()[0].model_copy(), recs()[0].model_copy()
    b.doi = b.pmid = ""
    b.title = "Empagliflozin, cardiovascular outcomes and mortality in type 2 diabetes"
    out, removed = dedupe([a, b])
    assert removed == 1


def test_filters_and_screen():
    out, _ = dedupe(recs())
    kept, why = apply_filters(out, year_from=2010, include_types=["randomized controlled trial", "research-article"], drop_preprints=True)
    assert why.get("retracted") == 1 and len(kept) == 1
    inc, border, exc = rule_screen(kept, [["empagliflozin", "sglt2"], ["cardiovascular", "mace"]])
    assert len(inc) == 1


def test_extraction_check_rejects_invented_passage_and_numbers():
    text = "The primary outcome occurred in 10.5% and 12.1% (hazard ratio, 0.86; 95% CI, 0.74 to 0.99)."
    good = {"findings": [{"claim": "MACE was 14% lower (HR 0.86)", "passage": "hazard ratio, 0.86; 95% CI, 0.74 to 0.99"}]}
    assert check_extraction(good, text) == []
    bad = {"findings": [{"claim": "MACE was 20% lower", "passage": "hazard ratio, 0.86; 95% CI, 0.74 to 0.99"},
                        {"claim": "x", "passage": "a sentence that is not in the paper at all"}]}
    probs = check_extraction(bad, text)
    assert any("20%" in p for p in probs) and any("not found" in p for p in probs)
