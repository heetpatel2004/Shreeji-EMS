import { Calendar } from 'lucide-react';
import { useId } from 'react';
import { cn } from '@/lib/utils';

export interface DatePickerProps {
  id?: string;
  label?: string;
  /** Authoritative business date in YYYY-MM-DD format (Asia/Kolkata). */
  value: string;
  onChange: (nextDate: string) => void;
  min?: string;
  max?: string;
  helperText?: string;
  error?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export function DatePicker({
  id,
  label,
  value,
  onChange,
  min,
  max,
  helperText,
  error,
  disabled = false,
  name,
  className,
}: DatePickerProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = helperText ? `${inputId}-helper` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-[13px] font-medium text-text">
          {label}
        </label>
      ) : null}
      <div
        className={cn(
          'flex h-10 sm:h-9 items-center gap-2 rounded-[var(--radius-input)] border bg-surface px-3 shadow-[var(--shadow-control)] transition-colors duration-[var(--duration-fast)] hover:border-[var(--border-strong)] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft',
          error ? 'border-danger' : 'border-border',
          className,
        )}
      >
        <Calendar
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-text-muted"
          strokeWidth={1.5}
        />
        <input
          id={inputId}
          name={name}
          type="date"
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className="h-full w-full bg-transparent font-mono text-[13px] text-text focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>
      {error ? (
        <p id={errorId} className="text-[12px] text-danger" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="text-[12px] text-text-muted">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
