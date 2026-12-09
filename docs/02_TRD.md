# EMS — Technical Requirements Document (TRD)

**Companion to:** `01_PRD.md` · **Prompts:** `03_MICROPHASES.md`
**Stack (from SRS §7):** GitHub (private) · Vercel · Supabase (PostgreSQL, Auth, private Storage, RPC, Edge Functions) · React + TypeScript + Vite + Tailwind CSS

> **Architectural stance.** The database is the authority. All money-affecting logic (attendance validation, payroll calculation, finalization, advance recovery, payments) lives in PostgreSQL functions executed in transactions. The browser is a thin, permission-aware client that can never write sensitive tables directly. This is what makes the calculations identical across dashboard, draft preview, finalization and reports (DATA-01).

---

## 1. Architecture

```
Browser (React SPA, Vercel CDN, HTTPS)
   │  supabase-js (anon key + user JWT)            │  signed URLs
   ▼                                                ▼
Supabase API gateway ──► PostgREST (reads via RLS views) ──► PostgreSQL
   │                     RPC (security definer functions) ──►   • schema `app` (tables)
   │                                                            • schema `api` (RPC + views exposed)
   ├─► Supabase Auth (email+password, TOTP MFA)                 • schema `private` (helpers)
   ├─► Edge Functions (Deno): admin-user-ops, export-report, generate-payslip
   └─► Storage (private buckets: employee-photos, employee-documents, exports)
CI/CD: GitHub Actions → Supabase migrations (staging → prod) · Vercel (preview → prod)
Off-host backup: GitHub Actions nightly pg_dump → encrypted object storage
```

**Environments:** `local` (Supabase CLI + Docker) · `staging` (own Supabase project, sanitized data) · `production` (own project, restricted access). Separate keys, URLs and secrets per environment. Only the **anon key** is ever shipped to the browser; the **service-role key** exists only in Edge Function secrets and CI.

## 2. Technology choices

| Concern | Choice | Reason |
|---------|--------|--------|
| Language | TypeScript (`strict`, `noUncheckedIndexedAccess`) | Type safety on money/date code |
| Build | Vite | SRS proposal; fast |
| UI | React 18+, React Router, Tailwind CSS, shadcn/ui (Radix primitives) | Accessible, themeable, minimal |
| Data fetching | TanStack Query | Cache, retries, invalidation after RPC |
| Tables | TanStack Table (server-side pagination/sort/filter) | Large filtered datasets |
| Forms | React Hook Form + Zod | Shared validation schemas |
| Dates | `date-fns` + `date-fns-tz` (business date as `YYYY-MM-DD` string, never JS `Date` for business dates) | Avoid timezone bugs |
| Charts | Recharts (minimal styling) | Sparklines/trends |
| Icons | lucide-react | Consistent |
| Money (client) | Display only via `Intl.NumberFormat('en-IN')`; arithmetic via `decimal.js` only for previews. **Authoritative numbers come from the database.** | No float money |
| PDF | `pdf-lib` + `@pdf-lib/fontkit` in Edge Function, Inter font embedded (₹ glyph) | Server-generated, permission-checked |
| XLSX | `exceljs` (Edge Function) | Styled workbook |
| Tests | Vitest + Testing Library; pgTAP (`supabase test db`); Playwright (E2E) | Unit/DB/E2E |
| Quality | ESLint, Prettier, `tsc --noEmit`, Husky + lint-staged | Gate commits |
| Monitoring | Sentry (browser), Supabase logs, external uptime monitor | NFR-04 |
| Fonts | Inter + JetBrains Mono, self-hosted via `@fontsource-variable/*` | Privacy, speed |

## 3. Repository layout

