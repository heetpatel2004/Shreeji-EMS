# EMS — Antigravity Microphase Prompts

**Companions:** `01_PRD.md` (what & why) · `02_TRD.md` (how)
**Build tool:** Google Antigravity (Agent Manager + Editor)

---

## 0. How to run this in Antigravity

1. **Set up the workspace once.** Create the repo, copy `01_PRD.md` and `02_TRD.md` into `/docs/`, and save the rules block in §1 below as `.agent/rules/ems.md` (workspace rule, always on). If your Antigravity version stores rules elsewhere, put the same text wherever it reads workspace rules.
2. **One phase = one agent conversation.** Open a new task in the Agent Manager, paste the phase prompt, and let the agent work.
3. **Use Planning mode** for database, security and payroll phases (P1.1, P2.1, P3.2, P4.1, P5.x, P7.x). Use Fast mode for pure UI polish.
4. **Review the Implementation Plan artifact before approving.** Reject plans that touch files outside the phase.
5. **Ask for a Walkthrough artifact** at the end (the prompts already do) and check the screenshots/recording from the browser agent for UI phases.
6. **Commit after each phase** on a branch `phase/P#.#-name`; open a PR; CI must be green before the next phase.
7. **Never skip the STOP gate.** If a gate fails, fix it in the same phase.
8. **If the agent drifts**, paste: *"Stop. Re-read `.agent/rules/ems.md` and `docs/02_TRD.md` §{section}. List what you changed outside this phase's scope and revert it."*

**Suggested order and rough effort (one developer + agent):** Stage A 1–2 days · B 3–4 · C 3–4 · D 5–6 · E 2–3 · F 7–9 · G 4–5 · H 4–5. Total ≈ 5–6 weeks.

---

## 1. Workspace rules (save as `.agent/rules/ems.md`)

```markdown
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
```

### Reusable phase footer (already appended to each prompt below)
```
Definition of Done: follow docs/02_TRD.md §14. Run `npm run typecheck && npm run lint && npm test` and (if DB changed) `supabase db reset && supabase test db`. Produce a Walkthrough artifact with: what changed, how to verify, test output, screenshots (UI phases), and any open questions. Do NOT start the next phase.
```

---

# STAGE A — Foundation

## P0.1 — Project scaffold and tooling
```text
ROLE: Senior full-stack engineer. Read .agent/rules/ems.md, docs/01_PRD.md §7 and docs/02_TRD.md §2–3, §12.

GOAL: Create the empty-but-production-ready project skeleton.

TASKS
1. Scaffold Vite + React + TypeScript (strict, noUncheckedIndexedAccess) in the repo root.
2. Install and configure: Tailwind CSS, shadcn/ui (Radix), React Router, TanStack Query, TanStack Table, React Hook Form, Zod, date-fns, date-fns-tz, decimal.js, lucide-react, @fontsource-variable/inter, @fontsource-variable/jetbrains-mono, Sentry SDK (disabled without DSN).
3. Tooling: ESLint (with a rule banning dangerouslySetInnerHTML), Prettier, Husky + lint-staged, Vitest + Testing Library, Playwright (config only), path alias `@/`.
4. Create the folder layout in TRD §3 (empty feature folders with index files are fine).
5. Add `.env.example` (variable NAMES only), `.gitignore`, `README.md` with run instructions, `vercel.json` with the security headers from TRD §4.3 (CSP, HSTS, nosniff, referrer, permissions policy).
6. npm scripts: dev, build, preview, typecheck, lint, test, e2e.
7. Add a placeholder route "/" that renders "EMS" to prove the toolchain works.

ACCEPTANCE: `npm run dev`, `typecheck`, `lint`, `test`, `build` all pass; no secrets in repo; folder layout matches TRD §3.
STOP-GATE: I review the plan + walkthrough before PR.
<append reusable phase footer>
```

