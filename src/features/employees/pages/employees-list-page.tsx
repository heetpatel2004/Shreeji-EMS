import { Plus, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  PageHeader,
  PermissionGate,
  Select,
  type DataTableColumn,
} from '@/components/ui';
import { useAuth } from '@/features/auth';
import type { EmployeeListRow, EmployeesSearchResponse } from '@/features/employees/types';
import { callApiRpc } from '@/lib/api-rpc';
import { formatDate, formatINR } from '@/lib/format';

export function EmployeesListPage() {
  const navigate = useNavigate();
  const { hasPerm } = useAuth();
  const canSalary = hasPerm('salary.view');

  const [rawSearch, setRawSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(rawSearch);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [rawSearch]);

  const query = useQuery({
    queryKey: [
      'employees',
      { q: debouncedQ, status: statusFilter, category: categoryFilter, page },
    ],
    queryFn: () =>
      callApiRpc<EmployeesSearchResponse>('employees_search', {
        p_q: debouncedQ,
        p_filters: { status: statusFilter, category: categoryFilter },
        p_page: page,
        p_page_size: 25,
      }),
  });

  const columns: readonly DataTableColumn<EmployeeListRow>[] = [
    {
      key: 'code',
      header: 'Code',
      align: 'center',
      cell: (row) => (
        <span className="font-mono text-[12px] text-text-muted">{row.employee_code}</span>
      ),
    },
    {
      key: 'name',
      header: 'Employee',
      align: 'center',
      cell: (row) => (
        <div className="flex flex-col items-center">
          <span className="font-medium text-text">{row.full_name}</span>
          {row.phone || row.village ? (
            <span className="text-[12px] text-text-muted">
              {[row.phone, row.village].filter(Boolean).join(' · ')}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      align: 'center',
      cell: (row) => (
        <Badge tone={row.category === 'monthly' ? 'accent' : 'neutral'}>
          {row.category === 'monthly' ? 'Monthly' : row.category === 'daily' ? 'Daily wage' : '—'}
        </Badge>
      ),
    },
    ...(canSalary
      ? [
          {
            key: 'rate',
            header: 'Current Rate',
            align: 'center' as const,
            cell: (row: EmployeeListRow) =>
              row.current_rate ? (
                <span className="num font-medium">{formatINR(row.current_rate)}</span>
              ) : (
                '—'
              ),
          },
        ]
      : []),
    {
      key: 'joining_date',
      header: 'Joined',
      align: 'center',
      cell: (row) => formatDate(row.joining_date),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      cell: (row) => (
        <Badge
          tone={
            row.status === 'active' ? 'success' : row.status === 'departed' ? 'warning' : 'danger'
          }
        >
          {row.status}
        </Badge>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Workforce Directory"
        title="Employees"
        description="Permanent employee directory, rate segments, and onboarding."
        actions={
          <PermissionGate permission="employees.write">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Link to="/employees/import" className="flex-1 sm:flex-none">
                <Button variant="secondary" className="w-full sm:w-auto">
                  <Upload className="h-4 w-4" strokeWidth={1.5} />
                  Import CSV
                </Button>
              </Link>
              <Link to="/employees/new" className="flex-1 sm:flex-none">
                <Button variant="primary" className="w-full sm:w-auto">
                  <Plus className="h-4 w-4" strokeWidth={1.5} />
                  New Employee
                </Button>
              </Link>
            </div>
          </PermissionGate>
        }
      />

      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            aria-label="Search employees"
            placeholder="Search name, EMP code, phone, or village…"
            value={rawSearch}
            onChange={(e) => setRawSearch(e.target.value)}
          />
          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            placeholder="All categories"
            options={[
              { value: 'monthly', label: 'Monthly Salary' },
              { value: 'daily', label: 'Daily Wage' },
            ]}
          />
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            placeholder="All statuses"
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
              { value: 'departed', label: 'Departed' },
            ]}
          />
        </div>
      </Card>

      <DataTable
        columns={columns}
        rows={query.data?.rows ?? []}
        getRowKey={(row) => row.id}
        isLoading={query.isLoading}
        emptyMessage="No employees found."
        onRowClick={(row) => void navigate(`/employees/${row.id}`)}
        renderMobileCard={(row) => (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-semibold text-text">
                    {row.full_name}
                  </span>
                </div>
                <div className="font-mono text-[12px] text-accent">{row.employee_code}</div>
              </div>
              <Badge
                tone={
                  row.status === 'active'
                    ? 'success'
                    : row.status === 'departed'
                      ? 'warning'
                      : 'danger'
                }
              >
                {row.status}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-text-muted">
              <div className="flex items-center gap-2">
                <Badge tone={row.category === 'monthly' ? 'accent' : 'neutral'}>
                  {row.category === 'monthly'
                    ? 'Monthly'
                    : row.category === 'daily'
                      ? 'Daily wage'
                      : '—'}
                </Badge>
                {row.phone || row.village ? (
                  <span className="truncate">
                    {[row.phone, row.village].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
              </div>
              {canSalary && row.current_rate ? (
                <span className="num font-semibold text-text">{formatINR(row.current_rate)}</span>
              ) : null}
            </div>
          </div>
        )}
        pagination={{
          page,
          pageSize: 25,
          totalRows: query.data?.total ?? 0,
          onPageChange: setPage,
        }}
      />
    </div>
  );
}
