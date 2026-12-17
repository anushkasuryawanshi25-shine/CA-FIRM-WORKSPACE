import React, { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, FileCheck2, FileSpreadsheet, RotateCcw } from 'lucide-react';
import { fetchFilingsRequest, filingKeys } from '@/api/filings.api';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchClientEnrollmentsRequest } from '@/api/clientServices.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { FilingSummaryCards } from './FilingSummaryCards';
import { FilingToolbar } from './FilingToolbar';
import {
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  getFilingStatusVariant,
} from './filingConstants';

const CLIENT_PORTAL_FILING_FILTERS = {
  clientId: 'ALL',
  status: 'ALL',
  serviceId: 'ALL',
  financialYear: 'ALL',
  dueBucket: 'ALL',
};

export function ClientPortalFilingsPage() {
  const { user } = useAuth();
  const searchInputRef = useRef(null);

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_PORTAL_FILING_FILTERS,
    defaultSort: 'statutoryDueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const selectedClientId = filters.state.filters.clientId;

  const queryParams = {
    page: filters.state.page,
    limit: 15,
    search: filters.state.appliedSearch || undefined,
    clientId: selectedClientId === 'ALL' ? undefined : selectedClientId,
    status: filters.state.filters.status,
    serviceId: filters.state.filters.serviceId === 'ALL' ? undefined : filters.state.filters.serviceId,
    financialYear:
      filters.state.filters.financialYear === 'ALL' ? undefined : filters.state.filters.financialYear,
    dueBucket: filters.state.filters.dueBucket,
    sortBy,
    sortOrder,
  };

  const filingsQueryKey = filingKeys.list(`CLIENT:${user?.id || 'anon'}`, queryParams);
  useCancelStaleQuery(filingsQueryKey, Boolean(user?.id));

  const filingsQuery = useQuery({
    queryKey: filingsQueryKey,
    queryFn: ({ signal }) => fetchFilingsRequest(queryParams, { signal }),
    enabled: Boolean(user?.id),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[2] === `CLIENT:${user?.id || 'anon'}` ? previousData : undefined,
  });

  const linkedClientsQuery = useQuery({
    queryKey: ['client-portal-filings-clients', user?.id],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 50 }, { signal }),
    enabled: Boolean(user?.id),
  });

  const linkedClients = useMemo(
    () => linkedClientsQuery.data?.clients || user?.clients || [],
    [linkedClientsQuery.data, user?.clients]
  );
  const hasMultipleClients = linkedClients.length > 1;
  const serviceSourceClientId =
    selectedClientId && selectedClientId !== 'ALL'
      ? selectedClientId
      : linkedClients[0]?.id || null;

  const clientEnrollmentsQuery = useQuery({
    queryKey: ['client-portal-filings-services', serviceSourceClientId],
    queryFn: ({ signal }) =>
      fetchClientEnrollmentsRequest(serviceSourceClientId, { limit: 100 }, { signal }),
    enabled: Boolean(serviceSourceClientId),
  });

  const data = filingsQuery.data;
  const filings = data?.filings || [];
  const counts = data?.counts;
  const countsScope = data?.countsScope || 'AUTHORIZED_BASE_SCOPE';
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const clientSafeServiceOptions = useMemo(() => {
    const serviceMap = new Map();
    for (const enr of clientEnrollmentsQuery.data?.enrollments || []) {
      if (enr.service?.id && !serviceMap.has(enr.service.id)) {
        serviceMap.set(enr.service.id, enr.service);
      }
    }
    for (const f of filings) {
      if (f.service?.id && !serviceMap.has(f.service.id)) {
        serviceMap.set(f.service.id, f.service);
      }
    }
    return [...serviceMap.values()].sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
  }, [clientEnrollmentsQuery.data, filings]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <FileCheck2 className="h-5 w-5 text-primary" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">My Filings</h1>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Read-only view of compliance filings, statutory deadlines, and submission milestones recorded by your CA firm.
        </p>
      </div>

      <FilingSummaryCards counts={counts} countsScope={countsScope} role="CLIENT" />

      <FilingToolbar
        filters={filters}
        searchInputRef={searchInputRef}
        role="CLIENT"
        hideClientFilter={!hasMultipleClients}
        clients={linkedClients}
        services={clientSafeServiceOptions}
      />

      {filingsQuery.isLoading ? (
        <LoadingState rows={4} />
      ) : filingsQuery.isError ? (
        <ErrorState
          title="Unable to load filings"
          message={filingsQuery.error?.message || 'Failed to retrieve your filings.'}
          onRetry={() => filingsQuery.refetch()}
        />
      ) : filings.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title={filters.isFiltered || (counts?.total ?? 0) > 0 ? 'No matching filings found' : 'No filings recorded yet'}
          description={
            filters.isFiltered || (counts?.total ?? 0) > 0
              ? 'Adjust or clear your active search and filter criteria.'
              : 'Your CA firm has not recorded any compliance filings for your organization yet.'
          }
          action={
            filters.isFiltered ? (
              <Button variant="outline" size="sm" onClick={() => filters.resetFilters()}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Clear Filters
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-3">
          <div className={filingsQuery.isFetching ? 'opacity-75 transition-opacity' : ''}>
            <Table>
              <TableHeader>
                <TableRow>
                  {hasMultipleClients && (
                    <TableHead className="px-3 py-2.5 min-w-[160px]">Organization</TableHead>
                  )}
                  <TableHead className="px-3 py-2.5 min-w-[180px]">Service</TableHead>
                  <TableHead className="px-3 py-2.5 min-w-[150px] whitespace-normal">Filing Period</TableHead>
                  <TableHead className="px-3 py-2.5 whitespace-normal">Financial Year</TableHead>
                  <TableHead className="px-3 py-2.5">Status</TableHead>
                  <TableHead className="px-3 py-2.5 whitespace-normal">Statutory Due</TableHead>
                  <TableHead className="px-3 py-2.5 whitespace-normal">Filed Date</TableHead>
                  <TableHead className="px-3 py-2.5 whitespace-normal">Completed Date</TableHead>
                  <TableHead className="px-3 py-2.5 text-right whitespace-nowrap">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filings.map((filing) => (
                  <TableRow key={filing.id}>
                    {hasMultipleClients && (
                      <TableCell className="px-3 py-2.5 min-w-[160px]">
                        <div>
                          <p className="font-medium text-navy leading-snug">{filing.client?.legalName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{filing.client?.clientCode}</p>
                        </div>
                      </TableCell>
                    )}
                    <TableCell className="px-3 py-2.5 min-w-[180px]">
                      <div>
                        <p className="font-semibold text-navy leading-snug">{filing.service?.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{filing.service?.code}</p>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5 min-w-[150px]">
                      <div>
                        <p className="font-medium text-navy leading-snug">{filing.periodLabel}</p>
                        <p className="font-mono text-[11px] text-slate-500">{filing.filingPeriodKey}</p>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5 whitespace-nowrap text-xs text-slate-600">
                      {filing.financialYear || '—'}
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <StatusBadge variant={getFilingStatusVariant(filing.status)} dot>
                        {formatFilingStatusLabel(filing.status)}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="px-3 py-2.5 whitespace-nowrap text-xs font-medium text-navy tabular-nums">
                      {formatUtcDateDDMMMYYYY(filing.statutoryDueDate)}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {filing.filedAt ? formatUtcDateDDMMMYYYY(filing.filedAt) : '—'}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {filing.completedAt ? formatUtcDateDDMMMYYYY(filing.completedAt) : '—'}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-right whitespace-nowrap">
                      <Button asChild variant="outline" size="sm" className="px-2.5">
                        <Link to={`/client/filings/${filing.id}`}>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View Details
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-500">
            <span>
              Page <strong className="text-navy">{pagination.page}</strong> of{' '}
              <strong className="text-navy">{pagination.totalPages}</strong> ({pagination.total} filing
              {pagination.total === 1 ? '' : 's'})
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => filters.setPage(pagination.page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => filters.setPage(pagination.page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
