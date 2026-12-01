import { Users } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  EmptyState,
  Input,
  KPI,
  PermissionGate,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
  type DataTableColumn,
  type StatusVariant,
} from '@/components/ui';
import { formatDate, formatINR } from '@/lib/format';

const ALL_STATUSES: readonly StatusVariant[] = [
  'present',
  'absent',
  'half-day',
  'unmarked',
  'holiday',
  'draft',
  'reviewed',
  'finalized',
  'partially-paid',
  'paid',
  'estimate',
  'final',
];

interface SampleRow {
  code: string;
  name: string;
  gross: string;
  recovery: string;
  net: string;
  status: StatusVariant;
}

const SAMPLE_ROWS: readonly SampleRow[] = [
  {
    code: 'EMP-0001',
    name: 'Aarav Patel',
    gross: '24000.00',
    recovery: '5000.00',
    net: '19000.00',
    status: 'finalized',
  },
  {
    code: 'EMP-0002',
    name: 'Meera Shah',
    gross: '12000.00',
    recovery: '2000.00',
    net: '10000.00',
    status: 'partially-paid',
  },
];

export function DesignShowcase() {
  const [dateValue, setDateValue] = useState('2026-11-29');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [page, setPage] = useState(1);
  const { notify } = useToast();

  const columns: readonly DataTableColumn<SampleRow>[] = [
    {
      key: 'code',
      header: 'Code',
      cell: (row) => <span className="font-mono text-[12px] text-text-muted">{row.code}</span>,
      totalsCell: 'Totals',
    },
    {
      key: 'name',
      header: 'Employee',
      cell: (row) => <span className="font-medium">{row.name}</span>,
    },
    {
      key: 'gross',
      header: 'Gross',
      align: 'right',
      cell: (row) => formatINR(row.gross),
      totalsCell: formatINR('36000.00'),
    },
    {
      key: 'recovery',
      header: 'Recovery',
      align: 'right',
      cell: (row) => formatINR(row.recovery),
      totalsCell: formatINR('7000.00'),
    },
    {
      key: 'net',
      header: 'Net payable',
      align: 'right',
      cell: (row) => formatINR(row.net),
      totalsCell: formatINR('29000.00'),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-[24px] font-semibold tracking-tight text-text">
          Design System Showcase
        </h1>
        <p className="text-[13px] text-text-muted">
          Development verification route (PRD §7 tokens, typography, and UI primitives).
        </p>
      </div>

      {/* KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <KPI
          label="Estimated Payroll (Nov 2026)"
          value={formatINR('1234567')}
          badge="estimate"
          helper={`As of ${formatDate(dateValue)} IST`}
        />
        <KPI
          label="Finalized Payroll (Oct 2026)"
          value={formatINR('1185420.50')}
          badge="final"
          helper="All 80 employees locked"
        />
        <KPI label="Active Employees" value="82" helper="54 Monthly · 28 Daily wage" />
      </section>

      {/* Status Badges */}
      <Card>
        <CardHeader>
          <CardTitle>Status Badges (Icon + Text + Colour)</CardTitle>
          <CardDescription>All 12 required variants from P0.2.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {ALL_STATUSES.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </CardContent>
      </Card>

      {/* Buttons & Interactive Overlays */}
      <Card>
        <CardHeader>
          <CardTitle>Buttons, Dialogs, Drawer & Toasts</CardTitle>
          <CardDescription>
            Financial confirmations, slide-over drawer, and live announcements.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary">Primary Action</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>
            Confirm Financial Action
          </Button>

          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Open Dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Record Salary Payment</DialogTitle>
                <DialogDescription>
                  Example dialog using overlay shadow and accessible close controls.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="primary">Save Payment</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Drawer>
            <DrawerTrigger asChild>
              <Button variant="secondary">Open Breakdown Drawer</Button>
            </DrawerTrigger>
            <DrawerContent>
              <DrawerHeader>
                <DrawerTitle>Payroll Breakdown — EMP-0001</DrawerTitle>
                <DrawerDescription>Read-only calculation breakdown preview.</DrawerDescription>
              </DrawerHeader>
              <DrawerBody>
                <p className="text-[13px] text-text-muted">
                  24 payable days / 26 scheduled days × ₹26,000.00 = {formatINR('24000')}.
                </p>
              </DrawerBody>
              <DrawerFooter>
                <Button variant="secondary">Close</Button>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>

          <Button
            variant="secondary"
            onClick={() =>
              notify({
                title: 'Attendance saved',
                description: '62 of 80 employees marked for 29 Nov 2026.',
                tone: 'success',
              })
            }
          >
            Trigger Toast
          </Button>
        </CardContent>
      </Card>

      {/* Form Controls */}
      <Card>
        <CardHeader>
          <CardTitle>Form Controls</CardTitle>
          <CardDescription>
            Labelled inputs, validation states, and business-date picker.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label="Monthly Salary"
            prefixNode={<span className="font-mono text-[13px]">₹</span>}
            defaultValue="26000.00"
            helperText="Stored as numeric(14,2) in Postgres."
          />
          <Input
            label="Advance Amount (Error State)"
            prefixNode={<span className="font-mono text-[13px]">₹</span>}
            defaultValue="95000"
            error="Exceeds configured advance cap of 1 month salary."
          />
          <Select
            label="Employee Category"
            defaultValue="monthly"
            options={[
              { value: 'monthly', label: 'Monthly Salary' },
              { value: 'daily', label: 'Daily Wage' },
            ]}
          />
          <DatePicker
            label="Work Date (IST)"
            value={dateValue}
            onChange={setDateValue}
            helperText="Business date string (YYYY-MM-DD)."
          />
          <div className="md:col-span-2">
            <Textarea
              label="Correction Reason"
              placeholder="Explain why attendance is being corrected..."
            />
          </div>
        </CardContent>
      </Card>

      {/* Tabs & DataTable */}
      <Tabs defaultValue="table">
        <TabsList>
          <TabsTrigger value="table">DataTable Shell</TabsTrigger>
          <TabsTrigger value="skeleton">Skeleton & EmptyState</TabsTrigger>
          <TabsTrigger value="gate">PermissionGate</TabsTrigger>
        </TabsList>
        <TabsContent value="table">
          <DataTable
            columns={columns}
            rows={SAMPLE_ROWS}
            getRowKey={(row) => row.code}
            showTotalsRow
            pagination={{
              page,
              pageSize: 10,
              totalRows: SAMPLE_ROWS.length,
              onPageChange: setPage,
            }}
          />
        </TabsContent>
        <TabsContent value="skeleton" className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="p-5">
            <div className="flex flex-col gap-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-3/4" />
            </div>
          </Card>
          <EmptyState
            icon={Users}
            title="No employees added yet"
            description="Add your first employee or import from CSV."
            action={<Button variant="primary">Add Employee</Button>}
          />
        </TabsContent>
        <TabsContent value="gate">
          <Card className="p-5">
            <PermissionGate
              permission="salary.view"
              grantedPermissions={['employees.read']}
              fallback={
                <p className="text-[13px] text-text-muted">
                  Hidden salary section (user lacks <code className="font-mono">salary.view</code>).
                </p>
              }
            >
              <p className="text-[13px]">Visible only when salary.view is granted.</p>
            </PermissionGate>
          </Card>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Finalize November 2026 Payroll"
        description="Finalizing locks attendance and compensation snapshots and posts advance recoveries atomically."
        entityLabel="November 2026 — 80 employees"
        amountLabel={formatINR('1234567')}
        confirmLabel="Finalize Payroll"
        tone="danger"
        onConfirm={() => {
          setConfirmOpen(false);
          notify({
            title: 'Sample confirmation completed',
            tone: 'info',
          });
        }}
      />
    </div>
  );
}
