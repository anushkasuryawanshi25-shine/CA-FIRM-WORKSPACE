import React, { useEffect, useState } from 'react';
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
import { EligibleChecklistSelector } from './EligibleChecklistSelector';
import { getTodayUtcInputValue, toUtcDateInputValue } from './enrollmentConstants';

const ACTION_COPY = {
  PAUSED: {
    title: 'Pause Service Enrollment',
    cta: 'Pause Enrollment',
    variant: 'secondary',
    description:
      'Pausing temporarily suspends this engagement and disables its recurrence schedule while preserving all history.',
  },
  DISCONTINUED: {
    title: 'Discontinue Service Enrollment',
    cta: 'Discontinue Enrollment',
    variant: 'danger',
    description:
      'Discontinuing ends the active mandate non-destructively and pauses recurrence while preserving historical filings and audit logs.',
  },
  ACTIVE_RESUME: {
    title: 'Resume Service Enrollment',
    cta: 'Resume Enrollment',
    variant: 'primary',
    description:
      'Resuming restores this engagement to ACTIVE after revalidating client, service, checklist, and date eligibility.',
  },
  ACTIVE_REACTIVATE: {
    title: 'Reactivate Discontinued Enrollment',
    cta: 'Reactivate Enrollment',
    variant: 'primary',
    description:
      'Reactivating reuses this canonical enrollment record (no duplicate row created) and revalidates service, checklist, dates, and recurrence.',
  },
};

export function ClientServiceStatusDialog({
  open,
  onOpenChange,
  enrollment,
  targetStatus,
  onConfirmStatus,
  submitting = false,
  serverError = null,
}) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [resumeRecurrence, setResumeRecurrence] = useState(true);
  const [checklistTemplateId, setChecklistTemplateId] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open || !enrollment) return;
    setStartDate(toUtcDateInputValue(enrollment.startDate) || getTodayUtcInputValue());
    if (targetStatus === 'DISCONTINUED') {
      setEndDate(toUtcDateInputValue(enrollment.endDate) || getTodayUtcInputValue());
    } else if (targetStatus === 'ACTIVE' && enrollment.status === 'DISCONTINUED') {
      const existingEnd = toUtcDateInputValue(enrollment.endDate);
      const today = getTodayUtcInputValue();
      setEndDate(existingEnd && existingEnd < today ? '' : existingEnd);
    } else {
      setEndDate(toUtcDateInputValue(enrollment.endDate));
    }
    setResumeRecurrence(true);
    setChecklistTemplateId(enrollment.checklistTemplateId || '');
    setReason('');
  }, [open, enrollment, targetStatus]);

  if (!enrollment || !targetStatus) return null;

  const modeKey =
    targetStatus === 'ACTIVE'
      ? enrollment.status === 'DISCONTINUED'
        ? 'ACTIVE_REACTIVATE'
        : 'ACTIVE_RESUME'
      : targetStatus;
  const copy = ACTION_COPY[modeKey];
  const needsTemplateRevalidation =
    targetStatus === 'ACTIVE' &&
    Boolean(enrollment.checklistTemplate) &&
    !enrollment.checklistTemplate.isActive;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      status: targetStatus,
      reason: reason.trim() || null,
    };

    if (targetStatus === 'DISCONTINUED') {
      payload.endDate = endDate || getTodayUtcInputValue();
    } else if (targetStatus === 'ACTIVE') {
      payload.startDate = startDate;
      payload.endDate = endDate ? endDate : null;
      payload.resumeRecurrence = Boolean(resumeRecurrence);
      if (needsTemplateRevalidation || checklistTemplateId !== (enrollment.checklistTemplateId || '')) {
        payload.checklistTemplateId = checklistTemplateId ? checklistTemplateId : null;
      }
    }

    await onConfirmStatus(payload);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>
            {enrollment.service?.code} — {enrollment.service?.name} ({enrollment.client?.legalName || 'Client'})
          </DialogDescription>
        </DialogHeader>

        <p className="text-xs text-slate-600">{copy.description}</p>

        {serverError && (
          <div className="rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {targetStatus === 'ACTIVE' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Effective Start Date" htmlFor="status-start-date" required>
                <Input
                  id="status-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </FormField>
              <FormField
                label="End Date (Optional)"
                htmlFor="status-end-date"
                hint="Clear to make engagement ongoing."
              >
                <Input
                  id="status-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </FormField>
            </div>
          )}

          {targetStatus === 'DISCONTINUED' && (
            <FormField label="Discontinuation End Date" htmlFor="status-disc-end" required>
              <Input
                id="status-disc-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </FormField>
          )}

          {needsTemplateRevalidation && (
            <FormField label="Revalidate Checklist Template">
              <EligibleChecklistSelector
                serviceId={enrollment.serviceId}
                selectedTemplateId={checklistTemplateId}
                initialTemplate={enrollment.checklistTemplate}
                onChangeTemplateId={setChecklistTemplateId}
              />
            </FormField>
          )}

          {targetStatus === 'ACTIVE' && enrollment.recurrenceRule && (
            <label className="flex items-center gap-2 rounded-md border border-line bg-slate-50/70 p-3 text-xs text-navy cursor-pointer">
              <input
                type="checkbox"
                checked={resumeRecurrence}
                onChange={(e) => setResumeRecurrence(e.target.checked)}
                className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
              />
              <span>Re-enable {enrollment.recurrenceRule.frequency.toLowerCase()} recurrence configuration</span>
            </label>
          )}

          <FormField label="Audit Reason (Optional)" htmlFor="status-reason">
            <Input
              id="status-reason"
              placeholder="Reason recorded in compliance audit trail..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={copy.variant} loading={submitting}>
              {copy.cta}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
