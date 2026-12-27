import React from 'react';
import { AlertTriangle, CheckSquare, FileText, FolderClock, UserCog } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';

export function DocumentRequestSummaryCards({ counts, role = 'STAFF', scopeLabel = 'Across authorized scope' }) {
  const isClient = role === 'CLIENT';
  const activeRequests =
    (counts?.open ?? 0) + (counts?.partiallySubmitted ?? 0) + (counts?.underReview ?? 0);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span className="font-semibold uppercase tracking-wide">Total Requests</span>
            <FileText className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
            {counts?.total ?? 0}
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-secondary">{scopeLabel}</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span className="font-semibold uppercase tracking-wide">Active / Overdue</span>
            <FolderClock className="h-[18px] w-[18px] text-warning" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
            {activeRequests}
            <span className="ml-2 text-sm font-semibold text-danger">
              ({counts?.overdue ?? 0} overdue)
            </span>
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-secondary">
            {counts?.open ?? 0} open • {counts?.partiallySubmitted ?? 0} partial • {counts?.underReview ?? 0} in review • {counts?.completed ?? 0} completed • {counts?.cancelled ?? 0} cancelled
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span className="font-semibold uppercase tracking-wide">Active Requirements</span>
            <CheckSquare className="h-[18px] w-[18px] text-teal" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
            {counts?.totalRequirements ?? 0}
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-secondary">
            {counts?.mandatoryRequirements ?? 0} mandatory • {counts?.optionalRequirements ?? 0} optional
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span className="font-semibold uppercase tracking-wide">
              {isClient ? 'Overdue Items' : 'Recovery Needed'}
            </span>
            {isClient ? (
              <AlertTriangle className="h-[18px] w-[18px] text-danger" aria-hidden="true" />
            ) : (
              <UserCog className="h-[18px] w-[18px] text-warning" aria-hidden="true" />
            )}
          </div>
          <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
            {isClient ? counts?.overdueRequirements ?? 0 : counts?.assignmentRequired ?? 0}
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-secondary">
            {isClient
              ? 'Active requirements past effective due date'
              : 'Active requests missing eligible Staff ownership'}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
