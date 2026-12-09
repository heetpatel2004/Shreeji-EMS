# EMS — Product Requirements Document (PRD)

**Product:** Employee Management System (EMS) — attendance, advances, payroll, reporting
**Source:** SRS v2.0 (Revised architecture) + efficiency enhancements recommended in this document
**Document status:** Draft for owner approval · **Build tool:** Google Antigravity
**Companion docs:** `02_TRD.md` (technical design) · `03_MICROPHASES.md` (agent prompts)

> **How to read this document.** Requirement IDs (AUTH-01, PAY-02 …) are copied from the SRS and are the source of truth. New IDs prefixed `E-` are *recommended enhancements* that are not in the SRS. Anything marked **[DECISION]** needs the owner's confirmation; a recommended default is given so the build is never blocked.

---

## 1. Product overview

### 1.1 Vision
One secure, browser-based system where the business owner and a small operations team record daily attendance, track salary advances, run monthly payroll, and produce reports — from any device — with a single authoritative dataset, full audit trail, and no spreadsheet reconciliation.

### 1.2 Problem
Attendance, advances and salary are typically kept in notebooks or spreadsheets. This causes: missed attendance, disputes over advances, calculation mistakes, no audit trail, and dependence on one computer or person.

### 1.3 Goals
| # | Goal | Measure of success |
|---|------|--------------------|
| G1 | Daily attendance for all employees in under 2 minutes | Bulk entry of 100 employees ≤ 120 s |
| G2 | Payroll that is correct, repeatable and explainable | 100% match to approved calculation test cases (AT-04) |
| G3 | Advances never double-recovered or lost | Ledger always reconciles (AT-05) |
| G4 | Money-affecting actions are controlled and auditable | Every sensitive action has actor, time, reason (AUD-01) |
| G5 | Works from anywhere, secure by default | HTTPS, deny-by-default RBAC, rate-limited authentication, audit trail |
| G6 | Month-end close in under 30 minutes | Draft → Finalized for full headcount ≤ 30 min of operator time |

### 1.4 Non-goals (initial scope, per SRS §1.1)
Statutory deductions (PF/ESI/tax/PT), automated bank transfers, biometric devices, recruitment, employee self-service, offline mode. The data model is designed so statutory deductions can be added later **without rewrites** (see TRD §6.4 `payroll_item_lines`).

---

## 2. Users and roles

Team size ≈ 5 users, 1–5 sessions/day. Roles are *bundles of permissions*; sensitive privileges are independently assignable (SRS "Permission boundaries").

| Role | Who | Default permissions |
|------|-----|---------------------|
| **Owner/Admin** | Business owner | Everything, including user management, audit view, settings |
| **HR/Attendance Operator** | Office staff | Employees, attendance, advances, prepare payroll (Draft → Reviewed), record payments *only if granted* |
| **Payroll Approver** *(recommended split of Owner/Admin)* | Owner or trusted manager | Finalize/reopen payroll |
| **Viewer/Auditor** | Accountant / partner | Read-only reports; audit view *only if granted* |

**Separately assignable privileges:** `payroll.approve`, `payment.record`, `export.run`, `audit.view`, `salary.view`. A user can never change their own role or privileges (AUTH-03).

> Note: SRS AUTH-04 has an unclosed parenthesis (the text cuts off after "payroll"). The table above resolves it; confirm.

---

## 3. SRS review — findings and recommended resolutions

I reviewed the whole SRS. It is strong on integrity (ledgers, immutability, audit). The items below are gaps, ambiguities or risks that would cause rework if left open.

