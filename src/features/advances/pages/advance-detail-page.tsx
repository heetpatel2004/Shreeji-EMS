import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  PermissionGate,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import type { AdvanceLedgerResponse, PaymentMethod } from '@/features/advances/types';
import { callApiRpc } from '@/lib/api-rpc';
import { todayInBusinessTZ } from '@/lib/dates';
import { formatDate, formatINR } from '@/lib/format';

export function AdvanceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [disburseOpen, setDisburseOpen] = useState(false);
  const [disbursedOn, setDisbursedOn] = useState(() => todayInBusinessTZ());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [disbRef, setDisbRef] = useState('');

  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');

  const ledgerQuery = useQuery({
    queryKey: ['advance-ledger', 'detail', id],
    queryFn: () =>
      callApiRpc<AdvanceLedgerResponse>('advance_ledger', {
        p_filters: {},
        p_page: 1,
        p_page_size: 100,
      }),
  });

  const advance = (ledgerQuery.data?.rows ?? []).find((r) => r.id === id);

  const approveMutation = useMutation({
    mutationFn: (approve: boolean) => {
      if (!advance) throw new Error('Advance not found');
      return callApiRpc('approve_advance', {
        p_id: advance.id,
        p_approve: approve,
        p_reason: approve ? 'Approved by approver' : 'Rejected by approver',
        p_expected_version: advance.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'Advance status updated', tone: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['advance-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-advances'] });
    },
    onError: (err) => {
      notify({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to update advance.',
        tone: 'danger',
      });
    },
  });

  const disburseMutation = useMutation({
    mutationFn: () => {
      if (!advance) throw new Error('Advance not found');
      return callApiRpc('confirm_disbursement', {
        p_id: advance.id,
        p_disbursed_on: disbursedOn,
        p_method: method,
        p_reference: disbRef,
        p_expected_version: advance.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'Disbursement confirmed', tone: 'success' });
      setDisburseOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['advance-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-advances'] });
    },
    onError: (err) => {
      notify({
        title: 'Disbursement failed',
        description: err instanceof Error ? err.message : 'Unable to confirm disbursement.',
        tone: 'danger',
      });
    },
  });

  const reverseMutation = useMutation({
    mutationFn: () => {
      if (!advance) throw new Error('Advance not found');
      return callApiRpc('reverse_advance', {
        p_id: advance.id,
        p_reason: reverseReason.trim(),
        p_expected_version: advance.row_version,
      });
    },
    onSuccess: () => {
      notify({ title: 'Advance reversed', tone: 'success' });
      setReverseOpen(false);
      setReverseReason('');
      void queryClient.invalidateQueries({ queryKey: ['advance-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-advances'] });
    },
    onError: (err) => {
      notify({
        title: 'Reversal failed',
        description: err instanceof Error ? err.message : 'Unable to reverse advance.',
        tone: 'danger',
      });
    },
  });

  if (ledgerQuery.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  if (!advance) {
    return <p className="text-[14px] text-text-muted">Advance not found.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link to="/advances" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
          <ArrowLeft className="h-4 w-4" /> Back to Advances
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="font-mono text-[24px] font-semibold text-text">{advance.reference}</h1>
          <Badge tone={advance.status === 'disbursed' ? 'success' : 'warning'}>
            {advance.status}
          </Badge>
        </div>
        <p className="text-[13px] text-text-muted">
          {advance.full_name} ({advance.employee_code}) · Requested{' '}
          {formatDate(advance.requested_on)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ledger Summary</CardTitle>
          <CardDescription>Lifecycle: Requested → Approved → Disbursed</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="text-[12px] text-text-muted">Original Amount</div>
            <div className="num text-[20px] font-semibold">{formatINR(advance.amount)}</div>
          </div>
          <div>
            <div className="text-[12px] text-text-muted">Recovered</div>
            <div className="num text-[20px] font-semibold">{formatINR(advance.recovered)}</div>
          </div>
          <div>
            <div className="text-[12px] text-text-muted">Outstanding</div>
            <div className="num text-[20px] font-semibold text-accent">
              {formatINR(advance.outstanding)}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        {advance.status === 'requested' ? (
          <PermissionGate permission="advances.approve">
            <Button variant="primary" onClick={() => approveMutation.mutate(true)}>
              Approve Advance
            </Button>
            <Button variant="danger" onClick={() => approveMutation.mutate(false)}>
              Reject
            </Button>
          </PermissionGate>
        ) : null}

        {advance.status === 'approved' ? (
          <PermissionGate permission="advances.write">
            <Button variant="primary" onClick={() => setDisburseOpen(true)}>
              Confirm Disbursement
            </Button>
          </PermissionGate>
        ) : null}

        {advance.status !== 'reversed' && advance.status !== 'rejected' ? (
          <PermissionGate permission="advances.approve">
            <Button variant="danger" onClick={() => setReverseOpen(true)}>
              Reverse Advance
            </Button>
          </PermissionGate>
        ) : null}
      </div>

      <Dialog open={disburseOpen} onOpenChange={setDisburseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Disbursement ({formatINR(advance.amount)})</DialogTitle>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            <DatePicker label="Disbursed on (IST)" value={disbursedOn} onChange={setDisbursedOn} />
            <Select
              label="Method"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'bank', label: 'Bank Transfer' },
                { value: 'upi', label: 'UPI' },
              ]}
            />
            <Input
              label="Payment / Voucher Reference"
              value={disbRef}
              onChange={(e) => setDisbRef(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDisburseOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={disburseMutation.isPending}
              onClick={() => disburseMutation.mutate()}
            >
              Confirm Disbursement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reverseOpen} onOpenChange={setReverseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse Advance ({formatINR(advance.amount)})</DialogTitle>
            <DialogDescription>
              Preserves {advance.reference} for {advance.full_name} and marks status as reversed.
              Blocked if payroll recoveries already exist.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Textarea
              label="Reversal reason (required & audited)"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="e.g. Entered duplicate voucher"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReverseOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!reverseReason.trim()}
              isLoading={reverseMutation.isPending}
              onClick={() => reverseMutation.mutate()}
            >
              Confirm Reversal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
