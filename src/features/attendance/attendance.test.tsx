import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { AttendanceSummaryPage, DailyAttendancePage } from '@/features/attendance';
import * as authCtx from '@/features/auth/auth-context';
import * as apiRpc from '@/lib/api-rpc';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DailyAttendancePage', () => {
  it('supports Mark all Present and opens holiday confirmation modal when server requires it', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['attendance.read', 'attendance.write', 'attendance.override_holiday']),
      hasPerm: () => true,
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(apiRpc, 'callApiRpc').mockImplementation((fn) => {
      if (fn === 'attendance_grid') {
        return Promise.resolve({
          work_date: '2026-11-26',
          is_scheduled: false,
          holiday_name: 'Weekly Off (Thursday)',
          rows: [
            {
              employee_id: 'e1',
              employee_code: 'EMP-0001',
              full_name: 'Meera Shah',
              category: 'daily',
              attendance_id: null,
              status: null,
              missing: true,
              on_off_day: true,
              override_reason: null,
              row_version: 0,
              updated_at: null,
            },
          ],
        });
      }
      return Promise.reject(new Error('HOLIDAY_CONFIRM_REQUIRED: 2026-11-26 is a non-working day'));
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/attendance/daily?date=2026-11-26']}>
          <ToastProvider>
            <DailyAttendancePage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Meera Shah')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mark all Present' }));
    expect(screen.getByText('1 of 1 marked')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save (1)' }));
    await waitFor(() => {
      expect(
        screen.getByText('Confirm Working Override on Weekly Off (Thursday)'),
      ).toBeInTheDocument();
    });
  });
});

describe('AttendanceSummaryPage presets', () => {
  it('switches between Month, Week, and Quarter presets and queries attendance_summary', async () => {
    vi.spyOn(authCtx, 'useAuth').mockReturnValue({
      status: 'authenticated',
      user: null,
      error: null,
      permissions: new Set(['attendance.read']),
      hasPerm: (p) => p === 'attendance.read',
      refreshProfile: vi.fn(),
      signOut: vi.fn(),
    });

    const rpcSpy = vi.spyOn(apiRpc, 'callApiRpc').mockResolvedValue([]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AttendanceSummaryPage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(rpcSpy).toHaveBeenCalledWith('attendance_summary', expect.any(Object));
    });

    const initialCalls = rpcSpy.mock.calls.length;
    const weekTab = screen.getByRole('tab', { name: /Week/i });
    fireEvent.mouseDown(weekTab, { button: 0 });
    fireEvent.click(weekTab);

    await waitFor(() => {
      expect(rpcSpy.mock.calls.length).toBeGreaterThan(initialCalls);
    });

    const afterWeekCalls = rpcSpy.mock.calls.length;
    const quarterTab = screen.getByRole('tab', { name: /Quarter/i });
    fireEvent.mouseDown(quarterTab, { button: 0 });
    fireEvent.click(quarterTab);

    await waitFor(() => {
      expect(rpcSpy.mock.calls.length).toBeGreaterThan(afterWeekCalls);
    });
  });
});
