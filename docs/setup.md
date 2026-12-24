# Setup

## 1. Supabase
1. Create a project. Copy the project URL and the publishable key (Settings > API keys). The web app needs no
   service-role key.
2. Run the seven files in `supabase/migrations` in date order: with the CLI (`supabase link`, then `supabase db push`),
   or by pasting each one into the SQL editor, oldest first.
3. Create storage buckets: `brand`, `templates`, `uploads`, `exports` (all private).
4. Turn on email sign-in, and later single sign-on for enterprise customers.

## 2. Vercel: two projects from this one repository
Both deploy automatically on every push to GitHub.

**Engine project** (Python, FastAPI)
- Import the repository in Vercel, set Root Directory to `services/engine`. Vercel finds the app through
  `pyproject.toml` (`engine.main:app`) and `vercel.json` gives it up to 300 seconds a request.
- Environment variables: `LM_SERVICE_TOKEN` (a long random string), `LM_OPENROUTER_API_KEY`, `LM_APP_URL` (the web
  app's address), and optionally `LM_NCBI_API_KEY` and `LM_CONTACT_EMAIL`. Without `LM_SERVICE_TOKEN` the engine
  refuses every call.
- Check `https://<engine address>/health`.

**Web project** (Next.js)
- Import the same repository again, Root Directory `apps/web`.
- Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ENGINE_URL` (the
  engine project's address) and `ENGINE_TOKEN` (the same value as `LM_SERVICE_TOKEN`).
- The browser never talks to the engine directly; Next.js server code does, after checking the user's permission.

**Supabase sign-in**: in Authentication > URL Configuration, set Site URL to the web address and add
`https://<web address>/auth/callback` to the redirect URLs.

**On Vercel** there is no LibreOffice, so "Export PDF" opens a print view and the browser saves it as a vector PDF.
SVG diagrams are copied to PNG in the browser when they're added, so PowerPoint export includes them. The Docker
image in `services/engine` has LibreOffice and Cairo if you later move the engine to your own server.

## Keys
OpenRouter and library licence keys live in environment variables or Supabase Vault. They are never stored in
tables, sent to the browser or written to logs.