| # | Finding | Recommended resolution |
|---|---------|------------------------|
| F1 | **Two identifiers.** EMP-01 says Employee ID is permanent; REP-03 filters by "employee code". | Internal immutable UUID + human-readable immutable `employee_code` (`EMP-0001`). Never reused. |
| F2 | **Monthly formula edge cases** (mid-month join/exit, mid-month rate change, holiday work) are "require explicit rules". | Segment-based calculation, defined in §6. Rule set stored in versioned settings and snapshotted into each payroll item. |
| F3 | **Unmarked days** handled differently in PAY-03 (not payable) vs ATT-02 (missing ≠ absent). | Finalization is **blocked** while unmarked scheduled days exist. Authorized user may force-resolve as *unpaid* with a reason (audited). |
| F4 | **Leave / overtime** undefined; statuses are only Present/Absent/Half-day/Unmarked. | MVP keeps the four statuses. Add *Paid Leave / Unpaid Leave* as enhancement E-02 and overtime as E-03 (both off by default). |
| F5 | **Advance approval vs disbursement.** ADV-01 lists "approval status" but only "confirmed disbursements create recoverable balances". | Advance states: `Requested → Approved → Disbursed (confirmed) → Closed`, plus `Rejected`/`Reversed`. Only `Disbursed` creates balance. |
| F6 | **Recovery priority & installments** unspecified (ADV-03). | Oldest advance first (FIFO). Optional per-employee installment amount (E-07). Recovery capped at gross; excess carries forward. |
| F7 | **Secure cookies + CSRF** (NFR-02) vs Supabase SPA model that uses bearer tokens. | CSRF is not applicable to bearer-token APIs; mitigate via strict CSP, short-lived JWT, refresh rotation, no `dangerouslySetInnerHTML`. **[DECISION]** accept this interpretation. |
| F8 | **Hosting eligibility.** Vercel Hobby plan is non-commercial; Supabase Free pauses inactive projects and has no managed backups. | Budget for Vercel Pro and Supabase Pro (daily backups) + independent off-host nightly dump. **[DECISION]** budget. |
| F9 | **Dashboard "estimated payroll"** can drift from payroll engine. | One calculation function used by dashboard, draft preview and finalization (DASH-03 reconciliation). |
| F10 | **Departing employee** treatment of outstanding advances is open (ADV-03). | Final-settlement view (E-09): shows earned, advances outstanding, net; outstanding beyond earned stays as receivable and is flagged. |
| F11 | **Payroll rounding** unspecified. | Round each payroll item's gross to 2 decimals, half-up, once, at the end of calculation (never per day). Configurable, snapshotted. |
| F12 | **Branches/departments** "if used". | Optional `department` field, hidden unless enabled in settings. Single business entity assumed. |
| F13 | **Headcount unknown.** | Design and test for 500 employees; UI paginated; works equally well for 20. |
| F14 | **Payslip legal content** and retention rules vary by state. | Payslip template is configurable; confirm content and retention with a local professional (NFR-07). |

### 3.1 Decision log (all **[DECISION]** items with defaults)
| ID | Decision | Recommended default (used in build) |
|----|----------|-------------------------------------|
| D-01 | Monthly salary divisor | Scheduled working days in the *full* month (excludes Thursdays + approved holidays) — as SRS PAY-02 |
| D-02 | Paid holiday policy | Holidays are unpaid-neutral for monthly staff (excluded from denominator → full salary for full attendance); daily-wage staff not paid on holidays unless they work |
| D-03 | Half-day | Counts as 0.5 payable day (SRS ATT-01) |
| D-04 | Holiday-work pay | Monthly: recorded, no extra pay. Daily wage: paid at 1× daily rate for the day worked (0.5× if half-day). Confirm. |
| D-05 | Daily-wage settlement | Monthly settlement; accrual visible daily |
| D-06 | Advance approval | Operator requests, Approver approves; owner may self-approve |
| D-07 | Carry-forward | Excess advance carries to next period; never negative salary |
| D-08 | Payroll cutoff / backdating | Attendance editable for current + previous period; older needs reopen |
| D-09 | Rounding | Half-up, 2 decimals, once per payroll item |
| D-10 | Approval separation | Operator prepares/reviews; Approver finalizes; recorder of payment ≠ finalizer is *recommended, not enforced* (toggle in settings) |
| D-11 | Retention | Financial and employee records retained ≥ 8 years (confirm legally) |
| D-12 | Availability/RPO/RTO | 99.5% / 24 h / 8 h (SRS proposals) |
| D-13 | Hosting budget | Vercel Pro + Supabase Pro |
| D-14 | Weekly off | Thursday, effective-dated so it can change in future without altering history |

