import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  KPI,
  PageHeader,
  PermissionGate,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import type { AdvanceLedgerResponse, AdvanceLedgerRow } from '@/features/advances/types';
import type { EmployeesSearchResponse } from '@/features/employees';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

export function AdvancesListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [newOpen, setNewOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [amount, setAmount] = useState('');
  const [reqDate, setReqDate] = useState(() => todayInBusinessTZ());
  const [method, setMethod] = useState<'cash' | 'bank' | 'upi'>('cash');
  const [notes, setNotes] = useState('');

  const ledgerQuery = useQuery({
    queryKey: ['advance-ledger', q, statusFilter, page],
    queryFn: () =>
      callApiRpc<AdvanceLedgerResponse>('advance_ledger', {
        p_filters: { q, status: statusFilter },
        p_page: page,
        p_page_size: 25,
      }),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees-select-active'],
    enabled: newOpen,
    queryFn: () =>
      callApiRpc<EmployeesSearchResponse>('employees_search', {
        p_q: '',
        p_filters: { status: 'active' },
        p_page: 1,
        p_page_size: 100,
      }),
  });

  const requestMutation = useMutation({
    mutationFn: () =>
      callApiRpc<{ reference: string; warnings: string[] }>('request_advance', {
        p_employee_id: empId,
        p_amount: Number(amount),
        p_requested_on: reqDate,
        p_method: method,
        p_notes: notes,
      }),
    onSuccess: (res) => {
      const warnText = res.warnings.length > 0 ? ` (${res.warnings.join('; ')})` : '';
      notify({
        title: `Advance ${res.reference} requested${warnText}`,
        tone: res.warnings.length > 0 ? 'warning' : 'success',
      });
      setNewOpen(false);
      setAmount('');
      setNotes('');
      void queryClient.invalidateQueries({ queryKey: ['advance-ledger'] });
    },
    onError: (err) => {
      notify({
        title: 'Request failed',
        description: err instanceof Error ? err.message : 'Unable to create advance.',
        tone: 'danger',
      });
    },
  });

  const totals = ledgerQuery.data?.totals;

  const columns: readonly DataTableColumn<AdvanceLedgerRow>[] = [
    {
      key: 'ref',
      header: 'Reference',
      align: 'center',
      cell: (r) => <span className="font-mono text-[12px] text-text-muted">{r.reference}</span>,
      totalsCell: 'Totals',
    },
    {
      key: 'employee',
      header: 'Employee',
      align: 'center',
      cell: (r) => (
        <div>
          <span className="font-medium">{r.full_name}</span>{' '}
          <span className="font-mono text-[12px] text-text-muted">({r.employee_code})</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      cell: (r) => (
        <Badge
          tone={
            r.status === 'disbursed'
              ? 'success'
              : r.status === 'approved'
                ? 'accent'
                : r.status === 'requested'
                  ? 'warning'
                  : 'danger'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    {
      key: 'requested_on',
      header: 'Requested',
      align: 'center',
      cell: (r) => formatDate(r.requested_on),
    },
    {
      key: 'original',
      header: 'Original',
      align: 'center',
      cell: (r) => formatINR(r.amount),
      totalsCell: formatINR(totals?.original ?? '0'),
    },
    {
      key: 'recovered',
      header: 'Recovered',
      align: 'center',
      cell: (r) => formatINR(r.recovered),
      totalsCell: formatINR(totals?.recovered ?? '0'),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'center',
      cell: (r) => <span className="font-semibold">{formatINR(r.outstanding)}</span>,
      totalsCell: formatINR(totals?.outstanding ?? '0'),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Loans & Salary Advances"
        title="Advances"
        description="Only approved payments are recovered from salary."
        actions={
          <PermissionGate permission="advances.write">
            <Button variant="primary" onClick={() => setNewOpen(true)} className="w-full sm:w-auto">
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              New Advance
            </Button>
          </PermissionGate>
        }
      />

      <Tabs defaultValue="ledger">
        <TabsList>
          <TabsTrigger value="ledger">Advance Ledger</TabsTrigger>
          <TabsTrigger value="aging">Aging Report (E-17)</TabsTrigger>
        </TabsList>

        <TabsContent value="ledger" className="flex flex-col gap-4">
          <Card className="p-3.5 sm:p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                aria-label="Search advances"
                placeholder="Search employee or ADV reference…"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
              <Select
                aria-label="Filter status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="All statuses"
                options={[
                  { value: 'requested', label: 'Requested' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'disbursed', label: 'Disbursed' },
                  { value: 'rejected', label: 'Rejected' },
                  { value: 'reversed', label: 'Reversed' },
                ]}
              />
            </div>
          </Card>

          <DataTable
            columns={columns}
            rows={ledgerQuery.data?.rows ?? []}
            getRowKey={(r) => r.id}
            isLoading={ledgerQuery.isLoading}
            showTotalsRow
            onRowClick={(r) => void navigate(`/advances/${r.id}`)}
            renderMobileCard={(r) => (
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[12px] font-semibold text-accent">
                      {r.reference}
                    </div>
                    <div className="truncate text-[14px] font-semibold text-text">
                      {r.full_name}{' '}
                      <span className="font-mono text-[12px] font-normal text-text-muted">
                        ({r.employee_code})
                      </span>
                    </div>
                  </div>
                  <Badge
                    tone={
                      r.status === 'disbursed'
                        ? 'success'
                        : r.status === 'approved'
                          ? 'accent'
                          : r.status === 'requested'
                            ? 'warning'
                            : 'danger'
                    }
                  >
                    {r.status}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-input)] bg-surface-subtle/70 p-2 text-center text-[11px]">
                  <div>
                    <div className="text-text-muted">Original</div>
                    <div className="num font-semibold text-text">{formatINR(r.amount)}</div>
                  </div>
                  <div>
                    <div className="text-text-muted">Recovered</div>
                    <div className="num font-semibold text-text">{formatINR(r.recovered)}</div>
                  </div>
                  <div>
                    <div className="text-text-muted">Outstanding</div>
                    <div className="num font-bold text-text">{formatINR(r.outstanding)}</div>
                  </div>
                </div>
                <div className="text-[11px] text-text-muted">
                  Requested: {formatDate(r.requested_on)}
                </div>
              </div>
            )}
            pagination={{
              page,
              pageSize: 25,
              totalRows: ledgerQuery.data?.total ?? 0,
              onPageChange: setPage,
            }}
          />
        </TabsContent>

        <TabsContent value="aging">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KPI label="0–30 Days" value={formatINR(totals?.bucket_0_30 ?? '0')} />
            <KPI label="31–60 Days" value={formatINR(totals?.bucket_31_60 ?? '0')} />
            <KPI label="61–90 Days" value={formatINR(totals?.bucket_61_90 ?? '0')} />
            <KPI
              label="90+ Days"
              value={formatINR(totals?.bucket_90_plus ?? '0')}
              badge="estimate"
            />
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Salary Advance</DialogTitle>
            <DialogDescription>
              Creates a request for approval. Balance activates only after disbursement is
              confirmed.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <Select
              label="Employee"
              value={empId}
              onChange={(e) => setEmpId(e.target.value)}
              placeholder="Select employee"
              options={(employeesQuery.data?.rows ?? []).map((e) => ({
                value: e.id,
                label: `${e.full_name} (${e.employee_code})`,
              }))}
            />
            <Input
              label="Amount (INR)"
              prefixNode={<span className="font-mono text-[13px]">₹</span>}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <DatePicker label="Requested on (IST)" value={reqDate} onChange={setReqDate} />
            <Select
              label="Preferred Method"
              value={method}
              onChange={(e) => setMethod(e.target.value as 'cash' | 'bank' | 'upi')}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'bank', label: 'Bank Transfer' },
                { value: 'upi', label: 'UPI' },
              ]}
            />
            <Textarea label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!empId || !amount || Number(amount) <= 0}
              isLoading={requestMutation.isPending}
              onClick={() => requestMutation.mutate()}
            >
              Submit Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
