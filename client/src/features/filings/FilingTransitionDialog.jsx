import React, { useEffect, useState } from 'react';
import { AlertCircle, Info, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { useAuth } from '@/features/auth/AuthContext';
import { FilingTaskAdvisory } from './FilingTaskAdvisory';
import {
  CONFIRMATION_CONTROL_COPY,
  formatFilingStatusLabel,
  formatUtcDateTime,
  getFilingStatusVariant,
  getTodayUtcInputValue,
  isFutureUtcDate,
  isValidIsoCalendarDate,
} from './filingConstants';

export function FilingTransitionDialog({
  open,
  onOpenChange,
  filing,
  action,
  onSubmitTransition,
  onRefreshFiling,
  submitting = false,
  serverError = null,
}) {
  const { user } = useAuth();
  const actorScope = `${user?.role || 'STAFF'}:${user?.id || 'anon'}`;
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [filedAt, setFiledAt] = useState(getTodayUtcInputValue());
  const [validationError, setValidationError] = useState(null);
  const [refreshedNotice, setRefreshedNotice] = useState(null);

  useEffect(() => {
    if (!open || !action) return;
    setReason('');
    setConfirmed(false);
    setFiledAt(getTodayUtcInputValue());
    setValidationError(null);
    setRefreshedNotice(null);
  }, [open, action?.toStatus, action?.actionType]);

  if (!filing || !action) return null;

  const currentAvailableEntry = Array.isArray(filing.availableTransitions)
    ? filing.availableTransitions.find((t) => t.toStatus === action.toStatus)
    : action;
  const actionStillExecutable = Boolean(currentAvailableEntry && currentAvailableEntry.canExecuteNow);
  const actionNoLongerValidReason = !currentAvailableEntry
    ? `This transition is no longer available because the filing moved to ${formatFilingStatusLabel(filing.status)}.`
    : !currentAvailableEntry.canExecuteNow
      ? currentAvailableEntry.blockedReason || `Action is currently blocked (${currentAvailableEntry.blockedCode || 'PREREQUISITE'}).`
      : null;

  const confirmationCopy = action.requiredConfirmationField
    ? CONFIRMATION_CONTROL_COPY[action.requiredConfirmationField]
    : null;

  const trimmedReason = reason.trim();
  const isReasonValid = !action.reasonRequired || trimmedReason.length > 0;
  const isConfirmationValid = !action.requiredConfirmationField || confirmed === true;
  const isDateValid =
    !action.requiresFiledAt ||
    (isValidIsoCalendarDate(filedAt) && !isFutureUtcDate(filedAt));

  const isFormValid = isReasonValid && isConfirmationValid && isDateValid;

  const isStaleConflict =
    serverError?.code === 'STALE_STATUS_CONFLICT' ||
    serverError?.code === 'STALE_FILING_CONFLICT' ||
    serverError?.code === 'CONCURRENT_FILING_CONFLICT';

  const handleSubmit = (e) => {
    e.preventDefault();

    if (action.reasonRequired && !trimmedReason) {
      setValidationError('Provide a meaningful reason before submitting this workflow action.');
      return;
    }
    if (action.requiredConfirmationField && !confirmed) {
      setValidationError('You must explicitly check the confirmation box to proceed.');
      return;
    }
    if (action.requiresFiledAt) {
      if (!isValidIsoCalendarDate(filedAt)) {
        setValidationError('Enter a valid external filing date in YYYY-MM-DD format.');
        return;
      }
      if (isFutureUtcDate(filedAt)) {
        setValidationError('External filing date cannot be in the future.');
        return;
      }
    }

    setValidationError(null);
    const payload = {
      expectedCurrentStatus: filing.status,
      expectedUpdatedAt: filing.updatedAt,
      toStatus: action.toStatus,
    };
    if (trimmedReason) {
      payload.reason = trimmedReason;
    }
    if (action.requiredConfirmationField) {
      payload[action.requiredConfirmationField] = true;
    }
    if (action.requiresFiledAt) {
      payload.filedAt = filedAt.trim();
    }

    onSubmitTransition(payload);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{action.label}</DialogTitle>
          <DialogDescription>
            Confirm transition for {filing.service?.name} ({filing.periodLabel}).
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-slate-50 px-3 py-2 text-xs">
          <span className="text-slate-500">Transition:</span>
          <StatusBadge variant={getFilingStatusVariant(filing.status)}>
            {formatFilingStatusLabel(filing.status)}
          </StatusBadge>
          <span className="text-slate-400">→</span>
          <StatusBadge variant={getFilingStatusVariant(action.toStatus)} dot>
            {formatFilingStatusLabel(action.toStatus)}
          </StatusBadge>
        </div>

        {/* Action-specific factual contextual guidance */}
        {action.toStatus === 'CANCELLED' && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Cancelling preserves the filing record, metadata, unique period key, and complete audit/status history. Cancelled filings are never permanently deleted and may be reopened later by an Admin if enrollment conditions remain valid.
            </span>
          </div>
        )}

        {action.actionType === 'REOPEN_FILING' && (
          <div className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Reopening returns this exact existing filing record to Created status with its original period key ({filing.filingPeriodKey}) and history intact.
            </span>
          </div>
        )}

        {action.actionType === 'BYPASS_DOCUMENTS_FOR_PREPARATION' && (
          <div className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Explain clearly why client document collection is unnecessary for this filing (for example, nil return or records already complete).
            </span>
          </div>
        )}

        {refreshedNotice && !serverError && (
          <div className="rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700">
            {refreshedNotice}
          </div>
        )}

        <FilingTaskAdvisory
          filingId={filing.id}
          actorScope={actorScope}
          targetStatus={action.toStatus}
          variant="dialog"
        />

        {action.toStatus === 'READY_FOR_PREPARATION' &&
          filing.documentCollectionSummary?.hasOutstandingDocuments && (
            <div
              className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-amber-950"
              role="note"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Outstanding Filing Documents Advisory</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {(filing.documentCollectionSummary.warnings || []).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-amber-900">
                  You may still proceed if you confirm manual readiness below with a clear reason.
                </p>
              </div>
            </div>
          )}

        {actionNoLongerValidReason && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/60 p-3 text-xs text-navy" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{actionNoLongerValidReason}</span>
          </div>
        )}

        {(validationError || serverError) && (
          <div className="space-y-2 rounded-md border border-red-200 bg-danger-soft/60 p-3 text-xs text-danger" role="alert">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">{validationError || serverError?.message}</p>
                {isStaleConflict && (
                  <p className="text-slate-700">
                    Another user or request updated this filing. Refresh the latest filing state, verify available actions, and retry manually.
                  </p>
                )}
              </div>
            </div>
            {isStaleConflict && onRefreshFiling && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  const latest = await onRefreshFiling();
                  if (latest) {
                    setRefreshedNotice(
                      `Refreshed latest state (${formatFilingStatusLabel(latest.status)}, updated: ${formatUtcDateTime(latest.updatedAt)}). Review before confirming.`
                    );
                  }
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Latest Filing State
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {action.requiresFiledAt && (
            <FormField
              label="Actual External Filing Date"
              htmlFor="transition-filed-at"
              required
              hint={`Defaults to today's UTC date (${getTodayUtcInputValue()}). Future dates are rejected.`}
              error={isFutureUtcDate(filedAt) ? 'External filing date cannot be in the future' : undefined}
            >
              <Input
                id="transition-filed-at"
                type="date"
                max={getTodayUtcInputValue()}
                value={filedAt}
                disabled={submitting}
                onChange={(e) => setFiledAt(e.target.value)}
              />
            </FormField>
          )}

          {confirmationCopy && (
            <div className="space-y-2 rounded-md border border-line bg-slate-50/80 p-3">
              <label className="flex items-start gap-2.5 text-xs font-medium text-navy cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={submitting}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span>{confirmationCopy.label}</span>
              </label>
              <p className="pl-6 text-[11px] text-slate-500">{confirmationCopy.note}</p>
            </div>
          )}

          <FormField
            label={action.reasonRequired ? 'Transition Reason / Remarks' : 'Remarks (Optional)'}
            htmlFor="transition-reason"
            required={action.reasonRequired}
          >
            <textarea
              id="transition-reason"
              rows={3}
              maxLength={1000}
              value={reason}
              disabled={submitting}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                action.reasonRequired
                  ? 'Enter a clear, non-empty reason (recorded permanently in filing status history)...'
                  : 'Optional note for status history...'
              }
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={action.toStatus === 'CANCELLED' ? 'danger' : 'primary'}
              loading={submitting}
              disabled={!isFormValid || !actionStillExecutable}
            >
              {action.label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