## P0.2 — Design system and app shell
```text
Read PRD §7 (all of it) and TRD §10. FAST mode is fine.

GOAL: Implement the light, minimalist, professional design system and the authenticated app shell (with mock navigation, no data).

TASKS
1. `src/styles/tokens.css`: define EXACTLY the colour tokens, radii, spacing, shadow, and type scale from PRD §7.2–7.4 as CSS variables. Map them into the Tailwind theme (colors, fontFamily sans=Inter, mono=JetBrains Mono, fontSize scale, borderRadius). Enable `font-variant-numeric: tabular-nums` through a `.num` utility.
2. Self-hosted fonts imported in main entry. Body 14px / 1.5, headings 600 weight, −0.01em tracking.
3. Build primitives in `src/components/ui/`: Button (primary/secondary/ghost/danger), Input, Select, Textarea, DatePicker (business-date string based), Badge + StatusBadge (variants: present, absent, half-day, unmarked, holiday, draft, reviewed, finalized, partially-paid, paid, estimate, final — each icon + text), Card, KPI, Tabs, Dialog, ConfirmDialog (shows amount/entity, requires explicit action), Drawer, Toast, Skeleton, EmptyState, DataTable shell (sticky header, 40px rows, right-aligned numeric columns, pinned totals row), PermissionGate (stub).
4. App shell: 240px collapsible sidebar (bottom tab bar under 768px), top bar with search placeholder (Ctrl/⌘K opens an empty command palette dialog), user menu stub. Nav items: Dashboard, Employees, Attendance, Calendar, Advances, Payroll, Reports, Users & Roles, Audit, Settings (all routes render a titled EmptyState).
5. `src/lib/format.ts`: `formatINR(value: string|number)` with en-IN grouping and 2 dp, `formatDate`, `formatNumber`; unit tests including ₹12,34,567.00 and negative values.
6. A hidden `/_design` route (dev only) showing every component and every status badge for visual review.

ACCEPTANCE: No hard-coded hex values in components; contrast AA; keyboard focus ring visible; layout works at 360px and 1440px; browser-agent screenshots of /_design at both widths included in walkthrough.
<append reusable phase footer>
```

## P0.3 — Supabase local environment, migrations baseline, CI skeleton
```text
PLANNING mode. Read TRD §1, §4.2, §12.

GOAL: Local Supabase + migration discipline + CI.

TASKS
1. `supabase init`; configure `config.toml`: disable public sign-ups, JWT expiry 3600, refresh-token rotation on, expose ONLY schema `api` (+ `graphql_public` off), set timezone settings.
2. Migration 0001: create schemas `app`, `api`, `private`; revoke default privileges from `anon`/`authenticated` on `app` and `private`; enable extensions `btree_gist`, `pg_trgm`, `pgcrypto`.
3. `src/lib/supabase.ts` client reading `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; type generation script (`supabase gen types`) to `src/lib/database.types.ts`.
4. pgTAP setup with a first test asserting `anon` cannot select from anything in `app`.
5. GitHub Actions `ci.yml` per TRD §12 (typecheck, lint, vitest, supabase start, migrations, pgTAP, build, gitleaks). Add Dependabot config.
6. `docs/runbooks/environments.md`: local/staging/prod separation and secrets handling (no real keys).

ACCEPTANCE: `supabase start && supabase db reset && supabase test db` green locally and in CI; no service-role key referenced anywhere in `src/`.
<append reusable phase footer>
```

---

# STAGE B — Identity and access (AUTH-01…04, AUD-01/02, E-01, E-27)

## P1.1 — Access-control schema, audit foundation, RLS helpers
```text
PLANNING mode. Read TRD §4.2, §4.4, §6.1, §8. Requirements: AUTH-01…04, AUD-01, AUD-02.

GOAL: Database foundation for identity, permissions and audit.

TASKS
1. Migrations for: profiles, roles, permissions, role_permissions, user_permissions, audit_events, private.idempotency, private.rate_limits.
2. Seed permissions (TRD §6.1 list plus `employees.read/write`, `attendance.read/write`, `advances.read/write/approve`, `payroll.read`) and 4 system roles per PRD §2 with sensible default grants. Seed script must NOT create real users.
3. `private.has_perm(text)` (role grants ∪ user grants, requires active profile), `private.require_aal2()`, `private.write_audit(action, entity_type, entity_id, before, after, reason)` with a redaction allow-list.
4. audit_events append-only: revoke UPDATE/DELETE, add BEFORE UPDATE/DELETE trigger that raises. Shared `touch_audit_stamps` trigger (created_at/by, updated_at/by, row_version++) for reuse.
5. Self-escalation guards: trigger + RPC rule that a user cannot change own role/permissions; at least one active Owner must always exist.
6. RPCs: `api.me()` (profile, role, effective permissions, mfa status), `api.list_users()`, `api.set_user_role(user, role, reason)`, `api.set_user_permissions(user, grants[], reason)`, `api.set_user_active(user, active, reason)`.
7. ENABLE + FORCE RLS on all new tables.

TESTS (pgTAP): each role × each table access matrix; self-escalation rejected; last-owner protection; audit update/delete raises; inactive user denied everywhere; anon denied.
ACCEPTANCE: AT-01 DB-level assertions pass (deactivated account loses access).
<append reusable phase footer>
```

## P1.2 — Authentication UI, MFA, admin-user-ops Edge Function
```text
Read TRD §4.1, §9. Requirements AUTH-01, AUTH-03.

GOAL: Secure login/logout/reset, MFA, and admin-created users.

