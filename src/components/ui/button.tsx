import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[var(--radius-input)] font-medium transition-all duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:translate-y-px disabled:pointer-events-none disabled:opacity-50 cursor-pointer whitespace-nowrap select-none',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-surface shadow-[var(--shadow-control)] hover:bg-accent-hover',
        secondary:
          'border border-border bg-surface text-text shadow-[var(--shadow-control)] hover:border-[var(--border-strong)] hover:bg-surface-subtle',
        ghost:
          'bg-transparent text-[var(--text-secondary)] hover:bg-surface-subtle hover:text-text',
        danger: 'bg-danger text-surface shadow-[var(--shadow-control)] hover:opacity-92',
      },
      size: {
        sm: 'h-8 px-3 text-[13px]',
        md: 'h-10 px-4 text-[14px] sm:h-9',
        lg: 'h-11 px-5 text-[14px]',
        icon: 'h-10 w-10 sm:h-9 sm:w-9',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  isLoading = false,
  disabled,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
    </button>
  );
}
