import React from 'react';
import { History } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';
import { formatTaskStatusLabel, formatUtcDateTime, getTaskStatusVariant } from './taskConstants';

export function TaskActivityTimeline({ history = [] }) {
  if (!history || history.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-line p-4 text-xs text-slate-500">
        No task activity recorded yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {history.map((entry, idx) => {
        const details = entry.details || {};
        return (
          <div
            key={entry.id || idx}
            className="flex flex-col gap-1.5 rounded-md border border-line bg-slate-50/70 p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <History className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span className="font-semibold text-navy">{entry.summary}</span>
                {details.toStatus && (
                  <StatusBadge variant={getTaskStatusVariant(details.toStatus)}>
                    {formatTaskStatusLabel(details.toStatus)}
                  </StatusBadge>
                )}
                {details.cleanupMode && <StatusBadge variant="warning">Closed Filing Cleanup</StatusBadge>}
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {formatUtcDateTime(entry.createdAt)}
              </span>
            </div>

            {entry.actor && (
              <p className="text-slate-600">
                By <strong className="text-navy">{entry.actor.fullName}</strong> ({entry.actor.role})
              </p>
            )}

            {details.reason && (
              <p className="rounded border border-line bg-surface px-2.5 py-1.5 text-navy whitespace-pre-wrap">
                Reason: {details.reason}
              </p>
            )}

            {details.clearedIneligibleAssigneeId && (
              <p className="rounded border border-amber-200 bg-warning-soft/50 px-2.5 py-1.5 text-slate-700">
                Retained staff assignee was inactive or unassigned from this client and was automatically unassigned during reopen. Reassign an eligible staff member.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
