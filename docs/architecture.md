# Architecture

```
Browser (Next.js app on Vercel)
  ├─ Supabase: auth, Postgres with row-level security, storage for templates, uploads and exports
  └─ Engine (FastAPI, Python, Docker) ── OpenRouter ── Claude, free models, image models
                                     └─ PubMed, Europe PMC, ClinicalTrials.gov, Crossref (public APIs)
```

## A deck, step by step

1. **Brief**: the user fills in objective, audience, country, evidence cut-off and approved indications.
2. **Search plan** (Claude Sonnet): concepts, MeSH terms and one query per library. The plan is shown and editable.
3. **Searches** (Python): each library through its own API. Every query is saved in `searches` so a reviewer can rerun it.
4. **De-duplication and filters** (Python): DOI, PMID, NCT id, then fuzzy title match; dates, study design,
   language, retractions and preprints. The search log records how many were dropped and why.
5. **Screening**: Python keeps records that match every concept, drops those that match none, and sends the
   borderline ones to Claude Haiku in batches with a reason for each decision.
6. **Full text** (Python): open-access full text from Europe PMC and PMC; uploaded PDFs through PyMuPDF and
   pdfplumber. Paid articles are flagged, never fetched around a paywall.
7. **Evidence extraction** (Claude Sonnet): findings with the exact passage. Python rejects any finding whose
   passage is not in the source or whose numbers are not in the passage, and the router retries on a stronger model.
8. **Outline**: one card per slide, edited by the user before anything is written.
9. **Writing** (Claude Sonnet): the deck spec, with `[[evidence key]]` markers on every claim.
10. **Checks** (Python): wording, numbers against passages, abbreviations, fair balance, off-label terms, text fit.
11. **Review** (Claude Opus, then people): a model review first, then the medical reviewer and the MLR reviewer,
    each recorded in `approvals`.
12. **Export** (Python): the deck spec becomes an editable PowerPoint with native charts and tables, references
    numbered by first use, speaker notes and a draft mark until MLR approval; PDF through LibreOffice.

## The deck spec

`engine/export/spec.py` defines the one format the editor saves (`decks.spec`) and the exporter reads. Text holds
citation markers like `[[e1]]`; numbers are assigned at export by first use, so moving slides keeps the
references right.

## Permissions

Each organisation has renamable roles with permission flags (`roles.permissions`). Policies in the migration use
`has_perm(org, flag)` and `can_see_project(project)`: people with `viewAll` see every project, others see their own
and their team's. Approvals check the approver's permission in the database, and an external share link can only be
made after an MLR approval exists for the deck.
