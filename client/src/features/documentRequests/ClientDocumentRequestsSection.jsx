import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FolderOpen, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createDocumentRequestRequest,
  documentRequestKeys,
  fetchClientDocumentRequestsRequest,
  invalidateDocumentRequestQueries,
} from '@/api/documentRequests.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { DocumentRequestToolbar } from './DocumentRequestToolbar';
import { DocumentRequestsTableSection } from './DocumentRequestsTableSection';
import { DocumentRequestFormDialog } from './DocumentRequestFormDialog';

const CLIENT_SECTION_FILTERS = {
  scope: 'ALL',
  requestType: 'ALL',
  status: 'ALL',
  dueBucket: 'ALL',
  assignedStaffId: '',
  assignmentRequired: 'ALL',
};

export function ClientDocumentRequestsSection({ client, role = 'ADMIN' }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const searchInputRef = useRef(null);
  const [createOpen, setCreateOpen] = useState(false);

  const isAdmin = role === 'ADMIN';
  const isStaff = role === 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const basePath = isAdmin ? '/admin/document-requests' : '/staff/document-requests';
  const clientBasePath = isAdmin ? '/admin/clients' : '/staff/clients';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';
  const isInactiveClient = client?.status === 'INACTIVE';

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_SECTION_FILTERS,
    defaultSort: 'dueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const queryParams = {
    page: filters.state.page,
    limit: 10,
    search: filters.state.appliedSearch || undefined,
    scope: filters.state.filters.scope,
    requestType: filters.state.filters.requestType,
    status: filters.state.filters.status,
    dueBucket: filters.state.filters.dueBucket,
    assignedStaffId: isAdmin && filters.state.filters.assignedStaffId ? filters.state.filters.assignedStaffId : undefined,
    assignmentRequired:
      filters.state.filters.assignmentRequired && filters.state.filters.assignmentRequired !== 'ALL'
        ? filters.state.filters.assignmentRequired
        : undefined,
    sortBy,
    sortOrder,
  };

  const clientQueryKey = documentRequestKeys.clientList(client.id, actorScope, queryParams);
  useCancelStaleQuery(clientQueryKey, Boolean(client?.id));

  const requestsQuery = useQuery({
    queryKey: clientQueryKey,
    queryFn: ({ signal }) => fetchClientDocumentRequestsRequest(client.id, queryParams, { signal }),
    enabled: Boolean(client?.id),
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey?.[2] === client.id && prevQuery?.queryKey?.[3] === actorScope ? prev : undefined,
  });

  const staffQuery = useQuery({
    queryKey: ['doc-request-filter-staff'],
    queryFn: ({ signal }) => fetchStaffListRequest({ limit: 100 }, { signal }),
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: (payload) => createDocumentRequestRequest(payload),
    onSuccess: async (created) => {
      toast.success('Document request created');
      setCreateOpen(false);
      await invalidateDocumentRequestQueries(queryClient, {
        requestId: created?.id,
        clientId: client.id,
        filingId: created?.filingId,
      });
    },
  });

  const requests = requestsQuery.data?.documentRequests || [];
  const counts = requestsQuery.data?.counts || {
    total: 0,
    open: 0,
    cancelled: 0,
    overdue: 0,
    assignmentRequired: 0,
    totalRequirements: 0,
  };
  const pagination = requestsQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
            Document Requests &amp; Requirements ({counts.total})
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? 'Read-only client document collection overview. Staff create and manage routine requests.'
              : 'General client and filing-linked document requests for this client.'}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge variant="neutral" className="tabular-nums">
            {counts.open} Open
          </StatusBadge>
          {counts.overdue > 0 && (
            <StatusBadge variant="danger" className="tabular-nums">
              {counts.overdue} Overdue
            </StatusBadge>
          )}
          {counts.assignmentRequired > 0 && (
            <StatusBadge variant="warning" className="tabular-nums">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {counts.assignmentRequired} Need Reassignment
            </StatusBadge>
          )}
          {isStaff && !isInactiveClient && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                createMutation.reset();
                setCreateOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Document Request
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isInactiveClient && (
          <div className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Client is <strong className="text-navy">INACTIVE</strong>. Routine document request creation is disabled.
          </div>
        )}

        <DocumentRequestToolbar
          filters={filters}
          role={role}
          staffList={isAdmin ? staffQuery.data?.staff || [] : []}
          hideClientFilter
          searchInputRef={searchInputRef}
        />

        <DocumentRequestsTableSection
          requests={requests}
          pagination={pagination}
          isLoading={requestsQuery.isLoading}
          isError={requestsQuery.isError}
          error={requestsQuery.error}
          onRetry={() => requestsQuery.refetch()}
          onPageChange={(nextPage) => filters.setPage(nextPage)}
          role={role}
          actorStaffProfileId={user?.staffProfile?.id || null}
          basePath={basePath}
          clientBasePath={clientBasePath}
          filingBasePath={filingBasePath}
          hideClientColumn
        />

        {isStaff && !isInactiveClient && (
          <DocumentRequestFormDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            fixedClient={client}
            onSubmit={(payload) => createMutation.mutateAsync(payload)}
            isSubmitting={createMutation.isPending}
            serverError={createMutation.error}
          />
        )}
      </CardContent>
    </Card>
  );
}