---

## 4. Feature catalogue

Priority: **P0** = must ship in v1.0 (SRS mandatory) · **P1** = high-value, ship in v1.0 if time allows, else v1.1 · **P2** = later.

### 4.1 Access control (SRS §2)
| ID | Feature | Pri |
|----|---------|-----|
| AUTH-01 | Admin-issued User ID + password accounts (no public sign-up, no email required), login/logout, Admin password reset, activate/deactivate, session revocation | P0 |
| AUTH-02 | Server-side RBAC on every operation; deny by default | P0 |
| AUTH-03 | User/permission admin; role-change + login logging; last login (TOTP MFA retired per owner decision) | P0 |
| AUTH-04 | Roles per §2 | P0 |
| E-01 | **Permission matrix screen** — see exactly who can do what; change with confirmation and reason | P0 |

### 4.2 Dashboard (SRS §2)
| ID | Feature | Pri |
|----|---------|-----|
| DASH-01 | KPIs: active employees by category, present/absent/unmarked, upcoming holidays, attendance completion, estimated payroll, outstanding advances, unpaid finalized payroll | P0 |
| DASH-02 | Period/category/employee filters, drill-down, *Estimate* vs *Final* badges, last-refresh time | P0 |
| DASH-03 | Alerts: missing attendance, holiday overrides, unresolved advances, payroll awaiting approval; totals reconcile with reports | P0 |
| E-10 | **Action Inbox** — a single prioritized "what needs me today" list (missing attendance, approvals pending, unpaid payroll), each with a one-click jump to the fix | P0 |
| E-11 | **Reconcile badge** on every dashboard number (✔ matches report) with hover to show the source query/filters | P1 |
| E-12 | Trend sparklines: attendance %, payroll cost, advances outstanding (last 6 months) | P1 |

### 4.3 Employees (SRS §3)
| ID | Feature | Pri |
|----|---------|-----|
| EMP-01…04 | Profiles with photo, permanent ID, category, effective-dated rates, history, no hard-delete, detail view | P0 |
| E-04 | **CSV import wizard** with dry-run validation, error report, and rollback — essential for onboarding existing staff | P0 |
| E-05 | **Document vault** (private storage): ID proof, joining letter, with type/size validation and signed URLs | P1 |
| E-06 | Emergency contact, bank/UPI reference (for payment recording; encrypted at rest, masked in UI, `salary.view` required) | P1 |
| E-09 | **Exit & final-settlement view** — one screen for a departing employee: earned to date, advances outstanding, net payable/receivable | P1 |
| E-13 | Employee timeline — chronological feed of joins, rate changes, advances, payments, attendance corrections | P1 |

### 4.4 Attendance & calendar (SRS §3–4)
| ID | Feature | Pri |
|----|---------|-----|
| ATT-01…05 | Individual + bulk entry, one record per day, corrections with reason, views by day/week/month/quarter/year/custom, conflict detection | P0 |
| CAL-01…03 | Thursday weekly off, dated holidays, holiday-attendance warning + audited override, calendar versioning | P0 |
| E-14 | **Keyboard-first daily grid** — P / A / H / U keys, arrow navigation, "Mark all Present then fix exceptions", "Copy previous working day" | P0 |
| E-15 | **Mobile attendance roster** — large tap targets, sticky progress bar ("62 of 80 marked") | P0 |
| E-16 | **Month heat-map** per employee (colour-coded days) on the detail page | P1 |
| E-02 | Paid Leave / Unpaid Leave statuses with annual leave balance (off by default) | P2 |
| E-03 | Overtime hours with approved multiplier (off by default) | P2 |

