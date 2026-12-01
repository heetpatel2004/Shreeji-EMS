import { ArrowLeft, Calendar, Edit3, FileText, Plus, UserX } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import {
  AuditStamp,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  PermissionGate,
  Select,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import type {
  CompensationCategory,
  CompensationSegment,
  EmployeeDetailResponse,
} from '@/features/employees/types';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

export function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [exitDate, setExitDate] = useState(todayInBusinessTZ());
  const [exitStatus, setExitStatus] = useState<'inactive' | 'departed'>('departed');
  const [exitReason, setExitReason] = useState('');

  const [compOpen, setCompOpen] = useState(false);
  const [compCategory, setCompCategory] = useState<CompensationCategory>('monthly');
  const [compRate, setCompRate] = useState('');
  const [compFrom, setCompFrom] = useState(todayInBusinessTZ());
  const [compReason, setCompReason] = useState('');

  const detailQuery = useQuery({
    queryKey: ['employee-detail', id],
    enabled: Boolean(id),
    queryFn: () => callApiRpc<EmployeeDetailResponse>('employee_detail', { p_id: id }),
  });

  const deactivateMutation = useMutation({
    mutationFn: async () => {
      if (!detailQuery.data) throw new Error('Missing employee');
      return callApiRpc('deactivate_employee', {
        p_id: detailQuery.data.employee.id,
        p_exit_date: exitDate,
        p_status: exitStatus,
        p_reason: exitReason.trim(),
        p_expected_version: detailQuery.data.employee.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'Employee status updated', tone: 'success' });
      setDeactivateOpen(false);
      setExitReason('');
      void queryClient.invalidateQueries({ queryKey: ['employee-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      notify({
        title: 'Deactivation failed',
        description: err instanceof Error ? err.message : 'Unable to deactivate.',
        tone: 'danger',
      });
    },
  });

  const compMutation = useMutation({
    mutationFn: async () => {
      if (!detailQuery.data) throw new Error('Missing employee');
      return callApiRpc('set_compensation', {
        p_employee_id: detailQuery.data.employee.id,
        p_category: compCategory,
        p_rate: Number(compRate),
        p_effective_from: compFrom,
        p_reason: compReason.trim(),
      });
    },
    onSuccess: () => {
      notify({ title: 'Compensation updated', tone: 'success' });
      setCompOpen(false);
      setCompRate('');
      setCompReason('');
      void queryClient.invalidateQueries({ queryKey: ['employee-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      notify({
        title: 'Rate update failed',
        description: err instanceof Error ? err.message : 'Unable to add rate.',
        tone: 'danger',
      });
    },
  });

  if (detailQuery.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  const data = detailQuery.data;
  if (!data) {
    return <p className="text-[14px] text-text-muted">Employee not found.</p>;
  }

  const emp = data.employee;

  const compColumns: readonly DataTableColumn<CompensationSegment>[] = [
    {
      key: 'category',
      header: 'Category',
      cell: (seg) => (
        <Badge tone={seg.category === 'monthly' ? 'accent' : 'neutral'}>
          {seg.category === 'monthly' ? 'Monthly' : 'Daily wage'}
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Rate',
      align: 'right',
      cell: (seg) => formatINR(seg.monthly_salary ?? seg.daily_rate ?? '0'),
    },
    {
      key: 'from',
      header: 'Effective From',
      cell: (seg) => formatDate(seg.effective_from),
    },
    {
      key: 'to',
      header: 'Effective To',
      cell: (seg) => (seg.effective_to ? formatDate(seg.effective_to) : 'Present'),
    },
    {
      key: 'reason',
      header: 'Reason',
      cell: (seg) => <span className="text-text-muted">{seg.reason || '—'}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link
            to="/employees"
            className="inline-flex items-center gap-1.5 text-[13px] text-accent"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Employees
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] font-semibold tracking-tight text-text">{emp.full_name}</h1>
            <Badge tone="neutral">
              <span className="font-mono">{emp.employee_code}</span>
            </Badge>
            <Badge tone={emp.status === 'active' ? 'success' : 'danger'}>{emp.status}</Badge>
          </div>
          <AuditStamp createdAt={emp.created_at} updatedAt={emp.updated_at} />
        </div>

        <PermissionGate permission="employees.write">
          <div className="flex items-center gap-2">
            <Link to={`/employees/${emp.id}/edit`}>
              <Button variant="secondary">
                <Edit3 className="h-4 w-4" strokeWidth={1.5} />
                Edit Profile
              </Button>
            </Link>
            {emp.status === 'active' ? (
              <Button variant="danger" onClick={() => setDeactivateOpen(true)}>
                <UserX className="h-4 w-4" strokeWidth={1.5} />
                Deactivate
              </Button>
            ) : null}
          </div>
        </PermissionGate>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="rates">Employment & Rates</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="advances">Advances</TabsTrigger>
          <TabsTrigger value="payroll">Payroll</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Card>
            <CardHeader>
              <CardTitle>Profile Details</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 text-[13px] sm:grid-cols-2">
              <div>
                <div className="text-text-muted">Phone</div>
                <div className="font-medium">{emp.phone || '—'}</div>
              </div>
              <div>
                <div className="text-text-muted">Email</div>
                <div className="font-medium">{emp.email || '—'}</div>
              </div>
              <div>
                <div className="text-text-muted">Joining Date</div>
                <div className="font-medium">{formatDate(emp.joining_date)}</div>
              </div>
              <div>
                <div className="text-text-muted">Exit Date</div>
                <div className="font-medium">{emp.exit_date ? formatDate(emp.exit_date) : '—'}</div>
              </div>
              <div>
                <div className="text-text-muted">Village</div>
                <div className="font-medium">{emp.village || '—'}</div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-text-muted">Address</div>
                <div className="font-medium">{emp.address || '—'}</div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rates">
          <PermissionGate
            permission="salary.view"
            fallback={
              <EmptyState
                icon={FileText}
                title="Salary visibility restricted"
                description="You need the salary.view permission to view compensation history."
              />
            }
          >
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold">Compensation History</h2>
                <PermissionGate permission="employees.write">
                  <Button variant="primary" size="sm" onClick={() => setCompOpen(true)}>
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                    Add Rate / Category Change
                  </Button>
                </PermissionGate>
              </div>
              <DataTable
                columns={compColumns}
                rows={data.compensation}
                getRowKey={(seg) => seg.id}
                emptyMessage="No compensation segments recorded."
              />
            </div>
          </PermissionGate>
        </TabsContent>

        <TabsContent value="attendance">
          <EmptyState
            icon={Calendar}
            title="Attendance Heat-Map"
            description="Month calendar view and day corrections are added in Stage D."
          />
        </TabsContent>

        <TabsContent value="advances">
          <EmptyState
            icon={FileText}
            title="Advances & Installment Plan"
            description="Advance balances and recovery plans are added in Stage E."
          />
        </TabsContent>

        <TabsContent value="payroll">
          <EmptyState
            icon={FileText}
            title="Salary History"
            description="Finalized payroll runs and payslip downloads are added in Stage F."
          />
        </TabsContent>

        <TabsContent value="documents">
          <EmptyState
            icon={FileText}
            title="Document Vault"
            description="ID proof and joining letter uploads are added in Stage I."
          />
        </TabsContent>

        <TabsContent value="timeline">
          <EmptyState
            icon={FileText}
            title="Employee Timeline"
            description="Chronological audit & domain event feed is added in Stage I."
          />
        </TabsContent>
      </Tabs>

      {/* Deactivate Employee Dialog */}
      <Dialog open={deactivateOpen} onOpenChange={setDeactivateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate {emp.full_name}</DialogTitle>
            <DialogDescription>
              Record exit date and reason. Historical payroll and audit records remain preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Select
              label="Status"
              value={exitStatus}
              onChange={(e) => setExitStatus(e.target.value as 'inactive' | 'departed')}
              options={[
                { value: 'departed', label: 'Departed' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
            <DatePicker label="Exit date (IST)" value={exitDate} onChange={setExitDate} />
            <Textarea
              label="Reason"
              value={exitReason}
              onChange={(e) => setExitReason(e.target.value)}
              placeholder="e.g. Resigned effective end of month"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeactivateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!exitReason.trim()}
              isLoading={deactivateMutation.isPending}
              onClick={() => deactivateMutation.mutate()}
            >
              Confirm Deactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Compensation Editor Dialog */}
      <Dialog open={compOpen} onOpenChange={setCompOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Effective-Dated Rate</DialogTitle>
            <DialogDescription>
              Closes the previous open rate the day before the new effective date. Overlaps are
              blocked by Postgres.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Select
              label="Category"
              value={compCategory}
              onChange={(e) => setCompCategory(e.target.value as CompensationCategory)}
              options={[
                { value: 'monthly', label: 'Monthly Salary' },
                { value: 'daily', label: 'Daily Wage' },
              ]}
            />
            <Input
              label={compCategory === 'monthly' ? 'Monthly Salary (INR)' : 'Daily Rate (INR)'}
              prefixNode={<span className="font-mono text-[13px]">₹</span>}
              value={compRate}
              onChange={(e) => setCompRate(e.target.value)}
            />
            <DatePicker
              label="Effective From (IST)"
              value={compFrom}
              min={emp.joining_date}
              onChange={setCompFrom}
              helperText={`Must be on or after ${formatDate(emp.joining_date)} and after current segment start.`}
            />
            <Textarea
              label="Reason"
              value={compReason}
              onChange={(e) => setCompReason(e.target.value)}
              placeholder="e.g. Annual increment"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCompOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!compRate || Number(compRate) <= 0 || !compReason.trim()}
              isLoading={compMutation.isPending}
              onClick={() => compMutation.mutate()}
            >
              Save Compensation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
