# Environments & Secrets Runbook

## 1. Environments

| Environment    | Purpose                                            | Database / Auth                                                         | Hosting                            |
| :------------- | :------------------------------------------------- | :---------------------------------------------------------------------- | :--------------------------------- |
| **local**      | Developer machine & CI                             | Local Supabase stack (`supabase start`, Docker)                         | Vite dev server (`127.0.0.1:5173`) |
| **staging**    | Pre-release QA & UAT with synthetic/sanitized data | Dedicated staging Supabase project                                      | Vercel preview / staging branch    |
| **production** | Live business operations                           | Dedicated production Supabase project (`ap-south-1` / `ap-southeast-1`) | Vercel production                  |

## 2. Key & Secret Boundaries

- **Browser (`VITE_*`):** Only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (or publishable key), and optional `VITE_SENTRY_DSN` may be present in `.env.local` or Vercel frontend environment variables.
- **Never in browser / repo:** `SUPABASE_SERVICE_ROLE_KEY`, database passwords, signing secrets, and Sentry auth tokens must **never** appear in `src/`, `.env.example`, or Git commits.
- **Server-only (Edge Functions & CI):** `SUPABASE_SERVICE_ROLE_KEY` lives strictly in Supabase Edge Function secrets and GitHub Actions encrypted secrets.

## 3. Data Isolation Rules (NFR-07)

- Never restore or copy production data into `local` or `staging`.
- Staging and local databases are populated exclusively with synthetic/sanitized seed scripts (`supabase/seed/`).
- Every migration in `supabase/migrations/` is forward-only and reviewed before promotion from `staging` to `production`.
