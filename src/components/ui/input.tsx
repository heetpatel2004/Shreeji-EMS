import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  prefixNode?: ReactNode;
  suffixNode?: ReactNode;
}

export function Input({
  id,
  label,
  helperText,
  error,
  prefixNode,
  suffixNode,
  className,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = helperText ? `${inputId}-helper` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-[13px] font-medium text-[var(--text-secondary)]">
          {label}
        </label>
      ) : null}
      <div
        className={cn(
          'flex h-10 sm:h-9 items-center gap-2 rounded-[var(--radius-input)] border bg-surface px-3 shadow-[var(--shadow-control)] transition-colors duration-[var(--duration-fast)] hover:border-[var(--border-strong)] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft',
          error ? 'border-danger' : 'border-border',
        )}
      >
        {prefixNode ? <span className="shrink-0 text-text-muted">{prefixNode}</span> : null}
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={cn(
            'h-full w-full bg-transparent text-[14px] text-text placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
          {...props}
        />
        {suffixNode ? <span className="shrink-0 text-text-muted">{suffixNode}</span> : null}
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
