import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info } from 'lucide-react';
import { fetchFilingTasksRequest, taskKeys } from '@/api/tasks.api';

const ADVISORY_TARGET_STATES = new Set(['UNDER_CA_REVIEW', 'COMPLETED']);

export function FilingTaskAdvisory({
  filingId,
  actorScope,
  targetStatus = null,
  variant = 'detail',
}) {
  const summaryQuery = useQuery({
    queryKey: taskKeys.filingList(filingId, actorScope, { page: 1, limit: 1 }),
    queryFn: ({ signal }) => fetchFilingTasksRequest(filingId, { page: 1, limit: 1 }, { signal }),
    enabled: Boolean(filingId),
  });

  const counts = summaryQuery.data?.counts;
  if (!counts) return null;

  const openCount = counts.open ?? 0;
  const blockedCount = counts.blocked ?? 0;

  if (openCount === 0 && blockedCount === 0) {
    return null;
  }

  if (variant === 'dialog') {
    if (!ADVISORY_TARGET_STATES.has(targetStatus)) {
      return null;
    }

    const actionNoun = targetStatus === 'COMPLETED' ? 'marking this filing completed' : 'submitting for CA review';
    return (
      <div
        className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/60 px-3 py-2 text-xs text-slate-700"
        role="note"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span>
          <strong className="text-navy">Task advisory:</strong>{' '}
          {openCount} open task{openCount === 1 ? '' : 's'}
          {blockedCount > 0 ? ` (including ${blockedCount} blocked)` : ''} remain linked to this filing before{' '}
          {actionNoun}. This is advisory only — filing workflow transitions remain permitted independently.
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-slate-700"
      role="note"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <span>
        <strong className="text-navy">Open task advisory:</strong>{' '}
        {openCount} open task{openCount === 1 ? '' : 's'}
        {blockedCount > 0 ? ` (${blockedCount} blocked)` : ''} remain on this filing ({counts.completionPercentage ?? 0}% complete). Filing review and completion remain unblocked.
      </span>
    </div>
  );
}