TASKS
1. Pages: /login, /forgot-password, /reset-password, /mfa/enroll, /mfa/verify. Generic error messages (no account enumeration). Show readable validation errors.
2. `AuthProvider` using supabase-js session + `api.me()`; route guards; 30-minute inactivity timeout with a warning dialog; logout clears query cache.
3. Enforce MFA: users whose effective permissions include payroll.approve, users.manage, audit.view or export.run must have AAL2 before accessing app routes; others may opt in.
4. Edge Function `admin-user-ops`: actions `create_user` (invite email, assigns role), `deactivate_user` (sets inactive + global sign-out), `resend_invite`. Verifies caller JWT, `users.manage` and AAL2; uses the service-role key only inside the function via secrets; rate-limited via private.rate_limits; writes audit events.
5. Auth webhook/Edge Function `auth-events` recording login success/failure and updating `last_login_at`.
6. Playwright: login, wrong password, logout, deactivated user is signed out and denied.

ACCEPTANCE: No public sign-up path exists; service-role key not present in any client bundle (add a CI grep check).
<append reusable phase footer>
```

## P1.3 — Users & Roles admin UI and permission matrix (E-01)
```text
Read PRD §2, §4.1; TRD §8.

TASKS
1. /users: table (name, role, status, last login, MFA status) with search; Invite user dialog (name, email, role).
2. /users/:id: change role, toggle extra privileges (payroll.approve, payment.record, export.run, audit.view, salary.view), activate/deactivate — every change requires a reason and a ConfirmDialog; disable controls for own account with explanatory text.
3. /roles: Permission matrix screen (rows = permissions grouped by module, columns = roles) read-only for system roles, with a "Who can…?" lookup.
4. PermissionGate component fully implemented; sidebar items hidden when the user lacks the read permission (server still enforces).
5. Playwright: operator cannot see Users page nor call set_user_role (assert API denial).

ACCEPTANCE: Attempting self role change fails in UI and API with a clear message.
<append reusable phase footer>
```

## P1.4 — Audit explorer (E-27)
```text
Requirements AUD-01, AUD-02, E-27. Permission: audit.view + AAL2.

TASKS
1. RPCs `api.audit_search(filters, page)` and `api.audit_diff(id)`.
2. /audit page: filters (actor, entity type, action, date range, entity id), server-side pagination, columns (time IST, actor, action, entity, reason), row click opens a Drawer with a before/after diff viewer (changed fields highlighted, sensitive values masked).
3. Show "created by / last modified by" component `<AuditStamp/>` reusable for other pages.
4. Tests: user without audit.view gets denied via UI and API.
<append reusable phase footer>
```

---

# STAGE C — Employees (EMP-01…04, E-04, E-13)

## P2.1 — Employee schema, compensation history, RPCs
```text
PLANNING mode. Read TRD §6.2, §8; PRD §4.3, §6. Requirements EMP-01…04.

TASKS
1. Migrations: employees (employee_code via sequence `EMP-0001`, immutable by trigger), employee_private, employee_compensation (CHECKs + gist EXCLUDE no-overlap), departments, employee_documents; ON DELETE RESTRICT; trigger blocking DELETE of employees with any child record.
2. RLS: reads need `employees.read`; compensation and private data need `salary.view` (or `employees.sensitive`).
3. RPCs: create_employee (creates employee + first compensation row starting at joining_date), update_employee, deactivate_employee (status + exit date, reason), set_compensation (closes previous period the day before, opens new; handles category change), employees_search (q by name/code/phone, filters category/status, pagination, total count), employee_detail.
4. Audit events for all mutations with before/after.
5. Private Storage buckets `employee-photos` and `employee-documents` with RLS policies; max 2 MB images (jpg/png/webp), 5 MB documents (pdf/jpg/png).

TESTS: overlap rejected; category change keeps history; delete blocked when attendance exists; code immutable; permissions matrix.
<append reusable phase footer>
```

## P2.2 — Employee list, form and detail UI
```text
Read PRD §4.3, §7.5.

TASKS
1. /employees: server-side search + filters (category, status, department if enabled), pagination, columns (photo, code in mono, name, category badge, status badge, joining date; salary shown only with salary.view).
2. /employees/new and /employees/:id/edit: React Hook Form + Zod; fields per EMP-01 (photo upload with preview/crop-less resize ≤ 800px, name, phone, email, joining date, category, salary/daily rate with ₹ prefix). Collect ONLY necessary data.
3. /employees/:id with tabs: Overview, Employment & rates (history table), Attendance (placeholder), Advances (placeholder), Payroll (placeholder), Documents (placeholder), Timeline (placeholder). Header shows photo, name, code, status.
4. Deactivate flow: ConfirmDialog with reason and exit date; employee remains retrievable.
5. Playwright: create → edit → deactivate; operator without salary.view sees no rates.
<append reusable phase footer>
```

## P2.3 — Compensation editor and CSV import wizard (E-04)
```text
Read PRD §5 F-E; TRD §8.

