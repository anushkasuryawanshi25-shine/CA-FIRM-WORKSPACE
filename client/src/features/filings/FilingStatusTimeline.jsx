import React from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';
import {
  formatFilingStatusLabel,
  formatUtcDateTime,
  getFilingStatusVariant,
} from './filingConstants';

function renderInternalConfirmationTag(meta) {
  if (!meta) return null;
  if (meta.manualBypassDocumentCollection) {
    return 'Manual doc-collection bypass reason recorded';
  }
  if (meta.confirmationType === 'MANUAL_DOCUMENT_READINESS') {
    return 'Manual document readiness confirmed';
  }
  if (meta.confirmationType === 'MANUAL_PREPARATION_COMPLETE') {
    return 'Manual preparation completion confirmed';
  }
  if (meta.confirmationType === 'MANUAL_EXTERNAL_SUBMISSION') {
    return 'Manual external submission confirmed';
  }
  if (meta.confirmationType === 'MANUAL_FILING_WORK_COMPLETE') {
    return 'Manual work completion confirmed';
  }
  if (meta.heldFromStatus) {
    return `Held from ${formatFilingStatusLabel(meta.heldFromStatus)}`;
  }
  if (meta.resumedFromHoldTo) {
    return `Resumed to ${formatFilingStatusLabel(meta.resumedFromHoldTo)}`;
  }
  if (meta.reopenedFromStatus) {
    return `Reopened (${meta.preservedFilingPeriodKey})`;
  }
  return null;
}

export function FilingStatusTimeline({ history = [], clientSafe = false, designatedReviewerId = null }) {
  if (!Array.isArray(history) || history.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-line px-4 py-6 text-center text-xs text-slate-500">
        No status history entries recorded yet.
      </div>
    );
  }

  return (
    <ol className="space-y-3" aria-label="Filing status history timeline">
      {history.map((entry, idx) => {
        const confirmationTag = !clientSafe ? renderInternalConfirmationTag(entry.metadata) : null;
        const actingReviewerDiffered =
          !clientSafe &&
          entry.metadata?.reviewOutcome &&
          designatedReviewerId &&
          entry.changedBy?.id &&
          entry.changedBy.id !== designatedReviewerId;

        return (
          <li
            key={entry.id || `${entry.toStatus}-${idx}`}
            className="relative rounded-lg border border-line bg-surface p-3.5"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {entry.fromStatus ? (
                  <>
                    <StatusBadge variant={getFilingStatusVariant(entry.fromStatus)}>
                      {formatFilingStatusLabel(entry.fromStatus)}
                    </StatusBadge>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </>
                ) : (
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Initial
                  </span>
                )}
                <StatusBadge variant={getFilingStatusVariant(entry.toStatus)} dot>
                  {formatFilingStatusLabel(entry.toStatus)}
                </StatusBadge>

                {confirmationTag && (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    <CheckCircle2 className="h-3 w-3 text-teal" aria-hidden="true" />
                    {confirmationTag}
                  </span>
                )}
              </div>

              <span className="inline-flex items-center gap-1 text-xs text-slate-500 tabular-nums">
                <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                {formatUtcDateTime(entry.createdAt)}
              </span>
            </div>

            {!clientSafe && entry.reason && (
              <p className="mt-2 rounded bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                <span className="font-semibold text-navy">Reason:</span> {entry.reason}
              </p>
            )}

            {!clientSafe &&
              (entry.metadata?.clearedAssignedStaffId || entry.metadata?.clearedReviewerAdminId) && (
                <div className="mt-2 rounded border border-amber-200 bg-warning-soft/50 px-2.5 py-1.5 text-xs text-slate-700">
                  <strong className="text-navy">Reopen recovery cleanup:</strong>{' '}
                  {entry.metadata?.clearedAssignedStaffId && (
                    <span>
                      Retained assigned staff cleared ({entry.metadata.staffClearReason || 'ineligible'}).{' '}
                    </span>
                  )}
                  {entry.metadata?.clearedReviewerAdminId && (
                    <span>
                      Retained reviewer Admin cleared ({entry.metadata.reviewerClearReason || 'ineligible'}).
                    </span>
                  )}
                </div>
              )}

            {!clientSafe && (entry.changedBy || entry.metadata?.reviewOutcome) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                {entry.changedBy && (
                  <span>
                    <strong className="text-slate-600">Actor:</strong> {entry.changedBy.fullName} ({entry.changedBy.role})
                  </span>
                )}
                {entry.metadata?.reviewOutcome && (
                  <span>
                    <strong className="text-slate-600">Review outcome:</strong> {entry.metadata.reviewOutcome}
                    {actingReviewerDiffered ? ' (Acting CA Admin differed from designated reviewer)' : ''}
                  </span>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
