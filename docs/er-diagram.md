# Shreeji EMS — Entity Relationship Diagram

```mermaid
erDiagram
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : mapped
  roles ||--o{ profiles : assigned
  profiles ||--o{ user_permissions : extra_grants
  permissions ||--o{ user_permissions : granted

  departments ||--o{ employees : groups
  employees ||--|| employee_private : sensitive
  employees ||--o{ employee_compensation : rate_segments
  employees ||--o{ employee_documents : vault
  employees ||--o{ attendance : daily_marks
  employees ||--o{ advances : receives
  employees ||--o| advance_plans : installment_plan
  employees ||--o{ payroll_items : included_in

  calendar_versions ||--o{ payroll_periods : frozen_into
  payroll_periods ||--o{ payroll_items : contains
  payroll_items ||--o{ payroll_item_revisions : revisions
  payroll_item_revisions ||--o{ payroll_item_lines : lines
  payroll_items ||--o{ advance_recoveries : posts
  advances ||--o{ advance_recoveries : recovered_by
  payroll_items ||--o{ salary_payments : paid_by
```