TASKS
1. Compensation dialog on the Employment tab: add new effective-dated rate or category change; show preview of resulting timeline; block overlaps with readable error.
2. Import wizard (3 steps: Upload → Validate (dry-run) → Commit). Template download (columns: employee_code optional, full_name, phone, email, joining_date, category, monthly_salary/daily_rate, status). Server RPCs `import_employees_dry_run` returns row-level errors/warnings (duplicates by phone+name, bad dates, missing rate) and `import_employees_commit` applies all-or-nothing, audited with row count.
3. Limit file to 2,000 rows; sanitize cells; reject formulas starting with = + - @.
4. Vitest + pgTAP tests for validation and atomicity.
<append reusable phase footer>
```

---

# STAGE D — Calendar and attendance (CAL-01…03, ATT-01…05, E-14, E-15, E-16)

## P3.1 — Calendar schema and UI
```text
PLANNING mode. Read TRD §6.3; PRD §6.

TASKS
1. Migrations: calendar_weekly_off (default Thursday, effective-dated, no overlap), calendar_holidays, calendar_versions (new version row on every change with snapshot).
2. RPCs: upsert_holiday(date, name, kind, reason), remove_holiday(date, reason), set_weekly_off(weekday, effective_from, reason), calendar_month(month), `private.is_scheduled_day(date, version)`. Blocks changes that would alter a *finalized* period — returns code `PERIOD_LOCKED` (full enforcement tested again in Stage F).
3. /calendar UI: month grid with Thursday shaded as weekly off, holiday chips, legend, add/edit/remove holiday dialog (reason required), "upcoming holidays" list, version history drawer.
4. Audit all changes. pgTAP tests for effective-dated weekly off and versioning.
<append reusable phase footer>
```

## P3.2 — Attendance schema and RPCs
```text
PLANNING mode — highest-risk DB phase. Read TRD §6.3, §8 (concurrency), PRD §6. Requirements ATT-01, ATT-02, ATT-03, ATT-05, CAL-02.

TASKS
1. Migration: attendance table with UNIQUE(employee_id, work_date), status check, day_factor derivation, row_version, override_reason, on_off_day flag, audit stamps. Index per TRD §6.5.
2. `api.save_attendance(work_date, rows jsonb, confirm_holiday bool)`:
   - validates ALL rows first; all-or-nothing; returns per-row errors (employee not eligible on that date, outside employment dates, future date, duplicate row in payload, invalid status);
   - if work_date is a weekly off/holiday and any row would be saved as present/half_day: requires confirm_holiday=true AND permission `attendance.override_holiday`, otherwise raises HOLIDAY_CONFIRM_REQUIRED with the holiday name; on success records override reason + audit event `attendance.holiday_override`;
   - upsert uses `expected_version` per row; mismatch → CONFLICT with current row data (no silent overwrite);
   - rejects dates inside a finalized payroll period (PERIOD_LOCKED).
3. `api.correct_attendance(id, status, reason, expected_version)` – reason mandatory; audit before/after.
4. `api.attendance_grid(date, filters)` returns eligible employees with current status/row_version and missing flag; `api.attendance_summary(range, group_by employee|day, category)` supporting day/week/month/quarter/year/custom ranges, status counts, holiday overrides, "missing" separate from "absent".
5. Remember: missing = no row (TRD ADR-004).

TESTS (pgTAP): duplicate blocked; future blocked; before-joining/after-exit blocked; holiday needs confirm+permission; cancel (no confirm) saves nothing; bulk atomicity; concurrent update conflict (two sessions); summary counts match raw rows.
ACCEPTANCE: AT-02 and AT-03 DB assertions pass.
<append reusable phase footer>
```

## P3.3 — Daily attendance grid (keyboard-first, mobile-ready) (E-14, E-15)
```text
Read PRD §4.4, §5 F-A, §7. Use browser agent to verify.

TASKS
1. /attendance/daily: date picker (defaults to today IST), category + search filters, sticky progress bar "62 of 80 marked" and live counts (Present / Absent / Half-day / Unmarked).
2. Grid rows: photo, name, code, status segmented control (P / A / H) + clear. Keyboard: ↑↓ move, P/A/H/U keys set status, Space toggles, Enter next row, Ctrl+S saves.
3. Actions: "Mark all Present", "Copy previous working day", "Reset unsaved". Unsaved-changes guard.
4. Save → calls save_attendance. Show per-row server errors inline. If HOLIDAY_CONFIRM_REQUIRED: ConfirmDialog naming the holiday, listing how many rows are affected, requiring a reason; cancel saves nothing.
5. CONFLICT handling: highlight conflicted rows, show who changed it and when, buttons Reload row / Overwrite (with reason; re-sends with new version).
6. Mobile (≤768px): card-style rows with 48px tap targets, sticky save bar. Read-only for users without attendance.write.
7. Playwright with TWO browser contexts: A saves, B sees same data after refresh; conflicting edits are rejected explicitly; Thursday warning flow (cancel vs confirm). axe a11y check on this page.
<append reusable phase footer>
```

## P3.4 — Attendance period views, corrections, employee heat-map (ATT-03/04, REP-01 base, E-16)
```text
TASKS
1. /attendance/summary: tabs Day / Week / Month / Quarter / Year / Custom; employee-wise table (Present, Half, Absent, Missing, Holiday-override count, payable day-equivalents) and consolidated totals row; category filter; calendar context line (scheduled days, holidays).
2. Employee detail → Attendance tab: month heat-map (colour + letter), month navigator, click a day to correct (dialog requires reason; shows previous value; blocked with explanation if period is finalized).
3. Missing-attendance list view: dates/employees with no record, one-click jump to daily grid with that date.
4. Server-side pagination; totals computed over entire filtered set.
5. Tests: summary totals equal raw counts; correction audit trail visible in audit explorer.
<append reusable phase footer>
```

---

# STAGE E — Advances (ADV-01…04, E-07, E-08, E-17)

## P4.1 — Advances schema, ledger and RPCs
```text
PLANNING mode. Read TRD §6.4, §7, PRD F5/F6, D-06/D-07. Requirements ADV-01…04.

