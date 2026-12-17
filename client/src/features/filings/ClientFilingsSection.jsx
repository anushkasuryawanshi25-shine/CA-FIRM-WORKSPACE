import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createFilingRequest,
  fetchClientFilingsRequest,
  filingKeys,
  invalidateFilingQueries,
} from '@/api/filings.api';
import { fetchServicesRequest } from '@/api/services.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { fetchClientEnrollmentsRequest } from '@/api/clientServices.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { FilingSummaryCards } from './FilingSummaryCards';
import { FilingToolbar } from './FilingToolbar';
import { FilingsTableSection } from './FilingsTableSection';
import { FilingFormDialog } from './FilingFormDialog';

const CLIENT_FILING_DEFAULT_FILTERS = {
  status: 'ALL',
  priority: 'ALL',
  serviceId: 'ALL',
  clientServiceId: 'ALL',
  assignedStaffId: 'ALL',
  financialYear: 'ALL',
  dueBucket: 'ALL',
};

export function ClientFilingsSection({ client, basePath = '/admin' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = user?.role || 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const isAdmin = role === 'ADMIN';
  const searchInputRef = useRef(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_FILING_DEFAULT_FILTERS,
    defaultSort: 'statutoryDueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');

  const queryParams = {
    page: filters.state.page,
    limit: 10,
    search: filters.state.appliedSearch || undefined,
    status: filters.state.filters.status,
    priority: filters.state.filters.priority,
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

  const filingsQueryKey = filingKeys.clientList(client.id, actorScope, queryParams);
  useCancelStaleQuery(filingsQueryKey, Boolean(client?.id));

  const filingsQuery = useQuery({
    queryKey: filingsQueryKey,
    queryFn: ({ signal }) => fetchClientFilingsRequest(client.id, queryParams, { signal }),
    enabled: Boolean(client?.id),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[2] === client.id && previousQuery?.queryKey?.[3] === actorScope
        ? previousData
        : undefined,
  });

  const servicesQuery = useQuery({
    queryKey: ['filings-filter-services', actorScope],
    queryFn: ({ signal }) =>
      fetchServicesRequest({ limit: 100, isActive: isAdmin ? 'ALL' : 'true', sortBy: 'code', sortOrder: 'asc' }, { signal }),
  });

  const enrollmentsQuery = useQuery({
    queryKey: ['filings-filter-client-enrollments', client.id],
    queryFn: ({ signal }) => fetchClientEnrollmentsRequest(client.id, { limit: 100 }, { signal }),
    enabled: Boolean(client?.id),
  });

  const staffQuery = useQuery({
    queryKey: ['filings-filter-staff'],
    queryFn: ({ signal }) => fetchStaffListRequest({ limit: 100 }, { signal }),
    enabled: isAdmin,
  });

  const data = filingsQuery.data;
  const filings = data?.filings || [];
  const counts = data?.counts;
  const countsScope = data?.countsScope || 'AUTHORIZED_CLIENT_SCOPE';
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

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
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
            Filings ({counts?.total ?? 0})
          </CardTitle>
          <CardDescription>
            Compliance filings and deadline tracking scoped to {client.legalName}.
          </CardDescription>
        </div>

        <Button
          size="sm"
          disabled={client.status === 'INACTIVE'}
          title={client.status === 'INACTIVE' ? 'Inactive clients cannot receive new filings' : undefined}
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Filing
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {client.status === 'INACTIVE' && (
          <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-slate-700">
            This client is <strong className="text-navy">INACTIVE</strong>. Existing filings remain readable for audit visibility, while new filing creation is disabled.
          </div>
        )}
        <FilingSummaryCards counts={counts} countsScope={countsScope} role={role} />

        <FilingToolbar
          filters={filters}
          searchInputRef={searchInputRef}
          role={role}
          hideClientFilter
          services={servicesQuery.data?.services || []}
          enrollments={enrollmentsQuery.data?.enrollments || []}
          staffList={staffQuery.data?.staff || []}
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
          canCreate={client.status !== 'INACTIVE'}
          role={role}
          actorUserId={user?.id}
          actorStaffProfileId={user?.staffProfile?.id}
          basePath={basePath}
          hideClientColumn
        />

        <FilingFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          role={role}
          fixedClient={client}
          onSubmitFiling={handleCreateFiling}
          submitting={creating}
          serverError={createError}
        />
      </CardContent>
    </Card>
  );
}
