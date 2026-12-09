export interface MeResponse {
  id: string;
  login_id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  role_id: string;
  role_name: string;
  role_display_name: string;
  permissions: string[];
  mfa_required: boolean;
  mfa_enrolled: boolean;
  aal: string;
  last_login_at: string | null;
}

export interface ManagedUser {
  id: string;
  login_id: string;
  email: string;
  display_name: string;
  role_id: string;
  role_name: string;
  role_display_name: string;
  is_active: boolean;
  mfa_required: boolean;
  mfa_enrolled: boolean;
  last_login_at: string | null;
  row_version: number;
  extra_permissions: string[];
}

export interface RoleSummary {
  id: string;
  name: string;
  display_name: string;
  description: string;
  is_system: boolean;
}

export interface PermissionMeta {
  key: string;
  module: string;
  description: string;
}

export interface RolesMatrixResponse {
  roles: RoleSummary[];
  permissions: PermissionMeta[];
  role_permissions: Array<{ role_id: string; permission_key: string }>;
}

export interface AuditEventItem {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
}

export interface AuditDiffResponse extends AuditEventItem {
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  ip: string | null;
  request_id: string | null;
}