TASKS
1. Migrations: advances (status machine requested→approved→disbursed; rejected; reversed), advance_recoveries (unique-posted guard), view advance_ledger (original, recovered, reversed, outstanding), optional `advance_plans` (employee_id, installment_amount, effective_from) for E-07.
2. RPCs: request_advance, approve_advance (needs advances.approve; owner may self-approve per setting), confirm_disbursement (date, method, reference; ONLY then balance exists), reverse_advance (reason; preserves original; fails if recoveries exist unless they are reversed via payroll reopening), advance_ledger(employee, range), outstanding_balance(employee, as_of).
3. Guard-rails (E-08): configurable cap vs current monthly rate; warn when open balance exists (returned as `warnings`, not errors, unless over hard cap).
4. Unique human reference `ADV-YYYY-00001`. Audit everything.

TESTS: multiple advances per employee; only disbursed counts; FIFO allocation helper `private.allocate_recovery(employee, amount)` returns per-advance splits; duplicate recovery prevented; reversal keeps history; ledger outstanding never negative.
<append reusable phase footer>
```

## P4.2 — Advances UI and aging report
```text
TASKS
1. /advances list (filters: employee, status, date range; totals for the filtered set) and New advance dialog (employee, amount, date, method, notes; shows warnings from guard-rails).
2. Advance detail: status stepper, approval/disbursement actions per permission, ledger table (original, recoveries, reversals, outstanding), reversal dialog with reason.
3. Employee detail → Advances tab with outstanding balance KPI and installment plan editor (E-07).
4. Advance aging report (E-17): buckets 0–30/31–60/61–90/90+, per employee and totals.
5. Playwright: request → approve → disburse → ledger balance; unauthorized approve denied.
<append reusable phase footer>
```

---

# STAGE F — Payroll (PAY-01…10, E-18…E-23)

## P5.1 — Settings and the calculation engine (golden tests first)
```text
PLANNING mode — highest-risk phase. Read PRD §6 entirely, TRD §7. Requirements PAY-01…04.

STEP 1 (tests first): create `supabase/tests/fixtures/payroll_cases.csv` and pgTAP tests for ALL cases below BEFORE implementing:
 a) Monthly ₹26,000, 26 scheduled, 24 payable → gross 24,000.00; advance 5,000 → net 19,000.00
 b) Daily ₹600 × 20 days → 12,000.00; advance 2,000 → net 10,000.00
 c) Mid-month join (16 of 26 scheduled days, all present) → 16,000.00
 d) Rate change: 20,000 for 10 payable days then 24,000 for 12 payable days, 26 scheduled → 18,769.23
 e) Half-day daily ₹500: 10 Present + 4 Half → 6,000.00
 f) Recovery cap: gross 3,000, outstanding 5,000 → recovery 3,000, net 0, carry-forward 2,000
 g) Exit mid-month; unmarked scheduled day → blocking issue; zero scheduled days → blocked; holiday-work (daily vs monthly per D-04); Thursday excluded from denominator; rounding half-up (e.g. 0.005 boundary); extra approved holiday reduces denominator.
STEP 2: implement `app_settings` (versioned) and the pure functions `private.scheduled_days`, `private.attendance_factors`, `private.calc_employee_payroll` exactly as TRD §7 (segments, half-up rounding once, snapshot jsonb with every date/factor/rate/segment, warnings[], blocking_issues[]).
STEP 3: make every test pass. Do NOT implement UI. Do NOT use floating point.

ACCEPTANCE: AT-04 calculation assertions pass; function is STABLE and side-effect free; settings changes audited.
<append reusable phase footer>
```

## P5.2 — Pre-flight, draft generation and preview (E-18, PAY-05, PAY-07)
```text
PLANNING mode. Read TRD §7–8.

