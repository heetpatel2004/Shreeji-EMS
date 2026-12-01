# Incident Response Runbook (NFR-04)

1. **Detection:** Alerts trigger from `/health` Edge Function uptime ping, Sentry error spikes, or `auth-events` failed-login spikes.
2. **Triage:** Check `app.audit_events` via `/audit` (requires `audit.view` + AAL2), Supabase Auth logs, and Edge Function logs.
3. **Containment:** For compromised user accounts, deactivate immediately via `/users/:id` (`admin-user-ops` executes global session revocation). Rotate compromised secrets in Supabase/Vercel/GitHub immediately.
4. **Recovery & Post-Mortem:** Restore from Supabase daily backups or off-host encrypted `pg_dump` if data corruption occurred; record root cause and preventive actions.
