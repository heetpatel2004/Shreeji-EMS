import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ConfirmDialog,
  DataTable,
  Input,
  PermissionGate,
  StatusBadge,
  type StatusVariant,
} from '@/components/ui';

describe('StatusBadge', () => {
  const variants: readonly StatusVariant[] = [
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

  it('renders text label and icon for every status variant', () => {
    const { container } = render(
      <div>
        {variants.map((v) => (
          <StatusBadge key={v} status={v} />
        ))}
      </div>,
    );
    expect(container.querySelectorAll('svg')).toHaveLength(variants.length);
    expect(screen.getByText('Present')).toBeInTheDocument();
    expect(screen.getByText('Partially paid')).toBeInTheDocument();
    expect(screen.getByText('Finalized')).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('shows amount and requires typed text when configured', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Finalize Payroll"
        description="Confirm finalization."
        entityLabel="Nov 2026"
        amountLabel="₹12,34,567.00"
        requireTypedText="FINALIZE"
        confirmLabel="Confirm Finalize"
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('₹12,34,567.00')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Confirm Finalize' });
    expect(btn).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Type "FINALIZE" to confirm'), {
      target: { value: 'FINALIZE' },
    });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('DataTable & PermissionGate & Input', () => {
  it('renders rows and totals row in DataTable', () => {
    render(
      <DataTable
        columns={[
          { key: 'name', header: 'Name', cell: (r) => r.name, totalsCell: 'Totals' },
          {
            key: 'net',
            header: 'Net',
            align: 'right',
            cell: (r) => r.net,
            totalsCell: '₹19,000.00',
          },
        ]}
        rows={[{ id: '1', name: 'Aarav', net: '₹19,000.00' }]}
        getRowKey={(r) => r.id}
        showTotalsRow
      />,
    );
    expect(screen.getByText('Aarav')).toBeInTheDocument();
    expect(screen.getByText('Totals')).toBeInTheDocument();
  });

  it('switches DataTable to renderMobileCard below 768px without duplicating table cells', () => {
    const matchMediaSpy = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('767px'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', matchMediaSpy);
    try {
      render(
        <DataTable
          columns={[{ key: 'name', header: 'Name', cell: (r) => r.name }]}
          rows={[{ id: '1', name: 'Aarav' }]}
          getRowKey={(r) => r.id}
          renderMobileCard={(r) => <div data-testid="mob-card">Mobile: {r.name}</div>}
        />,
      );
      expect(screen.getByTestId('mob-card')).toHaveTextContent('Mobile: Aarav');
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('enforces PermissionGate fallback when permission is missing', () => {
    render(
      <PermissionGate
        permission="salary.view"
        grantedPermissions={['employees.read']}
        fallback={<span>Denied</span>}
      >
        <span>Secret Salary</span>
      </PermissionGate>,
    );
    expect(screen.getByText('Denied')).toBeInTheDocument();
    expect(screen.queryByText('Secret Salary')).not.toBeInTheDocument();
  });

  it('wires accessible error state on Input', () => {
    render(<Input label="Salary" error="Must be positive" />);
    const input = screen.getByLabelText('Salary');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Must be positive');
  });
});
