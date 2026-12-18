import React from 'react';
import { History } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/common/FeedbackStates';
import { formatUtcDateTime } from './documentRequestConstants';

const ACTION_BADGE = {
  DOCUMENT_REQUEST_CREATED: 'primary',
  DOCUMENT_REQUEST_UPDATED: 'neutral',
  DOCUMENT_REQUEST_CANCELLED: 'danger',
  DOCUMENT_REQUEST_REASSIGNED: 'warning',
  REQUEST_ITEM_ADDED: 'teal',
  REQUEST_ITEM_UPDATED: 'neutral',
  REQUEST_ITEM_REMOVED: 'danger',
  REQUEST_ITEMS_REORDERED: 'neutral',
};

export function DocumentRequestActivityTimeline({ history = [] }) {
  if (!history || history.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No audit activity recorded"
        description="Request creation, requirement edits, reassignments, and cancellations appear here chronologically."
      />
    );
  }

  return (
    <ol className="space-y-3">
      {history.map((entry) => (
        <li key={entry.id} className="rounded-md border border-line bg-slate-50/60 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge variant={ACTION_BADGE[entry.action] || 'neutral'}>
                {entry.action}
              </StatusBadge>
              <span className="font-semibold text-navy">{entry.summary}</span>
            </div>
            <span className="text-[11px] text-slate-500 tabular-nums">
              {formatUtcDateTime(entry.createdAt)}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
            <span>
              Actor: <strong className="text-navy">{entry.actor?.fullName || 'System'}</strong>
              {entry.actor?.role ? ` (${entry.actor.role})` : ''}
            </span>
            {entry.details?.reason && (
              <span>
                Reason: <span className="italic text-navy">{entry.details.reason}</span>
              </span>
            )}
            {entry.details?.transferSource && (
              <span>
                Source: <span className="font-mono text-navy">{entry.details.transferSource}</span>
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
