import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, Building2, RotateCcw, Search, X } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchClientEnrollmentsRequest } from '@/api/clientServices.api';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { formatServiceCategory } from '../services/serviceConstants';
import {
  EFFECTIVE_STATE_BADGE,
  ENROLLMENT_STATUS_BADGE,
  ENROLLMENT_STATUS_OPTIONS,
  formatRecurrenceSchedule,
  formatUtcDateDDMMMYYYY,
} from './enrollmentConstants';

const PORTAL_DEFAULT_FILTERS = {
  status: 'ALL',
  frequency: 'ALL',
};

export function ClientPortalServicesPage() {
  const [selectedClientId, setSelectedClientId] = useState('');

  const filters = useCatalogFilters({
    defaultFilters: PORTAL_DEFAULT_FILTERS,
    defaultSort: 'serviceName:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const searchInputRef = useRef(null);

  const linkedClientsQuery = useQuery({
    queryKey: ['client-portal-linked-entities'],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 50 }, { signal }),
  });

  const linkedClients = linkedClientsQuery.data?.clients || [];

  useEffect(() => {
    if (!selectedClientId && linkedClients.length > 0) {
      setSelectedClientId(linkedClients[0].id);
    }
  }, [selectedClientId, linkedClients]);

  const enrollmentsQueryKey = [
    'client-portal-enrollments',
    selectedClientId,
    {
      page: filters.state.page,
      search: filters.state.appliedSearch,
      status: filters.state.filters.status,
      frequency: filters.state.filters.frequency,
      sortBy,
      sortOrder,
    },
  ];

  useCancelStaleQuery(enrollmentsQueryKey, Boolean(selectedClientId));

  const enrollmentsQuery = useQuery({
    queryKey: enrollmentsQueryKey,
    queryFn: ({ signal }) =>
      fetchClientEnrollmentsRequest(
        selectedClientId,
        {
          page: filters.state.page,
          limit: 15,
          search: filters.state.appliedSearch || undefined,
          status: filters.state.filters.status,
          frequency: filters.state.filters.frequency,
          sortBy,
          sortOrder,
        },
        { signal }
      ),
    enabled: Boolean(selectedClientId),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[1] === selectedClientId ? previousData : undefined,
  });

  const data = enrollmentsQuery.data;
  const enrollments = data?.enrollments || [];
  const counts = data?.counts || { total: 0, active: 0, paused: 0, discontinued: 0 };
  const pagination = data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Enrolled Services</h1>
          <p className="mt-1 text-sm text-slate-500">
            Compliance and advisory services configured for your linked client organization.
          </p>
        </div>

        {linkedClients.length > 1 && (
          <select
            aria-label="Select linked client organization"
            value={selectedClientId}
            onChange={(e) => {
              setSelectedClientId(e.target.value);
              filters.resetFilters();
            }}
            className="flex h-9 rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {linkedClients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName} ({c.clientCode})
              </option>
            ))}
          </select>
        )}
      </div>

      {linkedClientsQuery.isLoading ? (
        <LoadingState rows={4} />
      ) : linkedClientsQuery.isError ? (
        <ErrorState
          title="Unable to load linked organizations"
          message={linkedClientsQuery.error?.message}
          onRetry={() => linkedClientsQuery.refetch()}
        />
      ) : linkedClients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No client organization linked yet"
          description="Once your CA firm links your account to your organization, your enrolled services will appear here."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Total Services</p>
                <p className="mt-1 text-2xl font-bold text-navy">{counts.total}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active</p>
                <p className="mt-1 text-2xl font-bold text-success">{counts.active}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Paused</p>
                <p className="mt-1 text-2xl font-bold text-warning">{counts.paused}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Discontinued</p>
                <p className="mt-1 text-2xl font-bold text-slate-600">{counts.discontinued}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  filters.submitSearch();
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="relative min-w-0 sm:col-span-2 lg:col-span-5">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
                      aria-hidden="true"
                    />
                    <Input
                      ref={searchInputRef}
                      aria-label="Search my enrolled services"
                      placeholder="Search service code or name..."
                      value={filters.state.searchInput}
                      onChange={(e) => filters.setSearchInput(e.target.value)}
                      className="pl-9 pr-8"
                    />
                    {filters.state.searchInput && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                          filters.clearSearch();
                          searchInputRef.current?.focus();
                        }}
                        className="absolute right-2 top-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="min-w-0 lg:col-span-2">
                    <select
                      aria-label="Filter by status"
                      value={filters.state.filters.status}
                      onChange={(e) => filters.setFilter('status', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="ALL">All Statuses</option>
                      {ENROLLMENT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0 lg:col-span-2">
                    <select
                      aria-label="Filter by frequency"
                      value={filters.state.filters.frequency}
                      onChange={(e) => filters.setFilter('frequency', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="ALL">All Frequencies</option>
                      <option value="MONTHLY">Monthly</option>
                      <option value="QUARTERLY">Quarterly</option>
                      <option value="ANNUAL">Annual</option>
                      <option value="ONE_TIME">One-Time</option>
                    </select>
                  </div>

                  <div className="min-w-0 sm:col-span-2 lg:col-span-3">
                    <select
                      aria-label="Sort my enrolled services"
                      value={filters.state.sort}
                      onChange={(e) => filters.setSort(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="serviceName:asc">Service Name (A-Z)</option>
                      <option value="startDate:desc">Start Date (Newest)</option>
                      <option value="status:asc">Status</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!filters.isFiltered}
                    onClick={filters.resetFilters}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Filters
                  </Button>
                  <Button type="submit" variant="secondary" size="sm">
                    Search
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {enrollmentsQuery.isPending && !data ? (
            <LoadingState rows={4} />
          ) : enrollmentsQuery.isError ? (
            <ErrorState
              title="Unable to load enrolled services"
              message={enrollmentsQuery.error?.message}
              onRetry={() => enrollmentsQuery.refetch()}
            />
          ) : enrollments.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No enrolled services found"
              description={
                filters.isFiltered
                  ? 'No enrolled services match your current search or filter settings.'
                  : 'Your CA firm has not enrolled your organization in any services yet.'
              }
              action={
                filters.isFiltered ? (
                  <Button variant="outline" onClick={filters.resetFilters}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Clear Filters
                  </Button>
                ) : null
              }
            />
          ) : (
            <Card className={enrollmentsQuery.isFetching ? 'opacity-75 transition-opacity' : 'transition-opacity'}>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Service</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Frequency</TableHead>
                      <TableHead>Effective Dates</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrollments.map((item) => {
                      const effMeta = EFFECTIVE_STATE_BADGE[item.effectiveState] || {
                        label: item.effectiveState,
                        variant: 'neutral',
                      };
                      return (
                        <TableRow key={item.id}>
                          <TableCell>
                            <div className="font-mono text-xs font-semibold text-navy">{item.service?.code}</div>
                            <div className="font-medium text-navy">{item.service?.name}</div>
                          </TableCell>
                          <TableCell>
                            <StatusBadge variant="primary">
                              {formatServiceCategory(item.service?.category)}
                            </StatusBadge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">{formatRecurrenceSchedule(item)}</TableCell>
                          <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                            <div>{formatUtcDateDDMMMYYYY(item.startDate)}</div>
                            <div className="text-slate-500">
                              {item.endDate ? `to ${formatUtcDateDDMMMYYYY(item.endDate)}` : 'Ongoing'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col items-start gap-1">
                              <StatusBadge variant={ENROLLMENT_STATUS_BADGE[item.status] || 'neutral'} dot>
                                {item.status}
                              </StatusBadge>
                              {item.effectiveState !== item.status && item.effectiveState !== 'OPERATIONAL' && (
                                <StatusBadge variant={effMeta.variant}>{effMeta.label}</StatusBadge>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>

                <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-slate-500">
                  <span>
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                    {enrollmentsQuery.isFetching ? ' · Updating...' : ''}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={filters.state.page <= 1}
                      onClick={() => filters.setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={filters.state.page >= pagination.totalPages}
                      onClick={() => filters.setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
