import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Entity label (e.g. "November 2026 Payroll — 80 employees"). */
  entityLabel?: string;
  /** Formatted INR amount shown prominently before confirming financial/destructive actions. */
  amountLabel?: string;
  /** When provided, the user must type this exact phrase before confirming. */
  requireTypedText?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'accent' | 'danger';
  isSubmitting?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  entityLabel,
  amountLabel,
  requireTypedText,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  isSubmitting = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setTyped('');
    }
    onOpenChange(nextOpen);
  };

  const canConfirm = !requireTypedText || typed.trim() === requireTypedText;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span
              className={
                tone === 'danger'
                  ? 'inline-flex h-8 w-8 items-center justify-center rounded-full bg-danger-soft text-danger'
                  : 'inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-accent'
              }
            >
              <AlertTriangle aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <DialogTitle>{title}</DialogTitle>
          </div>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {entityLabel || amountLabel ? (
          <div className="mt-4 flex flex-col gap-1 rounded-[var(--radius-card)] border border-border bg-surface-subtle p-3">
            {entityLabel ? (
              <div className="text-[13px] font-medium text-text">{entityLabel}</div>
            ) : null}
            {amountLabel ? (
              <div className="num text-[20px] font-semibold text-text">{amountLabel}</div>
            ) : null}
          </div>
        ) : null}

        {requireTypedText ? (
          <div className="mt-4">
            <Input
              label={`Type "${requireTypedText}" to confirm`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={requireTypedText}
            />
          </div>
        ) : null}

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => handleOpenChange(false)}
            disabled={isSubmitting}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            disabled={!canConfirm || isSubmitting}
            isLoading={isSubmitting}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