TASKS
1. Migrations: payroll_periods, payroll_items, payroll_item_revisions, payroll_item_lines, payroll_item_balance view; unique (period_id, employee_id); revisions immutable once finalized (trigger).
2. `api.preflight_check(period)` → structured list: missing attendance (employee/date), rate gaps, duplicate/overlapping records, unresolved (requested/approved-not-disbursed) advances, holiday overrides awaiting review — each with a deep-link descriptor.
3. `api.generate_draft(period, idempotency_key)`: creates/replaces DRAFT revisions only; idempotent; NEVER posts recoveries; stores planned_recovery per item using plan/cap rules (default min(outstanding, gross)); re-running does not create duplicates.
4. `api.payroll_preview(item)` returns the full breakdown for the drawer (E-19): each counted date, factor, rate, segment, formula text, rounding step, recovery allocation preview.
5. Variance vs previous finalized period (E-20) returned with each item.
6. Tests: run generate_draft 3× → identical single item per employee; recalculation posts no ledger rows; preflight lists seeded problems.
<append reusable phase footer>
```

## P5.3 — Review, finalize, reopen RPCs
```text
PLANNING mode. Read TRD §7 (Finalization, Reopen), PRD §6, F-C/F-D. Requirements PAY-06, PAY-09, CAL-03.

TASKS
1. `api.mark_reviewed(item|period)` (payroll.prepare).
2. `api.finalize_payroll(period, idempotency_key)` EXACTLY per TRD §7 steps 1–6: lock rows, require payroll.approve + AAL2, no blocking issues, freeze snapshots (calendar version, settings, rates, factors), allocate FIFO recoveries with row locks, mark immutable, write audit — one transaction. Repeated call returns the same result and posts nothing new.
3. `api.reopen_payroll(period, reason)`: approver only; creates revision n+1 as draft; prior revision retained; recoveries/payments affected are reversed ONLY via explicit reversal rows after a confirmation flag; reconciles advances.
4. Locking: attendance, rate, calendar RPCs return PERIOD_LOCKED for finalized periods (wire this into P3.x/P2.x RPCs and test).
5. Tests: AT-05 (multiple advances recover exactly once; excess carried; double finalize no duplicates), AT-06 (finalized rows cannot be edited/deleted; historical rates unchanged after new rate), concurrency test finalizing from two sessions.
<append reusable phase footer>
```

## P5.4 — Payroll UI (E-19, E-20, E-22)
```text
Read PRD §4.6, §5 F-C, §7.

TASKS
1. /payroll: list of periods with status stepper (Draft → Reviewed → Finalized → Paid) and KPIs (gross, recovery, net, paid, outstanding) labelled Estimate vs Final.
2. /payroll/:period: Step 1 pre-flight checklist panel (issues with "Fix" deep-links); Step 2 draft grid split into Monthly and Daily tabs (employee, payable days, rate, gross, recovery, net, variance % with highlight > 20%, warnings icon); pinned totals row; Generate/Regenerate draft button (idempotent message "no duplicate records created").
3. Breakdown Drawer (E-19): shows every date and factor, rates, formula, rounding, recovery allocation per advance.
4. Actions by permission: Mark reviewed (operator), Finalize (approver; ConfirmDialog states total gross/recovery/net and number of employees; requires MFA state), Reopen (reason). After finalization show a locked banner (E-22) and disable edit actions.
5. Revision history drawer: compare revisions side-by-side.
6. Playwright: generate → review → finalize; operator cannot finalize; finalized period shows lock banner.
<append reusable phase footer>
```

## P5.5 — Salary payments, receipts and payslips (PAY-08, PAY-10, E-21, E-23)
```text
PLANNING mode for DB part. Read TRD §7 Payments, §9 generate-payslip.

TASKS
1. Migration + RPCs: salary_payments, `api.record_payment(item, amount, paid_on, method, reference, idempotency_key)` locking the item and enforcing Σ payments ≤ net (overpayment rejected unless an approved correction flag + reason), `api.record_payments_bulk(rows, common fields)` all-or-nothing, `api.reverse_payment(payment, reason)`. Derive partially_paid/paid. Permission: payment.record.
2. UI: Payments tab inside payroll period + employee detail → Payroll tab (salary history, PAY-10): earned, recoveries, net, paid, outstanding per period. Record payment dialog (shows outstanding, validates amount), bulk "Mark paid" with selection, receipts view.
3. Edge Function `generate-payslip` (PDF): business name/logo, employee, period, attendance summary, earnings, recovery, net, amount in words (Indian numbering), payment status; Inter font embedded; permission-checked; audit export event. Download from UI.
4. Tests (AT-06): partial payments; overpayment blocked; reversal reconciles with register and unpaid report; double-click on Save does not create two payments (idempotency).
<append reusable phase footer>
```

---

# STAGE G — Dashboard and reports (DASH-01…03, REP-01…04, E-10…E-12, E-24, E-25, E-30)

## P6.1 — Dashboard and Action Inbox
```text
PLANNING for RPC, then UI. Read PRD §4.2. Requirements DASH-01…03.

