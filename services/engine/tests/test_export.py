import io

from pptx import Presentation

from engine.export import Deck, build_pptx
from engine.export.spec import Block, Element, Series, Slide

DECK = Deck(title="T2D cardio-renal MSL deck", client="Sample Pharma", slides=[
    Slide(layout="cover", kicker="MSL scientific exchange", title="Cardio-renal protection in type 2 diabetes", subtitle="Four outcome trials"),
    Slide(kicker="The question", title="Two drug classes reduced major cardiovascular events", blocks=[
        Block(type="stat", value="0.86", label="SGLT2 inhibitor: HR for MACE [[e1]]", detail="Empagliflozin vs placebo"),
        Block(type="stat", value="0.74", label="GLP-1 RA: HR for MACE [[e3]]", detail="Semaglutide vs placebo")], notes="Populations differ."),
    Slide(kicker="Hazard ratio, 95% CI", title="Three of four trials showed fewer events", blocks=[
        Block(type="forest", rows=[["EMPA-REG", .86, .74, .99], ["LEADER", .87, .78, .97], ["SUSTAIN-6", .74, .58, .95], ["DECLARE", .93, .84, 1.03]])]),
    Slide(title="Comparison", blocks=[Block(type="table", rows=[["", "SGLT2i", "GLP-1 RA"], ["MACE", "Lower [[e1]]", "Lower [[e2]][[e3]]"]], highlight=1)]),
    Slide(title="Events by trial", blocks=[Block(type="chart", kind="column", labels=["A", "B"], series=[Series(name="HR", values=[.86, .74])], title="HR")],
          elements=[Element(type="text", text="Free text box", x=60, y=80, w=30, h=8)], background="tint"),
    Slide(title="Steps", blocks=[Block(type="steps", items=[{"title": "Screen", "detail": "d"}, {"title": "Randomise"}, {"title": "Follow up"}])], background="grad"),
    Slide(title="Safety", layout="two_column", blocks=[Block(type="bullets", items=["Genital infections", "Volume depletion"]), Block(type="bullets", items=["Nausea"])]),
    Slide(layout="references", title="References"),
], references={"e1": [("Zinman B, et al. ", False), ("N Engl J Med", True), (". 2015.", False)], "e2": [("Marso SP, et al.", False)],
               "e3": [("Marso SP, et al. SUSTAIN-6.", False)]})


def test_build_pptx():
    data = build_pptx(DECK)
    prs = Presentation(io.BytesIO(data))
    assert len(prs.slides) == 8 and round(prs.slide_width / 914400, 2) == 13.33
    texts = ["\n".join(sh.text_frame.text for sh in s.shapes if sh.has_text_frame) for s in prs.slides]
    assert "DRAFT" in texts[0] and "Cardio-renal" in texts[0]
    s2 = prs.slides[1]
    sup = [r for sh in s2.shapes if sh.has_text_frame for p in sh.text_frame.paragraphs for r in p.runs
           if r.font._element.get("baseline") == "30000"]
    assert [r.text for r in sup] == ["1", "2"]  # e1 then e3, numbered by first use
    assert s2.notes_slide.notes_text_frame.text == "Populations differ."
    assert any(sh.has_chart for sh in prs.slides[4].shapes) and any(sh.has_table for sh in prs.slides[3].shapes)
    tbl = next(sh for sh in prs.slides[3].shapes if sh.has_table).table
    assert tbl.cell(1, 2).text == "Lower 3,2" or tbl.cell(1, 2).text == "Lower 2,3"
    assert "1. Zinman B, et al. N Engl J Med. 2015." in texts[7] and "2. Marso SP, et al. SUSTAIN-6." in texts[7] and "3. Marso SP, et al." in texts[7]
    assert "Free text box" in texts[4]


def test_no_draft_mark_after_approval():
    d = DECK.model_copy(update={"draft": False})
    prs = Presentation(io.BytesIO(build_pptx(d)))
    assert not any("DRAFT" in sh.text_frame.text for s in prs.slides for sh in s.shapes if sh.has_text_frame)


def test_template():
    base = Presentation(io.BytesIO(build_pptx(DECK)))
    buf = io.BytesIO(); base.save(buf)
    prs = Presentation(io.BytesIO(build_pptx(DECK, template=buf.getvalue())))
    assert len(prs.slides) == 8