### 4.5 Advances (SRS §5)
| ID | Feature | Pri |
|----|---------|-----|
| ADV-01…04 | Multiple advances, ledger, recovery allocation, reversal with reason | P0 |
| E-07 | **Installment plan** — recover a fixed amount per month (e.g. ₹2,000) instead of all at once | P1 |
| E-08 | **Advance guard-rails** — configurable cap (e.g. ≤ 1 month's salary); warning when an employee already has an open balance | P1 |
| E-17 | **Advance aging** report: balances by age bucket (0–30, 31–60, 61–90, 90+) | P1 |

### 4.6 Payroll & payments (SRS §4–5)
| ID | Feature | Pri |
|----|---------|-----|
| PAY-01…10 | Calculation per category, draft → reviewed → finalized → paid lifecycle, snapshots, atomic recovery posting, unique per employee/period, separate payments, reversal/reopen, salary history | P0 |
| E-18 | **Pre-flight checklist** before generating a draft: missing attendance, rate gaps, unresolved advances, holiday overrides — each linked to the fix | P0 |
| E-19 | **Calculation breakdown drawer** — for any employee, shows every date counted, rate used, formula, rounding, recovery. Explains "why this amount" in one click | P0 |
| E-20 | **Variance vs last month** column, with highlights for changes > 20% | P1 |
| E-21 | **Bulk payment recording** — mark many employees paid in one action with the same date/method (individual references optional) | P1 |
| E-22 | **Period-close checklist** — guided steps and a read-only "locked" banner after finalization | P1 |
| E-23 | Branded **payslip PDF** with business name/logo, amount in words, period, breakdown | P0 |

### 4.7 Reports & exports (SRS §6)
| ID | Feature | Pri |
|----|---------|-----|
| REP-01…04 | Attendance, payroll register, payslips, payment history, unpaid salary, advance ledger; filters, sorting, pagination, full-dataset totals; PDF/XLSX/CSV with permission checks and formula-injection protection | P0 |
| E-24 | **Saved filter presets** ("Daily wage – last month – unpaid") | P1 |
| E-25 | Payroll cost by category and absenteeism trend reports | P1 |
| E-26 | Scheduled report emails (monthly register to owner) | P2 |

### 4.8 Audit, admin & operations (SRS §6–7)
| ID | Feature | Pri |
|----|---------|-----|
| AUD-01/02 | Append-only audit events; created/modified-by stamps; last login | P0 |
| E-27 | **Audit explorer** with before/after diff viewer, filter by actor/entity/action/date | P0 |
| E-28 | **Settings page** — business profile, weekly off, rounding, holiday-work policy, advance cap, attendance backfill window (all versioned and audited) | P0 |
| E-29 | **System health page** — last backup status, last successful login, failed-login spikes, pending exports | P1 |
| E-30 | **Command palette (Ctrl/⌘ K)** — jump to employee by name/code, open any screen | P1 |
| E-31 | Installable **PWA** shell for phone home-screen (still online-only) | P2 |
| E-32 | In-app notifications for approvals and alerts | P2 |

### 4.9 Top-10 efficiency picks (if you can only choose a few)
1. E-14 keyboard-first attendance grid + "copy previous day"
2. E-10 Action Inbox on the dashboard
3. E-18 payroll pre-flight checklist
4. E-19 calculation breakdown drawer
5. E-04 CSV import wizard
6. E-07 advance installment plan
7. E-21 bulk payment recording
8. E-20 variance vs last month
9. E-27 audit explorer with diff
10. E-30 command palette

---

## 5. Key user flows

**F-A Daily attendance (operator, ~2 min).** Dashboard Action Inbox shows "Attendance for 28 Nov: 0 / 82 marked" → open grid → *Mark all Present* → set exceptions with keys → footer shows counts → *Save*. If the date is a holiday: warning modal → authorized confirm → saved + audited. If another user edited meanwhile: row-level conflict banner with *Reload / Overwrite with reason*.

**F-B Advance.** Operator creates request → approver approves → operator confirms disbursement (date, method, reference) → ledger shows balance → recovered automatically at payroll finalization.

**F-C Month-end payroll.** Pre-flight checklist (E-18) → resolve issues → *Generate draft* (idempotent, re-runnable) → review grid with variance (E-20) and breakdown drawer (E-19) → operator marks *Reviewed* → approver *Finalizes* (locks snapshots, posts recoveries atomically) → record payments (single or bulk) → payslips.

**F-D Correction after finalization.** Approver *Reopens* period with reason → system creates a new revision, reverses recoveries/payments only after confirmation → edit → re-finalize. Prior revision remains viewable.

**F-E Onboarding employees.** Download CSV template → upload → dry-run report → fix → import → each row audited.

---

## 6. Business rules (default policy — **[DECISION]** D-01…D-14)

All calculations use fixed-precision decimals (INR, 2 dp). Money is never floating point.

**Calendar.** Scheduled working day = any date that is not the weekly off (Thursday) and not an approved holiday. Holiday status is a calendar attribute; it never implies presence.

**Attendance factor.** Present = 1.0 · Half-day = 0.5 · Absent = 0 · Unmarked = blocks finalization (F3).

**Monthly salary.**
```
For each rate segment s within the month (a new segment starts when the salary changes
or when employment starts/ends):
    payable_s = Σ attendance factor on scheduled days inside segment s
    gross_s   = monthly_salary_s × payable_s ÷ scheduled_days_in_full_month
gross = round_half_up( Σ gross_s , 2 )
```
Zero scheduled days in the month → block and flag for review.

**Daily wage.**
```
gross = round_half_up( Σ over each date ( attendance factor × daily_rate effective on that date ), 2 )
```
Holiday-work days (with confirmed override) count at factor × rate (D-04). Absent/unmarked earn nothing.

**Net payable.** `net = gross − recovery`. `recovery = min(planned recovery, outstanding advance balance, gross)`; allocated oldest advance first; excess carries forward; never negative.

**Worked examples (must pass as automated tests, AT-04)**
| Case | Inputs | Result |
|------|--------|--------|
| Monthly | ₹26,000; 26 scheduled; 24 payable | Gross ₹24,000 · advance ₹5,000 → Net ₹19,000 |
| Daily | ₹600/day × 20 days | Gross ₹12,000 · advance ₹2,000 → Net ₹10,000 |
| Mid-month join | ₹26,000; joins day 11; 16 of 26 scheduled days fall after join, all present | Gross ₹16,000 |
| Rate change | ₹20,000 for 10 payable days then ₹24,000 for 12 payable days, 26 scheduled | ₹7,692.31 + ₹11,076.92 = ₹18,769.23 |
| Cap | Gross ₹3,000; outstanding ₹5,000 | Recovery ₹3,000 · Net ₹0 · carry-forward ₹2,000 |
| Half-day | Daily ₹500; 10 Present + 4 Half | ₹6,000 |

---

## 7. UX and visual design requirements

### 7.1 Design principles
Calm, minimal, data-first. White space over borders; one accent colour; every number is readable at a glance; financial actions are always confirmed; the next step is always obvious.

### 7.2 Theme — light, minimalist, professional
**Light theme only** (no dark mode in v1.0).

| Token | Value | Use |
|-------|-------|-----|
| `--bg` | `#FAFAF9` | App background |
| `--surface` | `#FFFFFF` | Cards, tables, modals |
| `--surface-subtle` | `#F5F5F4` | Table header, hover, inputs |
| `--border` | `#E7E5E4` | Hairline borders (1 px) |
| `--text` | `#1C1917` | Primary text |
| `--text-muted` | `#78716C` | Secondary text, labels |
| `--accent` | `#1D4ED8` | Primary buttons, links, focus ring |
| `--accent-hover` | `#1E40AF` | Hover/pressed |
| `--accent-soft` | `#EFF4FF` | Selected rows, soft badges |
| `--success` / soft | `#15803D` / `#F0FDF4` | Present, Paid, Finalized |
| `--warning` / soft | `#B45309` / `#FFFBEB` | Half-day, Estimate, Reviewed |
| `--danger` / soft | `#B91C1C` / `#FEF2F2` | Absent, Overdue, destructive |
| `--neutral-status` | `#78716C` / `#F5F5F4` | Unmarked, Draft, Holiday |

Contrast: all text/background pairs ≥ WCAG AA (4.5:1). Never rely on colour alone — status badges carry text and an icon.

### 7.3 Typography
| Role | Font | Notes |
|------|------|-------|
| UI & headings | **Inter** (variable) | Weights 400/500/600 only; headings 600, tight tracking (−0.01em) |
| Numbers & money | Inter with `font-variant-numeric: tabular-nums` | Right-aligned columns; ₹ with Indian grouping `₹12,34,567.00` |
| IDs, references, code | **JetBrains Mono** | Employee code, advance refs, audit IDs |

Scale (px): 12 caption · 13 table · 14 body · 16 emphasized · 20 section title · 24 page title · 32 KPI figure. Line-height 1.5 body, 1.25 headings. Fonts self-hosted (no third-party font request).

### 7.4 Layout and components
- **App shell:** 240 px left sidebar (collapsible; bottom tab bar on mobile), top bar with global search (Ctrl K), user menu. Content max-width 1280 px.
- **Radius** 8 px cards/inputs, 6 px badges. **Elevation:** none except modals/popovers (single soft shadow). **Spacing:** 4-px grid.
- **Tables:** sticky header, 40 px rows, zebra off, hover highlight, right-aligned numerics, totals row pinned, server-side pagination.
- **Forms:** labels above inputs, inline validation, helper text, destructive/financial confirmations require typed or explicit confirmation with the amount shown.
- **Empty states** have an action; **loading** uses skeletons, not spinners.
- **Icons:** Lucide, 16/20 px, 1.5 stroke.
- **Motion:** 120–180 ms ease-out, respects `prefers-reduced-motion`.
- **Responsive:** desktop-first for reporting; attendance and dashboard fully usable at 360 px.
- **Accessibility (NFR-08):** labels on all inputs, full keyboard navigation, visible focus ring, readable errors, ARIA live regions for toasts.

### 7.5 Screen inventory
Login · Forgot/Reset password · Dashboard · Employees (list, create/edit, detail with tabs: Overview, Employment & rates, Attendance, Advances, Payroll, Documents, Timeline) · Attendance (Daily grid, Calendar/period views) · Holiday calendar · Advances (list, ledger, detail) · Payroll (periods, draft grid, breakdown drawer, finalize, payments) · Reports hub · Users & Roles (matrix) · Audit explorer · Settings · System health · Import wizard.

---

## 8. Non-functional requirements (summary of SRS §7)
HTTPS, responsive, modern browsers (NFR-01) · strong auth/secrets/rate-limits/encryption (NFR-02) · encrypted daily backups with restore test, RPO 24 h, RTO 8 h (NFR-03) · 99.5% availability with monitoring (NFR-04) · ~5 users; 500-employee test dataset; p95 ≤ 2 s on routine screens (NFR-05) · CI/CD, reviewed migrations, scanning (NFR-06) · retention and sanitized non-prod data (NFR-07) · accessibility and confirmations (NFR-08). Details in the TRD.

## 9. Release plan
| Release | Contents |
|---------|----------|
| **v0.x internal** | Phases 0–3 (foundation, access, employees, calendar & attendance) |
| **v1.0 launch** | Phases 4–7 (advances, payroll, dashboard, reports, hardening, UAT) with all P0 and chosen P1 items |
| **v1.1** | Remaining P1 (documents, timeline, saved filters, health page, command palette) |
| **v2** | Leave, overtime, scheduled reports, PWA, notifications, statutory deductions (after legal review) |

## 10. Risks
| Risk | Impact | Mitigation |
|------|--------|-----------|
| Business rules unapproved | Rework in payroll | Defaults in §3.1; rules in versioned settings; calc test cases signed off |
| Payroll math errors | Financial loss, disputes | Single SQL calculation function, golden tests, breakdown drawer |
| RLS misconfiguration | Data leak | Deny-by-default, automated RLS test suite in CI, no service key in browser |
| Concurrent edits | Silent overwrites | Row versioning + conflict UI |
| Hosting plan ineligible/unbacked | Outage, data loss | Paid plans, independent off-host backup, restore drill |
| AI-agent drift | Inconsistent code | Rules file, small phases, human review gate each phase |

## 11. Acceptance traceability
AT-01…AT-08 from the SRS map to phases in `03_MICROPHASES.md` (see the traceability table at the end of that file). Client approval and UAT sign-off are required before production release.

**Owner approval:** ______________  **Date:** ____________