TASKS
1. `api.dashboard_summary(range, filters)` returns every KPI with value, `as_of`, `is_estimate`, and a drill-down filter descriptor. It MUST call the same private calc functions as payroll (no duplicate logic).
2. UI /: KPI cards (active employees by category, present/absent/unmarked today, attendance completion %, estimated payroll (Estimate badge), outstanding advances, unpaid finalized payroll, upcoming holidays), filters (period, category, employee), "Last refreshed hh:mm IST" + refresh button.
3. Action Inbox (E-10): prioritized list with counts (missing attendance for dates, holiday overrides to review, advances awaiting approval/disbursement, payroll awaiting approval, unpaid payroll) and one-click deep links.
4. Drill-down: clicking a KPI opens the underlying report pre-filtered; the report total must equal the KPI (E-11: show a ✔ Reconciled badge with tooltip of filters).
5. Trend sparklines (E-12) for last 6 months. Hide anything the user lacks permission to see (salary KPIs need salary.view).
6. Tests (AT-07): dashboard totals equal filtered report totals for seeded data.
<append reusable phase footer>
```

## P6.2 — Reporting engine and report screens
```text
PLANNING for RPC. Read PRD §4.7; TRD §8. Requirements REP-01…03.

TASKS
1. `api.report_run(report, filters, page, sort)` for: attendance (individual/consolidated), payroll register, salary payment history, unpaid salary, advance ledger/balance, advance aging, payroll cost by category/absenteeism (E-25). Returns rows + page info + TOTALS OVER THE ENTIRE FILTERED SET + period + generated_at.
2. Filters per REP-03: employee code/name, category, status, department (if enabled), date range, attendance status, payroll/payment status. Whitelist sort columns server-side (no dynamic SQL from client strings).
3. UI /reports hub with report cards; each report page uses the DataTable with sorting, pagination, pinned totals, separated Monthly/Daily categories, earned vs recovered vs payable vs paid columns.
4. Saved filter presets (E-24) stored per user (table `report_presets`, RLS own-rows).
5. Tests: totals correct across pagination; filters combine correctly; permissions enforced per report.
<append reusable phase footer>
```

## P6.3 — Exports (CSV / XLSX / PDF) and command palette
```text
Read TRD §4.3 (formula injection), §9 export-report. Requirement REP-04, E-30.

TASKS
1. Edge Function `export-report`: forwards the caller's JWT to `api.report_run` (so permissions/RLS apply), applies selected filters, includes header (report name, period, generated timestamp IST, filters summary) and totals. Formats: CSV, XLSX (exceljs, styled header, number formats), PDF (pdf-lib, Inter font, paginated, totals).
2. Central `exportSanitize()` prefixes cells starting with = + - @ tab CR; unit tests with malicious samples.
3. Permission `export.run` + AAL2; rate limit 10/hour/user; large exports (> 5,000 rows) async via export_jobs + private Storage + signed URL expiring in 15 min; audit event for every export (who, report, filters, row count).
4. Export buttons on each report; progress and error states.
5. Command palette (Ctrl/⌘K): search employees by name/code, jump to any screen the user is permitted to see.
6. Tests: unauthorized export denied (AT-01); exported totals equal on-screen totals (AT-07); formula-injection test.
<append reusable phase footer>
```

---

# STAGE H — Hardening, validation and launch (NFR-01…08, AT-01…08)

## P7.1 — Security hardening and settings page (E-28)
```text
PLANNING mode. Read TRD §4, §12.

TASKS
1. Settings page /settings (settings.manage): business profile + logo, weekly off, rounding, holiday-work policy, advance cap, attendance backfill window, MFA policy, departments toggle. Versioned + audited; show history.
2. Automated RLS audit script: lists every table in `app` and fails CI if RLS is disabled/forced-off or if `authenticated`/`anon` has any direct DML grant on sensitive tables.
3. Verify and finalize: CSP header (no inline scripts), HSTS, referrer policy; confirm no service-role key or secrets in the built bundle (CI grep); Sentry PII scrubbing; Supabase auth rate limits; password policy.
4. Dependency scan (OSV), Semgrep, gitleaks in `security.yml`.
5. Produce `docs/security-checklist.md` with evidence (command output / screenshots) for each NFR-02 item.
<append reusable phase footer>
```

## P7.2 — End-to-end acceptance tests and performance
```text
Read SRS §8 acceptance tests (mirrored in the table at the end of this file).

