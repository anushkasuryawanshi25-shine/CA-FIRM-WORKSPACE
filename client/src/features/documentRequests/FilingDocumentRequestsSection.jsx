import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FolderOpen, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createDocumentRequestRequest,
  documentRequestKeys,
  fetchFilingDocumentRequestsRequest,
  invalidateDocumentRequestQueries,
} from '@/api/documentRequests.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { DocumentRequestsTableSection } from './DocumentRequestsTableSection';
import { DocumentRequestFormDialog } from './DocumentRequestFormDialog';
import { STAFF_CREATABLE_FILING_STATUSES } from './documentRequestConstants';

export function FilingDocumentRequestsSection({ filing, role = 'ADMIN', actorScope }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const isAdmin = role === 'ADMIN';
  const isStaff = role === 'STAFF';
  const isClient = role === 'CLIENT';
  const actorStaffProfileId = user?.staffProfile?.id || null;

  const basePath = isClient
    ? '/client/document-requests'
    : isAdmin
      ? '/admin/document-requests'
      : '/staff/document-requests';

  const listParams = { page, limit: 10, sortBy: 'dueDate', sortOrder: 'asc' };

  const requestsQuery = useQuery({
    queryKey: documentRequestKeys.filingList(filing.id, actorScope, listParams),
    queryFn: ({ signal }) => fetchFilingDocumentRequestsRequest(filing.id, listParams, { signal }),
    enabled: Boolean(filing?.id),
    placeholderData: (prev) => prev,
  });

  const createMutation = useMutation({
    mutationFn: (payload) => createDocumentRequestRequest(payload),
    onSuccess: async (created) => {
      toast.success('Document request created for filing');
      setCreateOpen(false);
      await invalidateDocumentRequestQueries(queryClient, {
        requestId: created?.id,
        clientId: filing.clientId,
        filingId: filing.id,
      });
    },
  });

  const requests = requestsQuery.data?.documentRequests || [];
  const counts = requestsQuery.data?.counts || {
    total: 0,
    open: 0,
    overdue: 0,
    assignmentRequired: 0,
    totalRequirements: 0,
  };
  const pagination = requestsQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const clientInactive = filing.client?.status === 'INACTIVE';
  const filingAllowsCreate = STAFF_CREATABLE_FILING_STATUSES.has(filing.status);
  const staffOwnsFiling = Boolean(actorStaffProfileId && filing.assignedStaffId === actorStaffProfileId);
  const canStaffCreate = Boolean(isStaff && !clientInactive && filingAllowsCreate && staffOwnsFiling);

  let staffCreateBlockedReason = null;
  if (isStaff) {
    if (clientInactive) {
      staffCreateBlockedReason = 'Client is INACTIVE — request creation disabled.';
    } else if (!filing.assignedStaffId) {
      staffCreateBlockedReason = 'Admin must assign an eligible staff member to this filing before document requests can be created.';
    } else if (!staffOwnsFiling) {
      staffCreateBlockedReason = 'Only the staff member currently assigned to this filing can create filing-specific requests.';
    } else if (!filingAllowsCreate) {
      staffCreateBlockedReason = `New requests cannot be created while filing is in ${filing.status.replace(/_/g, ' ')} state.`;
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
            {isClient ? 'Requested Documents for This Filing' : `Filing Document Requests (${counts.total})`}
          </CardTitle>
          <CardDescription>
            {isClient
              ? 'Client-safe document requests and specifications linked to this compliance filing.'
              : isAdmin
                ? 'Monitor filing document requests. Ownership automatically syncs with filing staff assignment.'
                : 'Manage filing-specific document requests and requirements.'}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge variant="neutral" className="tabular-nums">
            {counts.open} Open • {counts.totalRequirements} Active Requirements
          </StatusBadge>
          {counts.overdue > 0 && (
            <StatusBadge variant="danger" className="tabular-nums">
              {counts.overdue} Overdue
            </StatusBadge>
          )}
          {!isClient && counts.assignmentRequired > 0 && (
            <StatusBadge variant="warning" className="tabular-nums">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {counts.assignmentRequired} Need Assignment
            </StatusBadge>
          )}
          {canStaffCreate && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                createMutation.reset();
                setCreateOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Filing Request
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {isStaff && !canStaffCreate && staffCreateBlockedReason && (
          <div className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs text-slate-600">
            {staffCreateBlockedReason}
          </div>
        )}

        {isAdmin && counts.assignmentRequired > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              One or more open requests on this filing need responsible staff assignment recovery. Assign or reassign this filing above to restore ownership automatically.
            </span>
          </div>
        )}

        <DocumentRequestsTableSection
          requests={requests}
          pagination={pagination}
          isLoading={requestsQuery.isLoading}
          isError={requestsQuery.isError}
          error={requestsQuery.error}
          onRetry={() => requestsQuery.refetch()}
          onPageChange={setPage}
          role={role}
          actorStaffProfileId={actorStaffProfileId}
          basePath={basePath}
          clientBasePath={isAdmin ? '/admin/clients' : '/staff/clients'}
          filingBasePath={isAdmin ? '/admin/filings' : '/staff/filings'}
          hideClientColumn
          hideFilingColumn
        />

        {canStaffCreate && (
          <DocumentRequestFormDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            fixedFiling={filing}
            fixedClient={filing.client}
            onSubmit={(payload) => createMutation.mutateAsync(payload)}
            isSubmitting={createMutation.isPending}
            serverError={createMutation.error}
          />
        )}
      </CardContent>
    </Card>
  );
}
