import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/Input';
import { EXCEPTIONAL_CANCEL_REASON_LABELS } from './documentRequestConstants';

export function CancelDocumentRequestDialog({
  open,
  onOpenChange,
  documentRequest,
  isAdminExceptional = false,
  onSubmit,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setLocalError(null);
  }, [open, documentRequest?.id]);

  const isStaleConflict =
    serverError?.code === 'STALE_DOCUMENT_REQUEST_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT';

  const exceptionReasons = documentRequest?.permissions?.exceptionalCancelReasons || [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    if (reason.trim().length < 5) {
      setLocalError('Cancellation reason must be at least 5 characters');
      return;
    }
    await onSubmit({
      expectedUpdatedAt: documentRequest.updatedAt,
      reason: reason.trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isAdminExceptional ? 'Exceptional Governance Cancellation' : 'Cancel Document Request'}
          </DialogTitle>
          <DialogDescription>
            Cancelled document requests are terminal and cannot be reopened.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {isAdminExceptional && exceptionReasons.length > 0 && (
            <div className="rounded-md border border-warning/40 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                Authorized Governance Exception
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                {exceptionReasons.map((code) => (
                  <li key={code}>{EXCEPTIONAL_CANCEL_REASON_LABELS[code] || code}</li>
                ))}
              </ul>
            </div>
          )}

          {(localError || serverError) && (
            <div className="rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger space-y-2">
              <p>{localError || serverError?.message}</p>
              {isStaleConflict && onRefreshLatest && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    await onRefreshLatest();
                    onOpenChange(false);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh Latest Details
                </Button>
              )}
            </div>
          )}

          <FormField label="Cancellation Reason" htmlFor="cancel-dr-reason" required>
            <textarea
              id="cancel-dr-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              placeholder="Explain why this document request is being cancelled..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Keep Request Open
            </Button>
            <Button type="submit" variant="danger" loading={isSubmitting}>
              Confirm Cancellation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