```
/
├─ .agent/                    # Antigravity rules & workflows (see 03_MICROPHASES.md)
├─ docs/                      # PRD, TRD, ADRs, runbooks, permission matrix, ER diagram
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/             # timestamped, reviewed, forward-only
│  ├─ functions/              # edge functions (admin-user-ops, export-report, generate-payslip)
│  ├─ tests/                  # pgTAP: rls, payroll-golden, advances, payments, audit
│  └─ seed/                   # sanitized seed + 500-employee perf generator
├─ src/
│  ├─ app/                    # router, providers, layouts
│  ├─ components/ui/          # design-system primitives
│  ├─ features/{auth,users,employees,attendance,calendar,advances,payroll,payments,dashboard,reports,audit,settings}/
│  ├─ lib/{supabase,format,dates,money,permissions,errors}.ts
│  └─ styles/{tokens.css,globals.css}
├─ e2e/                       # Playwright specs AT-01…AT-08
├─ .github/workflows/         # ci.yml, deploy.yml, backup.yml, security.yml
└─ .env.example               # variable names only
```

## 4. Security design

### 4.1 Authentication (AUTH-01, NFR-02)
- Supabase Auth with Admin-issued `login_id` (`USR-0001`, custom ID, or legacy email) + password; **public sign-up disabled**. Users are provisioned directly by the `admin-user-ops` Edge Function (service role) with confirmed accounts — no user email or email verification required.
- Password policy: min 8 characters (`config.toml`), created/reset directly by an Admin (`users.manage`) via `admin-user-ops` (`create_user`, `reset_password`).
- JWT expiry 1 h, refresh-token rotation on; client session scoped to `sessionStorage` (clears on tab/browser close); inactivity timeout 30 min in the client; rate-limited server login via `password-login`.
- TOTP MFA (`AAL2`) enforcement is disabled per owner decision (ADR-009); authorization remains strictly enforced via server-side RBAC (`private.has_perm`), active status checks, self-escalation prevention, and append-only auditing.
- Deactivation: `profiles.is_active=false` + Edge Function revokes all sessions (`auth.admin.signOut(userId, 'global')`). Every RPC and RLS policy checks `is_active`.
- Login success/failure events written to `audit_events` (`record_login` and `password-login` / `auth-events`); `profiles.last_login_at` updated on success.

### 4.2 Authorization (AUTH-02) — deny by default
- Tables: `ALTER TABLE … ENABLE ROW LEVEL SECURITY; FORCE ROW LEVEL SECURITY;` and **no policy = no access**.
- Permission model: `permissions(key)`, `roles(id,name)`, `role_permissions`, `user_permissions` (extra grants), `profiles(role_id)`. Function `private.has_perm(text) → boolean` evaluates *role grants ∪ user grants* for `auth.uid()` where `is_active`.
- **Reads:** through views/tables with SELECT policies calling `has_perm`. Salary-bearing columns live in separate tables/views guarded by `salary.view`.
- **Writes to sensitive tables (attendance, advances, recoveries, payroll_*, salary_payments, audit_events, settings, roles/permissions): no INSERT/UPDATE/DELETE grants for `authenticated`.** Writes happen only through `SECURITY DEFINER` RPCs in schema `api`, each of which: `SET search_path = ''`, checks `has_perm`, validates input, writes data + audit event in one transaction.
- Self-escalation prevention: RPCs that modify roles/permissions reject `target_user = auth.uid()`; a DB trigger also blocks it; at least one active Owner must always exist.
- Exports and Storage URLs are authorized by the same `has_perm` checks.
- `REVOKE ALL ON SCHEMA app, private FROM anon, authenticated;` only `api` is exposed in PostgREST config.

