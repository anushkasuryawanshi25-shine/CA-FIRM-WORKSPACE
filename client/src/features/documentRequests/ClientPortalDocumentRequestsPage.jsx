import React, { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FolderOpen, Info } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { documentRequestKeys, fetchDocumentRequestsRequest } from '@/api/documentRequests.api';
import { useAuth } from '@/features/auth/AuthContext';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { DocumentRequestSummaryCards } from './DocumentRequestSummaryCards';
import { DocumentRequestToolbar } from './DocumentRequestToolbar';
import { DocumentRequestsTableSection } from './DocumentRequestsTableSection';

const CLIENT_PORTAL_FILTERS = {
  requestType: 'ALL',
  status: 'ALL',
  dueBucket: 'ALL',
  clientId: '',
};

export function ClientPortalDocumentRequestsPage() {
  const { user } = useAuth();
  const searchInputRef = useRef(null);
  const actorScope = `CLIENT:${user?.id || 'anon'}`;

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_PORTAL_FILTERS,
    defaultSort: 'dueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const clientsQuery = useQuery({
    queryKey: ['client-portal-doc-requests-clients'],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 50 }, { signal }),
  });

  const linkedClients = clientsQuery.data?.clients || [];
  const hasMultipleClients = linkedClients.length > 1;

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const queryParams = {
    page: filters.state.page,
    limit: 15,
    search: filters.state.appliedSearch || undefined,
    requestType: filters.state.filters.requestType,
    status: filters.state.filters.status,
    dueBucket: filters.state.filters.dueBucket,
    clientId: hasMultipleClients && filters.state.filters.clientId ? filters.state.filters.clientId : undefined,
    sortBy,
    sortOrder,
  };

  const listQueryKey = documentRequestKeys.list(actorScope, queryParams);
  useCancelStaleQuery(listQueryKey, true);

  const requestsQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: ({ signal }) => fetchDocumentRequestsRequest(queryParams, { signal }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey?.[2] === actorScope ? prev : undefined,
  });

  const requests = requestsQuery.data?.documentRequests || [];
  const counts = requestsQuery.data?.counts;
  const pagination = requestsQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-navy">
          <FolderOpen className="h-6 w-6 text-primary" aria-hidden="true" />
          My Document Requests
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Review required documents, instructions, allowed file formats, size limits, and deadlines for your organization(s).
        </p>
      </div>

      <div className="flex items-center gap-2 rounded-md border border-indigo-100 bg-indigo-50/70 px-4 py-2.5 text-xs text-slate-700">
        <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span>
          Select any active document request below to upload requested files, check review status, or submit requested corrections.
        </span>
      </div>

      <DocumentRequestSummaryCards
        counts={counts}
        role="CLIENT"
        scopeLabel="Across your linked active organization(s)"
      />

      <DocumentRequestToolbar
        filters={filters}
        role="CLIENT"
        clients={linkedClients}
        hideClientFilter={!hasMultipleClients}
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
        role="CLIENT"
        basePath="/client/document-requests"
        hideClientColumn={!hasMultipleClients}
      />
    </div>
  );
}
