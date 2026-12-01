# Backup Restore Drill Runbook (NFR-03, P7.3)

- **Target RPO:** 24 hours (daily Supabase Pro backup + nightly `backup.yml` encrypted `pg_dump`).
- **Target RTO:** 8 hours.

## Quarterly Restore Procedure (Scratch Project)

1. Decrypt the latest off-host dump:
   ```bash
   age -d -i backup_private_key.txt -o restore.dump shreeji_ems_YYYYMMDD_HHMMSSZ.dump.age
   ```
2. Restore into a dedicated scratch Supabase project:
   ```bash
   pg_restore --no-owner --no-acl --clean --if-exists -d "$SCRATCH_DATABASE_URL" restore.dump
   ```
3. Verify row counts, `0008_rls_audit.test.sql`, and `api.me()` / `api.payroll_register()`.
4. Record drill date, dump timestamp, restore duration, and sign-off in this file.
