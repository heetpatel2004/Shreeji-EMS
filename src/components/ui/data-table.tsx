import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

function useIsMobile(breakpointPx = 767): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(`(max-width: ${breakpointPx}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(`(max-width: ${breakpointPx}px)`);
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [breakpointPx]);

  return isMobile;
}

export type TableColumnAlign = 'left' | 'center' | 'right';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: TableColumnAlign;
  cell: (row: T) => ReactNode;
  totalsCell?: ReactNode;
  className?: string;
}

function getAlignClass(align: TableColumnAlign | undefined, numeric = false): string {
  if (align === 'right') return numeric ? 'num text-right' : 'text-right';
  if (align === 'center') return numeric ? 'num text-center' : 'text-center';
  return 'text-left';
}

export interface DataTablePagination {
  page: number;
  pageSize: number;
  totalRows: number;
  onPageChange: (page: number) => void;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string;
  isLoading?: boolean;
  emptyMessage?: string;
  showTotalsRow?: boolean;
  pagination?: DataTablePagination;
  onRowClick?: (row: T) => void;
  /** Optional mobile card renderer shown below md (<768px) instead of wide horizontal table scroll. */
  renderMobileCard?: (row: T) => ReactNode;
  className?: string;
}

/**
 * Reusable DataTable shell per PRD §7.4:
 * sticky header, 40px rows, no zebra striping, hover highlight, right-aligned numerics, pinned totals row.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  isLoading = false,
  emptyMessage = 'No matching records.',
  showTotalsRow = false,
  pagination,
  onRowClick,
  renderMobileCard,
  className,
}: DataTableProps<T>) {
  const totalPages = pagination
    ? Math.max(1, Math.ceil(pagination.totalRows / pagination.pageSize))
    : 1;

  const isMobile = useIsMobile();
  const showMobileCards = Boolean(renderMobileCard && isMobile);

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {showMobileCards && renderMobileCard ? (
        <div className="divide-y divide-border/80">
          {isLoading ? (
            <div className="space-y-3 p-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={`mob-skeleton-${idx}`} className="h-24 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-text-muted">{emptyMessage}</div>
          ) : (
            rows.map((row) => (
              <div
                key={getRowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'p-3.5 transition-colors duration-[var(--duration-fast)]',
                  onRowClick ? 'cursor-pointer active:bg-accent-soft/50' : '',
                )}
              >
                {renderMobileCard(row)}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 z-10 border-b border-border bg-surface-subtle/95 text-[11px] font-semibold tracking-[0.04em] uppercase text-[var(--text-secondary)] backdrop-blur-[2px]">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={cn(
                      'h-10 px-4 font-semibold whitespace-nowrap',
                      getAlignClass(col.align),
                      col.className,
                    )}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-border/80">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`} className="h-11">
                    {columns.map((col) => (
                      <td key={col.key} className="px-4 py-2.5">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-4 py-10 text-center text-text-muted">
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={getRowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'h-11 transition-colors duration-[var(--duration-fast)]',
                      onRowClick
                        ? 'cursor-pointer hover:bg-accent-soft/45'
                        : 'hover:bg-surface-subtle/75',
                    )}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={cn(
                          'px-4 py-2.5 whitespace-nowrap text-text',
                          getAlignClass(col.align, true),
                          col.className,
                        )}
                      >
                        {col.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>

            {showTotalsRow && rows.length > 0 ? (
              <tfoot className="sticky bottom-0 z-10 border-t-2 border-border bg-surface-subtle/95 font-semibold text-text backdrop-blur-[2px]">
                <tr className="h-11">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-4 py-2.5 whitespace-nowrap',
                        getAlignClass(col.align, true),
                        col.className,
                      )}
                    >
                      {col.totalsCell ?? null}
                    </td>
                  ))}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      )}

      {pagination ? (
        <div className="flex flex-col gap-2.5 border-t border-border bg-surface-subtle/40 px-4 py-3 text-[12px] text-text-muted sm:flex-row sm:items-center sm:justify-between">
          <div className="num font-medium text-[var(--text-secondary)]">
            Page {pagination.page} of {totalPages} ({pagination.totalRows} total)
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page >= totalPages}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
