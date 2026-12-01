---
trigger: always_on
---

# EMS project rules (always apply)

## Sources of truth

- Product: docs/01_PRD.md. Technical design: docs/02_TRD.md. Requirement IDs (AUTH-01, PAY-02, E-14 …) must be referenced in commits and PR text.
- If a request conflicts with the PRD/TRD, STOP and ask. Never silently change business rules.

## Stack (fixed)

React + TypeScript (strict) + Vite + Tailwind + shadcn/ui, TanStack Query/Table, React Hook Form + Zod.
Supabase: Postgres, Auth, private Storage, RPC (schema `api`), Edge Functions (Deno). Deploy: Vercel. Repo: GitHub private.

## Non-negotiables

1. Money is `numeric(14,2)` in the DB and strings/decimal.js in TS. NEVER use JS float arithmetic for money.
2. Business logic for attendance, payroll, advances and payments lives ONLY in Postgres functions (TRD §7–8). The client never recalculates authoritative amounts.
3. Every table: ENABLE + FORCE row level security. No policy = no access. `authenticated` gets NO direct INSERT/UPDATE/DELETE on sensitive tables; writes go through SECURITY DEFINER RPCs with `SET search_path = ''`.
4. Every sensitive action writes an audit event in the same transaction. Audit table is append-only.
5. Never use the service-role key in browser code, never commit secrets, never log PII/tokens.
6. Business dates are `date` / 'YYYY-MM-DD' strings in Asia/Kolkata. Event times are timestamptz (UTC). Do not use JS `Date` for business-date arithmetic.
7. No hard deletes of employees, attendance, advances, payroll or payments. Use status + reversal rows.
8. Optimistic concurrency: mutable rows have `row_version`; RPCs take `expected_version`.
9. Migrations are forward-only, timestamped, one concern per file. Never edit an applied migration.
10. No `dangerouslySetInnerHTML`. No `any` without a justified comment.

## UI rules (PRD §7)

- Light, minimal, professional. Use ONLY tokens from `src/styles/tokens.css`; no hard-coded hex values in components.
- Fonts: Inter (UI, tabular-nums for money) and JetBrains Mono (IDs). INR formatted en-IN: ₹12,34,567.00.
- Status is never colour-only: badge = icon + text + colour. Financial/destructive actions need a confirm dialog showing the amount.
- Keyboard accessible, labelled inputs, visible focus, readable errors. Mobile-first for attendance and dashboard.

## Working style

- Stay inside the phase scope. Make small, reviewable commits.
- Write tests with the code (pgTAP for DB, Vitest for TS, Playwright for flows).
- Before finishing: run typecheck, lint, tests, build; paste results in the walkthrough artifact.
- Ask before adding any dependency not listed in TRD §2.