### 4.3 Application security (NFR-02)
- **CSP** via `vercel.json`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.sentry.io; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Plus `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal.
- No `dangerouslySetInnerHTML`; ESLint rule enforces it. All user text rendered as text.
- **Parameterized access only:** supabase-js/PostgREST and RPC arguments; dynamic SQL forbidden except via `format(%I/%L)` with review.
- **CSRF/cookies:** the SPA uses bearer tokens (not ambient cookies), so classic CSRF does not apply; mitigations above (CSP, short JWT, rotation) apply. Recorded as ADR-003 for owner approval (PRD F7).
- **Rate limiting:** Supabase Auth limits; Edge Functions use a `private.rate_limits` table (key, window, count) — e.g. exports 10/hour/user, user-admin ops 30/hour.
- **Input validation:** Zod on client, constraints + RPC validation on server (never trust client).
- **Secrets:** Vercel/Supabase/GitHub encrypted secrets; `.env*` gitignored; `gitleaks` in CI and pre-commit.
- **Sensitive data:** bank/UPI reference encrypted with `pgsodium`/Vault-managed key (or app-level `pgp_sym_encrypt` with key from Vault); masked in UI; storage buckets private with signed URLs ≤ 60 s. Never log passwords, tokens, bank data.
- **CSV formula injection:** any cell beginning with `= + - @ \t \r` is prefixed with `'`; applied centrally in `exportSanitize()` with unit tests.

