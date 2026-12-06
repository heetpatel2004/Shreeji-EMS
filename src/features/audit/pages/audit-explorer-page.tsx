import { formatInTimeZone } from 'date-fns-tz';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Card,
  CardContent,
  DataTable,
  DatePicker,
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  Input,
  Select,
  type DataTableColumn,
} from '@/components/ui';
import type { AuditDiffResponse, AuditEventItem } from '@/features/auth/types';
import { callApiRpc } from '@/lib/api-rpc';
import { BUSINESS_TIMEZONE } from '@/lib/dates';
import { cn } from '@/lib/utils';

interface AuditSearchResponse {
  rows: AuditEventItem[];
  total: number;
  page: number;
  page_size: number;
}

function formatIST(ts: string): string {
  return `${formatInTimeZone(new Date(ts), BUSINESS_TIMEZONE, 'dd MMM yyyy, HH:mm:ss')} IST`;
}

export function AuditExplorerPage() {
  const [actor, setActor] = useState('');
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const [entityId, setEntityId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const searchQuery = useQuery({
    queryKey: ['audit-search', { actor, entityType, action, entityId, dateFrom, dateTo, page }],
    queryFn: () =>
      callApiRpc<AuditSearchResponse>('audit_search', {
        p_filters: {
          actor,
          entity_type: entityType,
          action,
          entity_id: entityId,
          date_from: dateFrom,
          date_to: dateTo,
        },
        p_page: page,
        p_page_size: 25,
      }),
  });

  const diffQuery = useQuery({
    queryKey: ['audit-diff', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => callApiRpc<AuditDiffResponse>('audit_diff', { p_id: selectedId }),
  });

  const columns: readonly DataTableColumn<AuditEventItem>[] = [
    {
      key: 'time',
      header: 'Time (IST)',
      cell: (row) => <span className="font-mono text-[12px]">{formatIST(row.occurred_at)}</span>,
    },
    {
      key: 'actor',
      header: 'Actor',
      cell: (row) => <span className="font-medium">{row.actor_name}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      cell: (row) => <Badge tone="accent">{row.action}</Badge>,
    },
    {
      key: 'entity',
      header: 'Entity',
      cell: (row) => (
        <span className="font-mono text-[12px] text-text-muted">
          {row.entity_type}
          {row.entity_id ? `:${row.entity_id.slice(0, 8)}` : ''}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      cell: (row) => <span className="text-text-muted">{row.reason ?? '—'}</span>,
    },
  ];

  const diffData = diffQuery.data;
  const allKeys = Array.from(
    new Set([
      ...Object.keys(diffData?.before_data ?? {}),
      ...Object.keys(diffData?.after_data ?? {}),
    ]),
  ).sort();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-text">Audit Explorer</h1>
        {/* <p className="text-[13px] text-text-muted">
          Append-only security and financial event log (AUD-01/02, E-27).
        </p> */}
      </div>

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Actor"
            placeholder="Name or user ID…"
            value={actor}
            onChange={(e) => {
              setActor(e.target.value);
              setPage(1);
            }}
          />
          <Select
            label="Entity type"
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            placeholder="All entities"
            options={[
              { value: 'profile', label: 'Profile / User' },
              { value: 'auth', label: 'Auth' },
              { value: 'employee', label: 'Employee' },
              { value: 'attendance', label: 'Attendance' },
              { value: 'calendar', label: 'Calendar' },
              { value: 'advance', label: 'Advance' },
              { value: 'payroll_period', label: 'Payroll Period' },
              { value: 'payment', label: 'Salary Payment' },
              { value: 'settings', label: 'Settings' },
            ]}
          />
          <Input
            label="Action"
            placeholder="e.g. user.role_changed"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="Entity ID"
            placeholder="Exact entity UUID or code"
            value={entityId}
            onChange={(e) => {
              setEntityId(e.target.value);
              setPage(1);
            }}
          />
          <DatePicker
            label="From date (IST)"
            value={dateFrom}
            onChange={(v) => {
              setDateFrom(v);
              setPage(1);
            }}
          />
          <DatePicker
            label="To date (IST)"
            value={dateTo}
            onChange={(v) => {
              setDateTo(v);
              setPage(1);
            }}
          />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        rows={searchQuery.data?.rows ?? []}
        getRowKey={(r) => r.id}
        isLoading={searchQuery.isLoading}
        emptyMessage="No audit events match the selected filters."
        onRowClick={(row) => setSelectedId(row.id)}
        pagination={{
          page,
          pageSize: 25,
          totalRows: searchQuery.data?.total ?? 0,
          onPageChange: setPage,
        }}
      />

      <Drawer
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Audit Event Diff</DrawerTitle>
            <DrawerDescription>
              {diffData ? `${diffData.action} · ${formatIST(diffData.occurred_at)}` : 'Loading…'}
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-4">
            {diffData ? (
              <>
                <div className="rounded-[var(--radius-card)] border border-border bg-surface-subtle p-3 text-[13px]">
                  <div>
                    <span className="font-medium">Actor:</span> {diffData.actor_name}
                  </div>
                  <div>
                    <span className="font-medium">Entity:</span>{' '}
                    <span className="font-mono text-[12px]">
                      {diffData.entity_type}:{diffData.entity_id ?? '—'}
                    </span>
                  </div>
                  <div>
                    <span className="font-medium">Reason:</span> {diffData.reason ?? '—'}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="border-b border-border bg-surface-subtle text-text-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Before</th>
                        <th className="px-3 py-2 font-medium">After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono">
                      {allKeys.length === 0 ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-3 py-4 text-center font-sans text-text-muted"
                          >
                            No field payload recorded.
                          </td>
                        </tr>
                      ) : (
                        allKeys.map((key) => {
                          const beforeVal = JSON.stringify(diffData.before_data?.[key] ?? null);
                          const afterVal = JSON.stringify(diffData.after_data?.[key] ?? null);
                          const changed = beforeVal !== afterVal;
                          return (
                            <tr key={key} className={cn(changed ? 'bg-warning-soft/50' : '')}>
                              <td className="px-3 py-2 font-medium text-text">{key}</td>
                              <td className="px-3 py-2 text-text-muted break-all">{beforeVal}</td>
                              <td className="px-3 py-2 text-text break-all">{afterVal}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
