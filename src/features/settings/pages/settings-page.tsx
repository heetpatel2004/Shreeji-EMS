import { History, Save, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  Input,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import { callApiRpc } from '@/lib/api-rpc';

interface SettingsRecord {
  settings_version: number;
  business_name: string;
  business_timezone: string;
  rounding_mode: string;
  holiday_work_daily_paid: boolean;
  holiday_work_monthly_extra: boolean;
  half_day_factor: string;
  advance_cap_pct: string;
  attendance_backfill_days: number;
  mfa_required_for_privileged: boolean;
  use_departments: boolean;
  reason: string;
  created_at: string;
}

interface GetSettingsResponse {
  current: SettingsRecord;
  history: Array<{ settings_version: number; reason: string; created_at: string }>;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [businessName, setBusinessName] = useState('');
  const [advanceCapPct, setAdvanceCapPct] = useState('100');
  const [backfillDays, setBackfillDays] = useState('31');
  const [useDepartments, setUseDepartments] = useState(false);
  const [mfaPrivileged, setMfaPrivileged] = useState(true);
  const [reason, setReason] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ['app-settings'],
    queryFn: () => callApiRpc<GetSettingsResponse>('get_settings'),
  });

  const cur = settingsQuery.data?.current;

  useEffect(() => {
    if (!cur) return;
    const t = window.setTimeout(() => {
      setBusinessName(cur.business_name);
      setAdvanceCapPct(String(cur.advance_cap_pct));
      setBackfillDays(String(cur.attendance_backfill_days));
      setUseDepartments(cur.use_departments);
      setMfaPrivileged(cur.mfa_required_for_privileged);
    }, 0);
    return () => window.clearTimeout(t);
  }, [cur]);

  const updateMutation = useMutation({
    mutationFn: () =>
      callApiRpc('update_settings', {
        p_patch: {
          business_name: businessName.trim(),
          advance_cap_pct: Number(advanceCapPct),
          attendance_backfill_days: Number(backfillDays),
          use_departments: useDepartments,
          mfa_required_for_privileged: mfaPrivileged,
        },
        p_reason: reason.trim(),
      }),
    onSuccess: () => {
      notify({ title: 'Settings updated & versioned', tone: 'success' });
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    },
    onError: (err) => {
      notify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save settings.',
        tone: 'danger',
      });
    },
  });

  if (settingsQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-text">Settings</h1>
          <p className="text-[13px] text-text-muted">
            Versioned business & payroll policy (v{cur?.settings_version ?? 1}, E-28).
          </p>
        </div>
        <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
          <History className="h-4 w-4" strokeWidth={1.5} />
          Version History
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Business & Payroll Rules</CardTitle>
            <CardDescription>Changes are versioned and written to the audit log.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Input
              label="Business Name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Business Timezone"
                value={cur?.business_timezone ?? 'Asia/Kolkata'}
                disabled
                helperText="Authoritative business-date timezone (DATA-02)."
              />
              <Input label="Rounding Mode" value="Half-up (2 decimals, once per item)" disabled />
              <Input
                label="Advance Cap (% of monthly benchmark)"
                value={advanceCapPct}
                onChange={(e) => setAdvanceCapPct(e.target.value)}
              />
              <Input
                label="Attendance Backfill Window (days)"
                value={backfillDays}
                onChange={(e) => setBackfillDays(e.target.value)}
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={useDepartments}
                onChange={(e) => setUseDepartments(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              <span>Enable optional departments field across Employees & Reports</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={mfaPrivileged}
                onChange={(e) => setMfaPrivileged(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              <span>
                Require MFA (AAL2) for privileged actions (payroll.approve, users.manage,
                audit.view, export.run)
              </span>
            </label>

            <Textarea
              label="Change reason (required)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why policy settings are being updated…"
            />

            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={!reason.trim() || !businessName.trim()}
                isLoading={updateMutation.isPending}
                onClick={() => updateMutation.mutate()}
              >
                <Save className="h-4 w-4" strokeWidth={1.5} />
                Save New Version
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* System Health Summary (E-29) */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-success" />
              <CardTitle>System Health (E-29)</CardTitle>
            </div>
            <CardDescription>Operational security & policy status.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-text-muted">RLS Enforcement</span>
              <Badge tone="success">ENABLE + FORCE</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">Audit Trail</span>
              <Badge tone="success">Append-only</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">Public Sign-up</span>
              <Badge tone="neutral">Disabled</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">CSP & HSTS</span>
              <Badge tone="accent">vercel.json</Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      <Drawer open={historyOpen} onOpenChange={setHistoryOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Settings Version History</DrawerTitle>
            <DrawerDescription>
              Every settings change increments settings_version.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-3">
            {(settingsQuery.data?.history ?? []).map((h) => (
              <div
                key={h.settings_version}
                className="rounded-[var(--radius-badge)] border border-border p-3 text-[13px]"
              >
                <div className="font-mono font-semibold">v{h.settings_version}</div>
                <div className="text-text-muted">{h.reason}</div>
              </div>
            ))}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
