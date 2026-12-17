import React from 'react';
import { Link } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { formatServiceCategory, formatServiceFrequency } from '../services/serviceConstants';
import {
  EFFECTIVE_STATE_BADGE,
  ENROLLMENT_STATUS_BADGE,
  formatRecurrenceSchedule,
  formatUtcDateDDMMMYYYY,
} from './enrollmentConstants';

export function ClientServiceDetailsDialog({
  open,
  onOpenChange,
  enrollment,
  basePath = '/admin',
}) {
  if (!enrollment) return null;

  const effMeta = EFFECTIVE_STATE_BADGE[enrollment.effectiveState] || {
    label: enrollment.effectiveState,
    variant: 'neutral',
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enrollment Details</DialogTitle>
          <DialogDescription>
            {enrollment.client?.clientCode} — {enrollment.client?.legalName}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-navy">
              {enrollment.service?.code}
            </span>
            <StatusBadge variant={ENROLLMENT_STATUS_BADGE[enrollment.status] || 'neutral'} dot>
              {enrollment.status}
            </StatusBadge>
            <StatusBadge variant={effMeta.variant}>{effMeta.label}</StatusBadge>
            <StatusBadge variant="primary">
              {formatServiceCategory(enrollment.service?.category)}
            </StatusBadge>
          </div>

          {enrollment.effectiveNote && (
            <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-warning">
              <strong>Operational Eligibility Note:</strong> {enrollment.effectiveNote}
            </div>
          )}

          <div className="space-y-2 rounded-md border border-line bg-slate-50/50 p-3">
            <div className="flex justify-between gap-4 border-b border-line pb-1.5">
              <span className="text-slate-500">Service</span>
              <span className="font-medium text-navy text-right">{enrollment.service?.name}</span>
            </div>
            <div className="flex justify-between gap-4 border-b border-line pb-1.5">
              <span className="text-slate-500">Start Date</span>
              <span className="font-medium text-navy">{formatUtcDateDDMMMYYYY(enrollment.startDate)}</span>
            </div>
            <div className="flex justify-between gap-4 border-b border-line pb-1.5">
              <span className="text-slate-500">End Date</span>
              <span className="font-medium text-navy">
                {enrollment.endDate ? formatUtcDateDDMMMYYYY(enrollment.endDate) : 'Ongoing'}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-line pb-1.5">
              <span className="text-slate-500">Checklist Template</span>
              <span className="font-medium text-navy text-right">
                {enrollment.checklistTemplate ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Link
                      to={`${basePath}/checklists/${enrollment.checklistTemplate.id}`}
                      onClick={() => onOpenChange(false)}
                      className="text-primary hover:underline"
                    >
                      {enrollment.checklistTemplate.name}
                    </Link>
                    {!enrollment.checklistTemplate.isActive && (
                      <StatusBadge variant="warning">Inactive</StatusBadge>
                    )}
                  </span>
                ) : (
                  'No checklist template'
                )}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Schedule</span>
              <span className="font-medium text-navy text-right">{formatRecurrenceSchedule(enrollment)}</span>
            </div>
          </div>

          {enrollment.recurrenceRule && (
            <div className="space-y-1.5 rounded-md border border-line p-3">
              <h4 className="font-semibold text-navy">Recurrence Scheduling Parameters</h4>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-slate-500">Frequency:</span>{' '}
                  <span className="font-medium text-navy">
                    {formatServiceFrequency(enrollment.recurrenceRule.frequency)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Trigger Day:</span>{' '}
                  <span className="font-medium text-navy">Day {enrollment.recurrenceRule.generationDayOfMonth}</span>
                </div>
                <div>
                  <span className="text-slate-500">Internal Offset:</span>{' '}
                  <span className="font-medium text-navy">+{enrollment.recurrenceRule.internalDueDayOffset}d</span>
                </div>
                <div>
                  <span className="text-slate-500">Statutory Offset:</span>{' '}
                  <span className="font-medium text-navy">+{enrollment.recurrenceRule.statutoryDueDayOffset}d</span>
                </div>
                <div>
                  <span className="text-slate-500">Last Period:</span>{' '}
                  <span className="font-medium text-navy">
                    {enrollment.recurrenceRule.lastGeneratedPeriodKey || 'Not yet run'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Historical Filings:</span>{' '}
                  <span className="font-medium text-navy">{enrollment.filingsCount ?? 0}</span>
                </div>
              </div>
            </div>
          )}

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Internal Notes</p>
            <p className="mt-1 rounded-md border border-line bg-slate-50 px-3 py-2 text-slate-700 whitespace-pre-wrap">
              {enrollment.notes || 'No internal enrollment notes recorded.'}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
