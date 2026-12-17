import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createFilingRequest,
  fetchFilingsRequest,
  filingKeys,
  invalidateFilingQueries,
} from '@/api/filings.api';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchServicesRequest } from '@/api/services.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { fetchClientEnrollmentsRequest } from '@/api/clientServices.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { FilingSummaryCards } from './FilingSummaryCards';
import { FilingToolbar } from './FilingToolbar';
import { FilingsTableSection } from './FilingsTableSection';
import { FilingFormDialog } from './FilingFormDialog';

const DIRECTORY_DEFAULT_FILTERS = {
  status: 'ALL',
  priority: 'ALL',
  clientId: 'ALL',
  serviceId: 'ALL',
  clientServiceId: 'ALL',
  assignedStaffId: 'ALL',
  financialYear: 'ALL',
  dueBucket: 'ALL',
};

export function FilingsDirectoryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = user?.role || 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const isAdmin = role === 'ADMIN';
  const basePath = isAdmin ? '/admin' : '/staff';
  const searchInputRef = useRef(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  const filters = useCatalogFilters({
    defaultFilters: DIRECTORY_DEFAULT_FILTERS,
    defaultSort: 'statutoryDueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const selectedClientId = filters.state.filters.clientId;

  const queryParams = {
    page: filters.state.page,
    limit: 15,
    search: filters.state.appliedSearch || undefined,
    status: filters.state.filters.status,
    priority: filters.state.filters.priority,
    clientId: selectedClientId === 'ALL' ? undefined : selectedClientId,
    serviceId: filters.state.filters.serviceId === 'ALL' ? undefined : filters.state.filters.serviceId,
    clientServiceId:
      filters.state.filters.clientServiceId === 'ALL' ? undefined : filters.state.filters.clientServiceId,
    assignedStaffId:
      isAdmin && filters.state.filters.assignedStaffId !== 'ALL'
        ? filters.state.filters.assignedStaffId
        : undefined,
    financialYear:
      filters.state.filters.financialYear === 'ALL' ? undefined : filters.state.filters.financialYear,
    dueBucket: filters.state.filters.dueBucket,
    sortBy,
    sortOrder,
  };

  const filingsQueryKey = filingKeys.list(actorScope, queryParams);
  useCancelStaleQuery(filingsQueryKey, Boolean(user?.id));

  const filingsQuery = useQuery({
    queryKey: filingsQueryKey,
    queryFn: ({ signal }) => fetchFilingsRequest(queryParams, { signal }),
    enabled: Boolean(user?.id),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[2] === actorScope ? previousData : undefined,
  });

  const clientsQuery = useQuery({
    queryKey: ['filings-filter-clients', actorScope],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 100, sortBy: 'legalName', sortOrder: 'asc' }, { signal }),
  });

  const servicesQuery = useQuery({
    queryKey: ['filings-filter-services', actorScope],
    queryFn: ({ signal }) =>
      fetchServicesRequest({ limit: 100, isActive: isAdmin ? 'ALL' : 'true', sortBy: 'code', sortOrder: 'asc' }, { signal }),
  });

  const clientEnrollmentsQuery = useQuery({
    queryKey: ['filings-filter-client-enrollments', selectedClientId],
    queryFn: ({ signal }) => fetchClientEnrollmentsRequest(selectedClientId, { limit: 100 }, { signal }),
    enabled: Boolean(selectedClientId && selectedClientId !== 'ALL'),
  });

  const staffQuery = useQuery({
    queryKey: ['filings-filter-staff'],
    queryFn: ({ signal }) => fetchStaffListRequest({ limit: 100 }, { signal }),
    enabled: isAdmin,
  });

  const data = filingsQuery.data;
  const filings = data?.filings || [];
  const counts = data?.counts;
  const countsScope = data?.countsScope || 'AUTHORIZED_BASE_SCOPE';
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const handleClientFilterChange = (nextClientId) => {
    filters.setFilter('clientId', nextClientId);
    filters.setFilter('clientServiceId', 'ALL');
  };

  const handleCreateFiling = async (payload) => {
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createFilingRequest(payload);
      toast.success(`Filing ${created.periodLabel} created (${created.service?.code || 'Filing'})`);
      setCreateOpen(false);
      await invalidateFilingQueries(queryClient, { filingId: created.id, clientId: created.clientId });
      navigate(`${basePath}/filings/${created.id}`);
    } catch (err) {
      setCreateError(err);
      toast.error(err?.message || 'Failed to create filing');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-primary" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-navy">
              {isAdmin ? 'Filing Operations & Lifecycle' : 'Client Filings Workspace'}
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin
              ? 'Manage statutory and internal filing deadlines, staff assignments, CA review cycles, and external filing milestones.'
              : 'View filings across your actively assigned clients. You can update metadata or transition filings assigned to you.'}
          </p>
        </div>

        <Button
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Filing
        </Button>
      </div>

      <FilingSummaryCards counts={counts} countsScope={countsScope} role={role} />

      <FilingToolbar
        filters={filters}
        searchInputRef={searchInputRef}
        role={role}
        clients={clientsQuery.data?.clients || []}
        services={servicesQuery.data?.services || []}
        enrollments={
          selectedClientId && selectedClientId !== 'ALL'
            ? clientEnrollmentsQuery.data?.enrollments || []
            : []
        }
        staffList={staffQuery.data?.staff || []}
        onClientFilterChange={handleClientFilterChange}
      />

      <FilingsTableSection
        filings={filings}
        pagination={pagination}
        totalBaseCount={counts?.total ?? 0}
        isLoading={filingsQuery.isLoading}
        isFetching={filingsQuery.isFetching}
        isError={filingsQuery.isError}
        errorMessage={filingsQuery.error?.message}
        onRetry={() => filingsQuery.refetch()}
        onPageChange={(nextPage) => filters.setPage(nextPage)}
        hasActiveFilters={filters.isFiltered}
        onResetFilters={() => filters.resetFilters()}
        onOpenCreate={() => {
          setCreateError(null);
          setCreateOpen(true);
        }}
        canCreate
        role={role}
        actorUserId={user?.id}
        actorStaffProfileId={user?.staffProfile?.id}
        basePath={basePath}
      />

      <FilingFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        role={role}
        onSubmitFiling={handleCreateFiling}
        submitting={creating}
        serverError={createError}
      />
    </div>
  );
}
