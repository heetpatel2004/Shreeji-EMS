export type AdvanceStatus = 'requested' | 'approved' | 'disbursed' | 'rejected' | 'reversed';
export type PaymentMethod = 'cash' | 'bank' | 'upi';

export interface AdvanceLedgerRow {
  id: string;
  reference: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  amount: string;
  recovered: string;
  outstanding: string;
  requested_on: string;
  disbursed_on: string | null;
  method: PaymentMethod;
  disbursement_ref: string;
  status: AdvanceStatus;
  notes: string;
  age_days: number;
  row_version: number;
}

export interface AdvanceLedgerResponse {
  rows: AdvanceLedgerRow[];
  total: number;
  page: number;
  page_size: number;
  totals: {
    original: string;
    recovered: string;
    outstanding: string;
    bucket_0_30: string;
    bucket_31_60: string;
    bucket_61_90: string;
    bucket_90_plus: string;
  };
}
