-- Allow deleting users from auth.users (Supabase Auth Dashboard / admin rollback)
-- by replacing ON DELETE RESTRICT with CASCADE/SET NULL on auth/profile links
-- while preserving append-only audit logs and financial/employee records.

ALTER TABLE app.user_permissions
  DROP CONSTRAINT user_permissions_user_id_fkey,
  ADD CONSTRAINT user_permissions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES app.profiles(id) ON DELETE CASCADE,
  DROP CONSTRAINT user_permissions_granted_by_fkey,
  ADD CONSTRAINT user_permissions_granted_by_fkey
    FOREIGN KEY (granted_by) REFERENCES app.profiles(id) ON DELETE SET NULL;

ALTER TABLE app.report_presets
  DROP CONSTRAINT report_presets_user_id_fkey,
  ADD CONSTRAINT report_presets_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES app.profiles(id) ON DELETE CASCADE;

ALTER TABLE app.export_jobs
  ALTER COLUMN requested_by DROP NOT NULL,
  DROP CONSTRAINT export_jobs_requested_by_fkey,
  ADD CONSTRAINT export_jobs_requested_by_fkey
    FOREIGN KEY (requested_by) REFERENCES app.profiles(id) ON DELETE SET NULL;

ALTER TABLE app.profiles
  DROP CONSTRAINT profiles_id_fkey,
  ADD CONSTRAINT profiles_id_fkey
    FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION private.audit_profile_deleted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO app.audit_events (
    actor_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    before_data,
    reason
  )
  VALUES (
    auth.uid(),
    COALESCE(
      (SELECT p.display_name FROM app.profiles p WHERE p.id = auth.uid()),
      'supabase_auth'
    ),
    'user.deleted',
    'profile',
    OLD.id::text,
    jsonb_build_object(
      'email', OLD.email,
      'display_name', OLD.display_name,
      'role_id', OLD.role_id,
      'is_active', OLD.is_active
    ),
    'Auth user removed'
  );
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS trg_profiles_audit_deleted ON app.profiles;
CREATE TRIGGER trg_profiles_audit_deleted
AFTER DELETE ON app.profiles
FOR EACH ROW
EXECUTE FUNCTION private.audit_profile_deleted();
