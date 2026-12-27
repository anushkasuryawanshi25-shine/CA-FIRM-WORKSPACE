import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createDocumentRequestRequest,
  documentRequestKeys,
  fetchDocumentRequestsRequest,
  invalidateDocumentRequestQueries,
} from '@/api/documentRequests.api';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { DocumentRequestSummaryCards } from './DocumentRequestSummaryCards';
import { DocumentRequestToolbar } from './DocumentRequestToolbar';
import { DocumentRequestsTableSection } from './DocumentRequestsTableSection';
import { DocumentRequestFormDialog } from './DocumentRequestFormDialog';

const DIRECTORY_DEFAULT_FILTERS = {
  scope: 'ALL',
  requestType: 'ALL',
  status: 'ALL',
  dueBucket: 'ALL',
  clientId: '',
  assignedStaffId: '',
  assignmentRequired: 'ALL',
};

export function DocumentRequestsDirectoryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const searchInputRef = useRef(null);
  const [createOpen, setCreateOpen] = useState(false);

  const role = user?.role || 'STAFF';
  const isAdmin = role === 'ADMIN';
  const isStaff = role === 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const basePath = isAdmin ? '/admin/document-requests' : '/staff/document-requests';
  const clientBasePath = isAdmin ? '/admin/clients' : '/staff/clients';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';

  const filters = useCatalogFilters({
    defaultFilters: DIRECTORY_DEFAULT_FILTERS,
    defaultSort: 'dueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const queryParams = {
    page: filters.state.page,
    limit: 15,
    search: filters.state.appliedSearch || undefined,
    scope: filters.state.filters.scope,
    requestType: filters.state.filters.requestType,
    status: filters.state.filters.status,
    dueBucket: filters.state.filters.dueBucket,
    clientId: filters.state.filters.clientId || undefined,
    assignedStaffId: filters.state.filters.assignedStaffId || undefined,
    assignmentRequired:
      filters.state.filters.assignmentRequired && filters.state.filters.assignmentRequired !== 'ALL'
        ? filters.state.filters.assignmentRequired
        : undefined,
    sortBy,
    sortOrder,
  };

  const listQueryKey = documentRequestKeys.list(actorScope, queryParams);
  useCancelStaleQuery(listQueryKey, true);

  const listQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: ({ signal }) => fetchDocumentRequestsRequest(queryParams, { signal }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey?.[2] === actorScope ? prev : undefined,
  });

  const clientsQuery = useQuery({
    queryKey: ['doc-request-filter-clients', actorScope],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 100 }, { signal }),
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
        clientId: created?.clientId,
        filingId: created?.filingId,
      });
    },
  });

  const requests = listQuery.data?.documentRequests || [];
  const counts = listQuery.data?.counts;
  const pagination = listQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl sm:text-[28px] sm:leading-tight font-bold tracking-tight text-navy">
            <FolderOpen className="h-6 w-6 text-primary" aria-hidden="true" />
            {isAdmin ? 'Firm Document Requests Monitor' : 'Document Requests'}
          </h1>
          <p className="mt-1.5 text-[15px] leading-relaxed text-secondary">
            {isAdmin
              ? 'Supervise firm-wide document collection requirements, deadlines, and staff responsibility assignments.'
              : 'Create and manage document requests and checklist requirements for your assigned clients and filings.'}
          </p>
        </div>

        {isStaff && (
          <Button
            type="button"
            onClick={() => {
              createMutation.reset();
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Document Request
          </Button>
        )}
      </div>

      <DocumentRequestSummaryCards
        counts={counts}
        role={role}
        scopeLabel={isAdmin ? 'Firm-wide active & historical requests' : 'Authorized client requests'}
      />

      <DocumentRequestToolbar
        filters={filters}
        role={role}
        clients={clientsQuery.data?.clients || []}
        staffList={isAdmin ? staffQuery.data?.staff || [] : []}
        searchInputRef={searchInputRef}
      />

      <DocumentRequestsTableSection
        requests={requests}
        pagination={pagination}
        isLoading={listQuery.isLoading}
        isError={listQuery.isError}
        error={listQuery.error}
        onRetry={() => listQuery.refetch()}
        onPageChange={(nextPage) => filters.setPage(nextPage)}
        role={role}
        actorStaffProfileId={user?.staffProfile?.id || null}
        basePath={basePath}
        clientBasePath={clientBasePath}
        filingBasePath={filingBasePath}
        emptyAction={
          isStaff ? (
            <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Document Request
            </Button>
          ) : null
        }
      />

      {isStaff && (
        <DocumentRequestFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onSubmit={(payload) => createMutation.mutateAsync(payload)}
          isSubmitting={createMutation.isPending}
          serverError={createMutation.error}
        />
      )}
    </div>
  );
}
