# Setup

## 1. Supabase
1. Create a project. Copy the project URL and the publishable key (Settings > API keys). The web app needs no
   service-role key.
2. Run the five files in `supabase/migrations` in date order: with the CLI (`supabase link`, then `supabase db push`),
   or by pasting each one into the SQL editor, oldest first.
3. Create storage buckets: `brand`, `templates`, `uploads`, `exports` (all private).
4. Turn on email sign-in, and later single sign-on for enterprise customers.

## 2. Engine
Deploy `services/engine` as a container (Render, Railway, Fly.io, Google Cloud Run or AWS). Set:
`LM_OPENROUTER_API_KEY`, `LM_SERVICE_TOKEN` (a long random string), `LM_APP_URL`, and optionally
`LM_NCBI_API_KEY` (free from NCBI, raises PubMed's rate limit) and `LM_CONTACT_EMAIL`.

## 3. Web app on Vercel
Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ENGINE_URL` and `ENGINE_TOKEN` (same value as `LM_SERVICE_TOKEN`). The browser never talks to the engine
directly; Next.js server routes do, after checking the user's permission.

## Keys
OpenRouter and library licence keys live in environment variables or Supabase Vault. They are never stored in
tables, sent to the browser or written to logs.
