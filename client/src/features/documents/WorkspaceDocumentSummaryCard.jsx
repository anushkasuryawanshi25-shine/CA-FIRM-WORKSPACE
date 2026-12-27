import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, FileCheck, FolderArchive, FolderOpen } from 'lucide-react';
import { documentKeys, fetchDocumentsSummaryRequest } from '@/api/documents.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';

export function WorkspaceDocumentSummaryCard({ role = 'CLIENT' }) {
  const { user } = useAuth();
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const isAdmin = role === 'ADMIN';
  const isStaff = role === 'STAFF';
  const isClient = role === 'CLIENT';

  const summaryQuery = useQuery({
    queryKey: documentKeys.summary(actorScope),
    queryFn: ({ signal }) => fetchDocumentsSummaryRequest({ signal }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const reqPath = isClient
    ? '/client/document-requests'
    : isAdmin
      ? '/admin/document-requests'
      : '/staff/document-requests';
  const docPath = isClient ? '/client/documents' : isAdmin ? '/admin/documents' : '/staff/documents';

  if (summaryQuery.isLoading) {
    return (
      <Card>
        <CardContent className="p-5">
          <LoadingState rows={2} />
        </CardContent>
      </Card>
    );
  }

  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <ErrorState
        title="Unable to load document summary"
        message={summaryQuery.error?.message}
        onRetry={() => summaryQuery.refetch()}
      />
    );
  }

  const s = summaryQuery.data;
  const actionNeeded = (s.activeRequirements?.requested || 0) + (s.activeRequirements?.correctionRequired || 0);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderArchive className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
            {isAdmin
              ? 'Firm Document & Collection Overview'
              : isStaff
                ? 'Document Verification & Vault Overview'
                : 'Document Action Center'}
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? 'Live aggregate metrics across active collections, verification queue, and firm vault.'
              : isStaff
                ? 'Separates your personal review workload from all accessible assigned-client documents.'
                : 'Live pending document requests, required corrections, and submitted records.'}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="outline" size="md">
            <Link to={reqPath}>
              <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
              Document Requests
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to={docPath}>
              <FolderArchive className="h-4 w-4 text-primary" aria-hidden="true" />
              Document Vault
            </Link>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {isStaff && s.personalWorkload ? (
            <>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-secondary">
                  <Clock className="h-4 w-4 text-teal" aria-hidden="true" />
                  My Pending Reviews
                </p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-teal tabular-nums">
                  {s.personalWorkload.pendingReviewItems}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  Across {s.personalWorkload.activeRequests} owned active requests
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-secondary">
                  <AlertTriangle className="h-4 w-4 text-danger" aria-hidden="true" />
                  My Awaiting Corrections
                </p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-danger tabular-nums">
                  {s.personalWorkload.correctionRequiredItems}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.personalWorkload.overdueRequirements} overdue items owned
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">
                  Accessible Vault Documents
                </p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.documents?.logicalCount || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.documents?.totalVersions || 0} versions ({s.documents?.standaloneCount || 0} standalone)
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-secondary">
                  <FileCheck className="h-4 w-4 text-success" aria-hidden="true" />
                  Active Mandatory Open
                </p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.activeRequirements?.mandatoryOutstanding || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.requests?.completed || 0} completed requests total
                </p>
              </div>
            </>
          ) : isAdmin ? (
            <>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Active Requests</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.requests?.active || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.requests?.completed || 0} completed • {s.requests?.cancelled || 0} cancelled
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Pending Staff Review</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-teal tabular-nums">
                  {s.activeRequirements?.pendingVerification || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.activeRequirements?.correctionRequired || 0} correction required
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Mandatory Outstanding</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.activeRequirements?.mandatoryOutstanding || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.activeRequirements?.overdue || 0} overdue active items
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Firm Document Vault</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.documents?.logicalCount || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.documents?.totalVersions || 0} versions • {s.governance?.assignmentAttentionCount || 0} recovery alerts
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Uploads Needed</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {actionNeeded}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  Across {s.requests?.active || 0} active requests
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Correction Required</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-danger tabular-nums">
                  {s.activeRequirements?.correctionRequired || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary">Re-upload with instructions</p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Under CA Review</p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-teal tabular-nums">
                  {s.activeRequirements?.pendingVerification || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.activeRequirements?.accepted || 0} accepted in active requests
                </p>
              </div>
              <div className="rounded-lg border border-line bg-slate-50/90 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-secondary">
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                  Stored Documents
                </p>
                <p className="mt-2 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
                  {s.documents?.logicalCount || 0}
                </p>
                <p className="mt-1.5 text-[13px] leading-snug text-secondary tabular-nums">
                  {s.requests?.completed || 0} completed requests
                </p>
              </div>
            </>
          )}
        </div>

        {isAdmin && (s.governance?.assignmentAttentionCount || 0) > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-warning-soft px-4 py-2.5 text-sm text-warning">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              {s.governance.assignmentAttentionCount} active document request(s) require staff assignment recovery.
            </span>
            <StatusBadge variant="warning">Attention Needed</StatusBadge>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
