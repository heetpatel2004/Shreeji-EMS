export type EmployeeStatus = 'active' | 'inactive' | 'departed';
export type CompensationCategory = 'monthly' | 'daily';

export interface EmployeeListRow {
  id: string;
  employee_code: string;
  full_name: string;
  phone: string;
  email: string;
  village: string;
  photo_path: string | null;
  joining_date: string;
  exit_date: string | null;
  status: EmployeeStatus;
  category: CompensationCategory | null;
  current_rate: string | null;
  row_version: number;
}

export interface EmployeesSearchResponse {
  rows: EmployeeListRow[];
  total: number;
  page: number;
  page_size: number;
}

export interface CompensationSegment {
  id: string;
  category: CompensationCategory;
  monthly_salary: string | null;
  daily_rate: string | null;
  effective_from: string;
  effective_to: string | null;
  reason: string;
}

export interface EmployeeDetailResponse {
  employee: {
    id: string;
    employee_code: string;
    full_name: string;
    phone: string;
    email: string;
    village: string;
    address: string;
    photo_path: string | null;
    joining_date: string;
    exit_date: string | null;
    status: EmployeeStatus;
    created_at: string;
    updated_at: string;
    row_version: number;
  };
  compensation: CompensationSegment[];
  private: {
    emergency_contact: string;
    bank_ref_masked: string;
    id_proof_type: string;
  } | null;
}
