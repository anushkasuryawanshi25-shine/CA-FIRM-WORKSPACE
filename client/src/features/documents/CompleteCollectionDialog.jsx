import React, { useEffect, useState } from 'react';
import { CheckCircle2, Info, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/Input';

export function CompleteCollectionDialog({
  open,
  onOpenChange,
  documentRequest,
  onComplete,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const [confirmWaive, setConfirmWaive] = useState(false);
  const [waiverReason, setWaiverReason] = useState('');
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setConfirmWaive(false);
    setWaiverReason('');
    setNotes('');
    setLocalError(null);
  }, [open, documentRequest?.id]);

  if (!documentRequest) return null;

  const progress = documentRequest.collectionProgress || {};
  const unresolvedOptional = (documentRequest.items || []).filter(
    (item) => !item.isMandatory && item.status !== 'ACCEPTED'
  );
  const requiresWaiverConfirmation = Boolean(progress.requiresWaiverConfirmation || unresolvedOptional.length > 0);
  const requiresWaiverReason = Boolean(progress.requiresWaiverReason);

  const isStaleError =
    serverError?.code === 'STALE_DOCUMENT_REQUEST_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);

    if (requiresWaiverConfirmation && !confirmWaive) {
      setLocalError('Confirm waiver of unresolved optional requirements before completing this request.');
      return;
    }
    if (requiresWaiverReason && waiverReason.trim().length < 5) {
      setLocalError('Provide a meaningful waiver reason (at least 5 characters).');
      return;
    }

    await onComplete({
      expectedUpdatedAt: documentRequest.updatedAt,
      confirmWaiveOptionalItems: confirmWaive,
      ...(waiverReason.trim() ? { waiverReason: waiverReason.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Complete Document Collection
          </DialogTitle>
          <DialogDescription>
            Closing this collection marks the request COMPLETED permanently without overwriting waived optional item statuses.
          </DialogDescription>
        </DialogHeader>

        {unresolvedOptional.length > 0 && (
          <div className="rounded-md border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-slate-700 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-navy">
              <Info className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Unresolved Optional Requirements ({unresolvedOptional.length})
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {unresolvedOptional.map((item) => (
                <li key={item.id}>
                  <span className="font-medium text-navy">{item.title}</span> ({item.status.replace(/_/g, ' ')})
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-500">
              These optional items will retain their original statuses and be logged as waived at closure.
            </p>
          </div>
        )}

        {(localError || serverError) && (
          <div className="rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger space-y-2" role="alert">
            <p>{localError || serverError?.message}</p>
            {isStaleError && onRefreshLatest && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await onRefreshLatest();
                  onOpenChange(false);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Latest Details
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {requiresWaiverConfirmation && (
            <label className="flex items-start gap-2.5 rounded-md border border-line bg-slate-50 p-3 text-xs text-navy cursor-pointer">
              <input
                type="checkbox"
                checked={confirmWaive}
                onChange={(e) => setConfirmWaive(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-line text-primary"
              />
              <span>
                Confirm waiving the {unresolvedOptional.length} unresolved optional requirement(s) and completing this collection.
              </span>
            </label>
          )}

          {unresolvedOptional.length > 0 && (
            <FormField
              label={requiresWaiverReason ? 'Waiver Reason' : 'Waiver Reason (Optional)'}
              htmlFor="complete-waiver-reason"
              required={requiresWaiverReason}
            >
              <textarea
                id="complete-waiver-reason"
                rows={2}
                value={waiverReason}
                onChange={(e) => setWaiverReason(e.target.value)}
                maxLength={1000}
                placeholder="Reason optional documents were waived..."
                className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
              />
            </FormField>
          )}

          <FormField label="Closure Note (Optional)" htmlFor="complete-notes">
            <textarea
              id="complete-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="Optional closure note..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Confirm Complete Collection
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
