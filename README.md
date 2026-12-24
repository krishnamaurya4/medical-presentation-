# LuminaMed AI

Research-to-presentation platform for pharma medical affairs, CROs, CME and hospitals. Agents search the medical
libraries, extract evidence with exact source passages, and build editable, citation-linked slide decks that go
through medical and MLR review before export.

- Clickable prototype: https://claude.ai/artifact/Mexsr5BLGzxhgAeJC5AATi
- Build plan: https://claude.ai/artifact/Ac1bqscWwciGT7QQh4JFK5

## What is in this repository

| Part | Folder | State |
|---|---|---|
| Engine (Python service): library search, de-duplication, screening, evidence checks, statistics, citations, model routing, PowerPoint and PDF export | `services/engine` | First version, 27 tests passing |
| Database schema with row-level security for organisations, renamable roles, projects, evidence, decks, versions, approvals and share links | `supabase/migrations` | First version, tested on Postgres 16 |
| Web app (Next.js 16 on Vercel): sign-in, organisation setup, projects with folders and filters, brief, research plan and searches, search log, evidence screen, full slide editor (text in place with linked citations, themes and fonts, tables, native charts, infographics, steps, evidence cards, forest plots, images, AI slide changes, text to infographic, AI diagrams, comments, versions, medical and MLR approval, deck checks, present mode), PowerPoint/PDF export with formatted references, model settings | `apps/web` | Builds; editor tested in a simulated browser |

## Libraries and the explore agent

The main search calls each library's own API from Python: exact, logged and repeatable. Admins can also connect
other libraries that offer an MCP server (Settings > Libraries); keys go to Supabase Vault. On the Research tab an
optional explore agent (Claude, through OpenRouter tool calling) searches the built-in and connected libraries,
follows leads, and proposes sources. The engine keeps only sources it can find in PubMed, Crossref or
ClinicalTrials.gov, and every tool call goes into the search log.

## Chat deck builder

The Chat tab beside the slides lets a person build and edit a deck by talking to Claude. It can save the brief, make the
search plan, search the libraries, screen sources, extract findings with exact passages, write the deck and edit any slide.
Each browser call is one short step (`/agent/step` on the engine), so nothing times out and every step shows as it happens.
Slide changes are checked in Python: numbers must come from the cited sources, citations must be project sources, no
promotional wording. Changes go through the editor, so Undo and autosave work, and the deck stays a draft until MLR approval.

## Libraries

Built in and free: PubMed, Europe PMC, OpenAlex, Semantic Scholar, preprints (medRxiv, bioRxiv via Europe PMC),
ClinicalTrials.gov, FDA drug labels and adverse event reports (openFDA), DailyMed, ChEMBL and UniProt. Labels and database
records are reference data, so screening sends them to a person instead of excluding them. Licensed libraries (Embase,
Scopus, Web of Science, Cortellis and others) connect on the Libraries page through MCP with the customer's own key.

## LuminaMed as an MCP server

Settings > Connect to Claude lets each person make a key. Claude (Claude Code, or a custom connector on the web or
desktop) can then read that person's projects through `/api/mcp`: list projects, briefs, evidence with passages,
decks and search logs. It is read-only, and the database answers only from rows the key's owner can see. Keys are
stored as SHA-256 hashes and expire after 180 days.

## How models are used

Python does every step that code can do exactly: library searches through their own APIs, de-duplication and
filters, PDF text and tables, statistics, charts, citations, number checks and file export. Models are called only
through `engine/llm/router.py`, which picks one per task through OpenRouter:

- **Claude** for research planning, abstract screening, evidence extraction, medical writing and the medical and
  regulatory review. These tasks never run on free models, whatever the settings say.
- **Free models** only for low-risk work: titles, summaries, alt text, simple chat and reading figures in published
  papers. A free model's answer that fails its check is retried on Claude.
- **Confidential data never goes to free models**, and confidential calls ask OpenRouter for providers that do not
  store or train on prompts.
- Every answer passes a Python check before it is used. Extracted evidence is rejected unless its passage is in the
  source text and every number in the claim is in that passage.
- A spend limit per run stops paid calls when it is reached.

## Run the engine locally

```bash
cd services/engine
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # add your OpenRouter key
pytest -q
uvicorn engine.main:app --reload
```

Open http://localhost:8000/docs for the API. PDF export needs LibreOffice; the Docker image includes it:

```bash
docker build -t luminamed-engine services/engine
docker run -p 8000:8000 --env-file services/engine/.env luminamed-engine
```

## Database

Apply the eight files in `supabase/migrations` with the Supabase CLI (`supabase db push`), or paste each into the SQL
editor of a new project, oldest first. New organisations get their six default roles with `select seed_roles('<org id>')`; role names can be
changed afterwards. Keep API keys in Supabase Vault, never in tables.

## Run the web app locally

```bash
cd apps/web
npm install
cp .env.example .env.local   # Supabase URL and key, engine URL and token
npm run dev
```

See `docs/architecture.md` for how the parts fit together and `docs/setup.md` for deployment.