### 4.4 Audit (AUD-01/02)
`audit_events` is **append-only**: no UPDATE/DELETE grants to anyone except none; `BEFORE UPDATE OR DELETE` trigger raises exception; inserts only through `private.write_audit()`. Fields: `id`, `occurred_at (timestamptz, UTC)`, `actor_id`, `actor_name` (denormalized), `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `reason`, `ip`, `request_id`. Sensitive keys (password, token, bank number) are stripped by an allow-list redactor. Domain tables carry `created_at/by`, `updated_at/by` via a shared trigger.

## 5. Data protection and retention (NFR-07)
- Collect only necessary personal data; fields and purposes listed in `docs/data-inventory.md`.
- Non-production uses sanitized/synthetic data only (seed generator); no production dumps in staging.
- Retention default: financial + employee records 8 years (D-11, confirm); disposal runbook documents secure deletion/anonymization of expired personal data while preserving ledger totals.
- Quarterly access review checklist (`docs/access-review.md`).

## 6. Data model

All tables in schema `app`, `snake_case`, UUID PKs (`gen_random_uuid()`), `created_at/by`, `updated_at/by`, `row_version int not null default 1` (optimistic concurrency) where mutable. Money: `numeric(14,2)`; rates `numeric(12,2)`; fractions `numeric(3,2)`. Business dates: `date`. Event times: `timestamptz` (UTC); business timezone `Asia/Kolkata` set in settings and used for "today".

### 6.1 Identity & access
| Table | Key columns / constraints |
|-------|---------------------------|
| `profiles` | `id uuid pk → auth.users`, `display_name`, `role_id → roles`, `is_active`, `last_login_at`, `mfa_required` |
| `roles` | `id`, `name unique`, `is_system` |
| `permissions` | `key pk` (e.g. `employees.read`, `attendance.write`, `attendance.override_holiday`, `advances.approve`, `payroll.prepare`, `payroll.approve`, `payment.record`, `export.run`, `audit.view`, `salary.view`, `users.manage`, `settings.manage`, `calendar.manage`) |
| `role_permissions` | `(role_id, permission_key)` pk |
| `user_permissions` | `(user_id, permission_key)` pk, `granted_by`, `granted_at` |

### 6.2 Employees
| Table | Key columns / constraints |
|-------|---------------------------|
| `employees` | `id`, `employee_code text unique not null` (from sequence, format `EMP-0001`, immutable via trigger), `full_name`, `phone`, `email`, `address`, `photo_path`, `joining_date not null`, `exit_date null`, `status` (`active|inactive|departed`), `department_id null`; `CHECK (exit_date IS NULL OR exit_date >= joining_date)` |
| `employee_private` | `employee_id pk`, `emergency_contact`, `bank_ref_encrypted`, `id_proof_type` (guarded by `salary.view`/`employees.sensitive`) |
| `employee_compensation` | `id`, `employee_id`, `category` (`monthly|daily`), `monthly_salary numeric null`, `daily_rate numeric null`, `effective_from date`, `effective_to date null`, `reason`. **Constraints:** `CHECK ((category='monthly' AND monthly_salary>0 AND daily_rate IS NULL) OR (category='daily' AND daily_rate>0 AND monthly_salary IS NULL))`; **no overlap:** `EXCLUDE USING gist (employee_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&)` (requires `btree_gist`); first row `effective_from = joining_date`. |
| `departments` | `id`, `name unique`, `is_active` (UI hidden unless `settings.use_departments`) |
| `employee_documents` | `id`, `employee_id`, `doc_type`, `storage_path`, `uploaded_by` |

Deletion: `ON DELETE RESTRICT` everywhere; trigger blocks `DELETE` on employees that have any child record; UI offers *Deactivate* only (EMP-03).

### 6.3 Calendar & attendance
| Table | Key columns / constraints |
|-------|---------------------------|
| `calendar_weekly_off` | `weekday smallint (0–6)`, `effective_from date`, `effective_to date null`; default row: Thursday (4) from system start; no-overlap exclusion |
| `calendar_holidays` | `id`, `holiday_date date unique`, `name`, `kind` (`public|company|exception`), `reason`, `is_working_override boolean default false` (turns a normal off-day into a working day) |
| `calendar_versions` | `version int pk`, `created_at`, `created_by`, `change_note`, `snapshot jsonb` — a new row is written on every calendar change |
| `attendance` | `id`, `employee_id`, `work_date date`, `status` (`present|absent|half_day|unmarked`), `day_factor numeric(3,2)` generated/validated (1/0/0.5/0), `on_off_day boolean` (was holiday/off-day), `override_reason text`, `row_version`, audit stamps; **`UNIQUE (employee_id, work_date)`**; `CHECK (work_date <= (now() at time zone 'Asia/Kolkata')::date)` enforced in RPC (future rejected); RPC verifies `joining_date ≤ work_date ≤ exit_date` |

*Unmarked* is represented by **absence of a row** in storage (so "missing" ≠ "absent" per ATT-02); the explicit `unmarked` value exists only for display/aggregation views and for "force-resolved as unpaid" records (`status='absent'` + `override_reason`).

### 6.4 Advances & payroll
| Table | Key columns / constraints |
|-------|---------------------------|
| `advances` | `id`, `reference text unique` (`ADV-YYYY-00001`), `employee_id`, `amount numeric(14,2) > 0`, `requested_on`, `disbursed_on null`, `method`, `status` (`requested|approved|disbursed|rejected|reversed`), `approved_by/at`, `notes`, `row_version` |
| `advance_recoveries` | `id`, `advance_id`, `payroll_item_id`, `amount > 0`, `status` (`posted|reversed`), `reverses_id null`; **`UNIQUE (advance_id, payroll_item_id, revision_no) WHERE status='posted'`** blocks duplicates |
| `advance_ledger` (view) | per advance: original, Σ posted recoveries − Σ reversed, outstanding, with `CHECK`-equivalent assertion tests (outstanding ≥ 0) |
| `payroll_periods` | `id`, `period_start`, `period_end`, `label` (e.g. 2026-11), `status` (`open|draft|reviewed|finalized|closed`), `calendar_version`, `settings_snapshot jsonb`, `finalized_by/at`; `UNIQUE (period_start, period_end)`; exclusion prevents overlapping periods |
| `payroll_items` | `id`, `period_id`, `employee_id`, `current_revision int`, `status` (`draft|reviewed|finalized|partially_paid|paid|reversed`); **`UNIQUE (period_id, employee_id)`** |
| `payroll_item_revisions` | `id`, `payroll_item_id`, `revision_no`, `category`, `scheduled_days`, `payable_days numeric`, `gross numeric(14,2)`, `recovery numeric(14,2)`, `net numeric(14,2)`, `calc_snapshot jsonb` (every date, factor, rate, segment, rounding), `is_current`, `finalized_at`; **immutable once finalized** (trigger) |
| `payroll_item_lines` | `revision_id`, `kind` (`earning|deduction|recovery`), `code`, `amount` — *future-proofs statutory deductions (PF/ESI/PT) without schema change* |
| `salary_payments` | `id`, `payroll_item_id`, `amount > 0`, `paid_on date`, `method`, `reference`, `recorded_by`, `status` (`posted|reversed`), `reverses_id null`, `reason` |
| `payroll_item_balance` (view) | net payable, Σ payments, outstanding, derived payment status |
| `app_settings` | single versioned row set: business profile, timezone, rounding mode, holiday-work policy, half-day factor, advance cap %, backfill window, MFA policy; each change writes an audit event and a new `settings_version` |
| `export_jobs` | `id`, `requested_by`, `report`, `filters jsonb`, `status`, `storage_path`, `expires_at` |
| `audit_events` | see §4.4 |

### 6.5 Indexes (minimum)
`attendance(work_date, employee_id)`, `attendance(employee_id, work_date)` (unique already), `employee_compensation(employee_id, effective_from)`, `advances(employee_id, status)`, `advance_recoveries(advance_id)`, `payroll_items(period_id, status)`, `salary_payments(payroll_item_id)`, `audit_events(occurred_at desc)`, `audit_events(entity_type, entity_id)`, `audit_events(actor_id, occurred_at)`, `employees(status)`, trigram index on `employees(full_name)`.

## 7. Calculation engine (single source of truth)

Implemented as pure, deterministic SQL functions (`STABLE`, no side effects) in schema `private`, wrapped by RPC:

- `private.scheduled_days(period_start, period_end, calendar_version)` → set of dates that are working days.
- `private.attendance_factors(employee_id, start, end)` → (date, factor, on_off_day) honoring employment dates.
- `private.calc_employee_payroll(employee_id, period_id, planned_recovery)` → composite with `scheduled_days`, `payable_days`, `gross`, `recovery`, `net`, `warnings[]`, `snapshot jsonb`.
- Used by: dashboard estimate, draft generation, preview, finalization, tests.

**Rules implemented exactly as PRD §6** (segments for rate changes/joins/exits; half-up rounding once; zero-denominator → `warnings`, blocks finalize; unmarked scheduled day → blocking issue).

**Recalculation of drafts** replaces draft revisions only and **never posts** recovery transactions (PAY-07). **Finalization** (`api.finalize_payroll(period_id, idempotency_key)`):
1. `SELECT … FOR UPDATE` on the period and its items; abort if already finalized (return existing result → idempotent).
2. Require `payroll.approve` + AAL2; all items `reviewed`; zero blocking validations.
3. Freeze snapshots: calendar version, settings, rates, attendance factors into `calc_snapshot`.
4. Allocate recoveries FIFO across disbursed advances with outstanding balance (row-locked), insert `advance_recoveries`.
5. Mark revisions finalized (immutable), items `finalized`, period `finalized`.
6. Write audit event. All steps in **one transaction**; any failure rolls back everything.

**Reopen/adjust** (`api.reopen_payroll`): requires approver + reason; creates a new revision (n+1) copy as draft; marks previous as superseded (kept); reversal of recoveries/payments only through explicit reversal rows (never delete). Payments exceeding revised net are flagged for an approved correction (PAY-08/09).

**Payments** (`api.record_payment`): locks the item, verifies `Σ posted payments + amount ≤ net`, inserts payment, derives status. Reversal inserts a negative-effect reversal row with reason.

## 8. API surface (schema `api`)

Naming `verb_noun`; every function returns a typed result or raises a coded exception (`P0001` + code) mapped to friendly UI messages.

| Domain | RPC / View |
|--------|------------|
| Auth/admin | `me()`, `list_users()`, `set_user_role`, `set_user_permissions`, `set_user_active` (+ Edge `admin-user-ops` for create/revoke) |
| Employees | `create_employee`, `update_employee`, `deactivate_employee`, `set_compensation`, `employees_search(q, filters, page)`, `employee_detail(id)`, `import_employees_dry_run`, `import_employees_commit` |
| Calendar | `upsert_holiday`, `remove_holiday`, `set_weekly_off`, `calendar_month(month)` |
| Attendance | `attendance_grid(date, filters)`, `save_attendance(date, rows[], confirm_holiday bool)`, `correct_attendance(id, status, reason, expected_version)`, `attendance_summary(range, group_by)` |
| Advances | `request_advance`, `approve_advance`, `confirm_disbursement`, `reverse_advance`, `advance_ledger(employee, range)` |
| Payroll | `preflight_check(period)`, `generate_draft(period, idempotency_key)`, `payroll_preview(item)`, `mark_reviewed`, `finalize_payroll`, `reopen_payroll`, `payroll_register(filters, page)` |
| Payments | `record_payment`, `record_payments_bulk`, `reverse_payment`, `unpaid_salary(filters)` |
| Dashboard | `dashboard_summary(range, filters)` (returns values + `as_of` + `is_estimate` flags + drill-down filter descriptors) |
| Reports | `report_run(report, filters, page, sort)` → rows + totals computed over the *entire* filtered set |
| Audit | `audit_search(filters, page)`, `audit_diff(id)` |
| Settings | `get_settings`, `update_settings(patch, reason)` |

**Concurrency (ATT-05):** mutating RPCs take `expected_version`; mismatch raises `CONFLICT` with the current row, UI shows conflict resolution. Bulk save is **all-or-nothing** with a per-row error report returned when validation fails.

**Idempotency:** `generate_draft`, `finalize_payroll`, `record_payment(_bulk)` accept an `idempotency_key` stored in `private.idempotency(key unique, result jsonb)`.

## 9. Edge Functions
| Function | Purpose | Notes |
|----------|---------|-------|
| `admin-user-ops` | create user (invite), deactivate + global sign-out, resend invite | Verifies caller `users.manage` + AAL2; service-role used inside only |
| `export-report` | CSV/XLSX/PDF of a report with the caller's filters | Calls `api.report_run` **as the user (JWT forwarded)** so RLS/permissions apply; sanitizes CSV; large jobs async via `export_jobs`; audit event `export.run` |
| `generate-payslip` | PDF payslip(s) for finalized items | `salary.view` or `payroll.read`; embeds Inter; includes amount in words |
| `auth-events` (webhook) | record login success/failure, update `last_login_at` | Verified signature |

## 10. Frontend technical requirements
- **Routing:** route guards driven by `me()` permissions; unauthorized screens redirect with a clear message. UI hiding is *convenience only*; server enforces.
- **State:** server state in TanStack Query; minimal client state; optimistic UI **not** used for money actions.
- **Error handling:** central mapper from RPC error codes to messages; error boundary per route; Sentry capture with PII scrubbing.
- **Money & dates:** `formatINR(string|number)` (en-IN grouping), `parseMoney()` returns a string/Decimal; business dates are `YYYY-MM-DD` strings; `todayInBusinessTZ()` helper.
- **Performance:** route-level code splitting; table virtualization above 200 rows; debounce search 250 ms; p95 ≤ 2 s on routine screens with 500 employees (NFR-05).
- **Design system:** tokens in `src/styles/tokens.css` implement PRD §7 exactly (CSS variables mapped into Tailwind theme). Components: Button, Input, Select, DatePicker, Badge (status), Card, DataTable, Dialog/ConfirmDialog (financial), Drawer, Toast, Skeleton, EmptyState, KPI, Tabs, Stepper, PermissionGate.
- **Accessibility:** axe checks in Playwright on key pages; focus management in dialogs; keyboard map documented for attendance grid.
- **Browsers:** last 2 versions of Chrome, Edge, Firefox, Safari (desktop + mobile).

## 11. Testing strategy

| Layer | Tooling | Must cover |
|-------|---------|-----------|
| DB unit | pgTAP | constraints (unique, overlap, check), RLS matrix (every table × role), audit immutability, calc golden cases (PRD §6 + joins/exits/rate changes/holiday/missing), advance FIFO & cap, idempotent finalize, payment overpayment, reversal reconciliation |
| Client unit | Vitest | formatters, CSV sanitizer, permission gate, Zod schemas |
| E2E | Playwright (2 browser contexts for concurrency) | AT-01…AT-08 flows, axe a11y |
| Performance | seed 500 employees × 12 months; k6 or Playwright timings | p95 ≤ 2 s; 5 concurrent users; concurrent finalize/payment |
| Security | gitleaks, `npm audit`/OSV, Semgrep, RLS test suite, manual checklist | no service key in bundle; no public tables |

Golden test data lives in `supabase/tests/fixtures/payroll_cases.csv` and is owner-approved (SRS AT-04).

## 12. DevOps, CI/CD and operations

**CI (`ci.yml`) on every PR:** install → `tsc --noEmit` → ESLint → Vitest → `supabase start` → migrations apply → pgTAP → build → Playwright (against local stack) → gitleaks → dependency/OSV scan. Branch protection: PR + green CI + review required for `main`.

**CD:** `main` → Vercel preview/prod; migrations applied to **staging** automatically, to **production** via manual-approval job with a rollback note in the PR (forward-fix migrations; destructive changes in two steps). Production runs with `NODE_ENV=production`, source maps uploaded to Sentry only.

**Backups (NFR-03):** Supabase Pro daily backups (optionally PITR) **plus** nightly `pg_dump` (GitHub Actions, `backup.yml`) encrypted with `age` and uploaded to separate object storage (e.g. Cloudflare R2 / Backblaze B2), 30-day + 12-month-end retention. **Restore drill** into a scratch project each quarter, documented with timings (target RTO 8 h, RPO 24 h).

**Monitoring (NFR-04):** uptime ping on `/` and a lightweight `/health` Edge Function (DB query), Sentry alerts, Supabase log alerts for auth failure spikes, backup-success check (workflow fails loudly → email). Incident owner = Owner; escalation runbook in `docs/runbooks/incident.md`.

**Hosting eligibility (F8):** use paid Vercel and Supabase plans for commercial use; confirm region (Mumbai `ap-south-1` for Supabase if available) for latency and data-locality preference.

## 13. Architecture Decision Records (initial)
| ADR | Decision |
|-----|----------|
| 001 | Business logic in Postgres RPC, not client or Edge, for atomicity |
| 002 | Writes to sensitive tables only through `SECURITY DEFINER` RPCs; no direct table DML for `authenticated` |
| 003 | Bearer-token SPA instead of cookie sessions; CSRF mitigated by design (needs owner acceptance) |
| 004 | Missing attendance = no row; explicit absent is a deliberate record |
| 005 | Payroll revisions immutable once finalized; corrections create new revisions |
| 006 | Ledger-style reversals; no deletes of financial records |
| 007 | Optimistic concurrency with `row_version` |
| 008 | Component lines table to allow future statutory deductions |
| 009 | Admin-issued User ID + password auth without email verification or TOTP MFA (`AAL2`), with rate-limited server login (`password-login`) |

## 14. Definition of Done (every phase)
1. Code + migrations merged via PR with green CI. 2. New tables have RLS enabled **and** tests for each role. 3. Money/date logic has unit tests. 4. Audit events written for sensitive actions. 5. UI matches PRD §7 tokens; keyboard + screen-reader labels present. 6. No secrets, no `console.log` of PII. 7. Docs/ADR updated. 8. Phase walkthrough artifact reviewed by the owner.
