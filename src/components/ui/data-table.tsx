import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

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
  className,
}: DataTableProps<T>) {
  const totalPages = pagination
    ? Math.max(1, Math.ceil(pagination.totalRows / pagination.pageSize))
    : 1;

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface',
        className,
      )}
    >
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 border-b border-border bg-surface-subtle text-text-muted">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'h-10 px-4 font-medium whitespace-nowrap',
                    getAlignClass(col.align),
                    col.className,
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-border">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`} className="h-10">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-2">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-text-muted">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    'h-10 transition-colors duration-[var(--duration-fast)] hover:bg-surface-subtle',
                    onRowClick ? 'cursor-pointer' : '',
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-4 py-2 whitespace-nowrap text-text',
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
            <tfoot className="sticky bottom-0 z-10 border-t border-border bg-surface-subtle font-semibold text-text">
              <tr className="h-10">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-2 whitespace-nowrap',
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

      {pagination ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[12px] text-text-muted">
          <div className="num">
            Page {pagination.page} of {totalPages} ({pagination.totalRows} total)
          </div>
          <div className="flex items-center gap-1.5">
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
