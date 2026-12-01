# Security Verification Checklist (NFR-02, P7.1)

| Control                             | Implementation                                                                                | Evidence                                      |
| :---------------------------------- | :-------------------------------------------------------------------------------------------- | :-------------------------------------------- |
| Public sign-up disabled             | `supabase/config.toml` `enable_signup = false`; `/login` has no signup                        | `e2e/auth.spec.ts`                            |
| Minimum password 12 chars           | `config.toml` + `ResetPasswordPage` Zod schema                                                | `src/features/auth/auth.test.tsx`             |
| MFA (TOTP AAL2) for privileged RPCs | `private.require_aal2()` inside `set_user_*`, `audit_*`, `finalize_payroll`, `reopen_payroll` | `20261129101000_access_control_and_audit.sql` |
| ENABLE + FORCE RLS everywhere       | All `app.*` and `private.*` tables                                                            | `supabase/tests/0008_rls_audit.test.sql`      |
| No service-role key in client       | `src/` and `dist/` scanned in CI (`ci.yml`)                                                   | `0` hits in `src/`                            |
| CSP & security headers              | `vercel.json` CSP, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`                   | `vercel.json`                                 |
| No `dangerouslySetInnerHTML`        | Enforced via ESLint `no-restricted-syntax`                                                    | `eslint.config.js`                            |
| CSV formula injection protection    | `exportSanitize()` + `export-report` Edge Function                                            | `src/lib/csv.test.ts`                         |
| Append-only audit log               | `trg_audit_events_immutable` + redaction allow-list                                           | `supabase/tests/0002_access_control.test.sql` |