TASKS
1. Seed generator creating 500 employees (mixed categories), 12 months of attendance, advances, payments; sanitized/synthetic data only.
2. Playwright specs AT-01…AT-07 exactly as the traceability table; use two browser contexts for AT-02; include axe a11y assertions on login, dashboard, attendance grid, payroll.
3. Performance run: routine screens p95 ≤ 2 s with the 500-employee dataset; 5 concurrent users; concurrent finalize/payment race tests. Record results in `docs/perf-report.md`; fix slow queries with indexes/EXPLAIN notes.
4. Fix any defects found within this phase.
<append reusable phase footer>
```

## P7.3 — Backups, monitoring, runbooks, UAT pack, go-live
```text
Read TRD §12; PRD §9. Requirements NFR-03, NFR-04, NFR-07, AT-08.

TASKS
1. `backup.yml`: nightly encrypted pg_dump (age) to off-host storage; failure alerts; retention policy; restore script.
2. Perform a restore drill into a scratch Supabase project; document duration vs RTO 8 h and data loss vs RPO 24 h in `docs/runbooks/restore-drill.md`.
3. `/health` Edge Function; uptime monitor instructions; Sentry alert rules; System health page (E-29) showing last backup, last logins, failed-login spikes, pending exports.
4. Docs: administrator guide, user guide (operator + approver), incident runbook, access-review checklist, data retention/disposal, deployment & rollback runbook, ER diagram (Mermaid) and permission matrix export, calculation test cases (signed by owner).
5. UAT pack: scripted scenarios for the owner using staging with sanitized data; go-live checklist (HTTPS/domain, production secrets, MFA enrolled for privileged users, first Owner created, backups verified, hosting plan confirmed, owner sign-off on D-01…D-14).
6. Production deploy via manual-approval workflow; smoke test; tag `v1.0.0`.

ACCEPTANCE: AT-08 satisfied; owner signs the PRD and UAT sheet.
<append reusable phase footer>
```

---

# STAGE I — Optional enhancements (after v1.0)

| Phase | Prompt summary |
|-------|----------------|
| P8.1 Documents & timeline (E-05, E-06, E-13) | Document vault with signed URLs, emergency/bank reference (encrypted, masked), employee timeline feed from audit + domain events |
| P8.2 Exit & final settlement (E-09) | Exit workflow: sets exit date, computes earned-to-date, outstanding advances, net payable/receivable; settlement PDF |
| P8.3 Leave & overtime (E-02, E-03) | New statuses and policy settings, leave balances, overtime hours with multiplier; update calc engine **with new golden tests first** |
| P8.4 Scheduled reports & notifications (E-26, E-32) | Monthly register email to owner; in-app notifications for approvals |
| P8.5 PWA (E-31) | Installable shell, icons, update prompt (still online-only) |
| P8.6 Statutory deductions | Only after legal review: use `payroll_item_lines` for PF/ESI/PT with effective-dated rule tables and golden tests |

---

# Appendix A — Acceptance traceability (SRS AT → phases)

| SRS test | Phases that deliver and verify it |
|----------|-----------------------------------|
| AT-01 Unauthorized cannot access salary via UI/API/export; deactivated loses access | P1.1, P1.2, P1.3, P6.3, P7.2 |
| AT-02 Two devices consistent; conflicts rejected; duplicates blocked | P3.2, P3.3, P7.2 |
| AT-03 Thursday warning; cancel saves nothing; confirm audited | P3.2, P3.3, P7.2 |
| AT-04 Calculations match approved examples incl. joins/leavers/rate change/missing/holiday | P5.1, P5.2 |
| AT-05 Advances recover once; excess policy; no duplicate finalization | P4.1, P5.3 |
| AT-06 Finalized protected; payments/reversals reconcile; historical rates unchanged | P5.3, P5.5 |
| AT-07 Dashboard and exports reconcile; audit shows actor, changes, logins | P1.4, P6.1, P6.3 |
| AT-08 HTTPS, permissions, backup restore, load, UAT | P7.1, P7.2, P7.3 |

# Appendix B — Prompt-engineering tips for Antigravity
- **Keep context small:** point the agent to specific PRD/TRD sections (as the prompts do) rather than pasting the whole documents.
- **Tests first for money:** for any calculation change, add or update golden cases before code.
- **Ask for the plan, then critique it:** "List every file you will create/modify and why. Flag anything outside the phase." Approve only after trimming.
- **Use the browser agent for UI proof:** "Open /attendance/daily at 360px and 1440px, perform the keyboard flow, attach screenshots."
- **Bug fix template:** *"Bug: {steps}. Expected {x}, got {y}. Find root cause, write a failing test, then fix. Do not refactor unrelated code."*
- **Security review prompt (run at the end of Stage B, D, F):** *"Act as a security reviewer. Enumerate every table, RPC and Edge Function added in this stage; for each, state who can call it, what RLS/permission check applies, and any way a lower-privileged user could read or change salary data. Report gaps; do not fix yet."*
- **Reset prompt if the agent drifts:** see §0 item 8.
