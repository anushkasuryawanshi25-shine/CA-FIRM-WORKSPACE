import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  Edit3,
  Eye,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  StopCircle,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  createClientEnrollmentRequest,
  fetchClientEnrollmentsRequest,
  updateClientServiceRequest,
  updateClientServiceStatusRequest,
} from '@/api/clientServices.api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { ClientServiceFormDialog } from './ClientServiceFormDialog';
import { ClientServiceStatusDialog } from './ClientServiceStatusDialog';
import { ClientServiceDetailsDialog } from './ClientServiceDetailsDialog';
import {
  EFFECTIVE_STATE_BADGE,
  ENROLLMENT_STATUS_BADGE,
  ENROLLMENT_STATUS_OPTIONS,
  formatRecurrenceSchedule,
  formatUtcDateDDMMMYYYY,
} from './enrollmentConstants';

const CLIENT_ENROLLMENT_DEFAULT_FILTERS = {
  status: 'ALL',
  frequency: 'ALL',
};

export function ClientEnrolledServicesSection({ client, isAdmin, basePath = '/admin' }) {
  const queryClient = useQueryClient();

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_ENROLLMENT_DEFAULT_FILTERS,
    defaultSort: 'createdAt:desc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const searchInputRef = useRef(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingEnrollment, setEditingEnrollment] = useState(null);
  const [formError, setFormError] = useState(null);
  const [submittingForm, setSubmittingForm] = useState(false);

  const [statusTarget, setStatusTarget] = useState(null); // { enrollment, targetStatus }
  const [statusError, setStatusError] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [viewingEnrollment, setViewingEnrollment] = useState(null);

  const enrollmentsQueryKey = [
    'client-enrollments',
    client.id,
    {
      page: filters.state.page,
      search: filters.state.appliedSearch,
      status: filters.state.filters.status,
      frequency: filters.state.filters.frequency,
      sortBy,
      sortOrder,
    },
  ];

  useCancelStaleQuery(enrollmentsQueryKey, Boolean(client?.id));

  const enrollmentsQuery = useQuery({
    queryKey: enrollmentsQueryKey,
    queryFn: ({ signal }) =>
      fetchClientEnrollmentsRequest(
        client.id,
        {
          page: filters.state.page,
          limit: 10,
          search: filters.state.appliedSearch || undefined,
          status: filters.state.filters.status,
          frequency: filters.state.filters.frequency,
          sortBy,
          sortOrder,
        },
        { signal }
      ),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[1] === client.id ? previousData : undefined,
  });

  const data = enrollmentsQuery.data;
  const enrollments = data?.enrollments || [];
  const counts = data?.counts || { total: 0, active: 0, paused: 0, discontinued: 0 };
  const pagination = data?.pagination || { page: 1, limit: 10, total: 0, totalPages: 1 };

  const openCreateDialog = () => {
    setEditingEnrollment(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditDialog = (enrollment) => {
    setEditingEnrollment(enrollment);
    setFormError(null);
    setFormOpen(true);
  };

  const openStatusDialog = (enrollment, targetStatus) => {
    setStatusTarget({ enrollment, targetStatus });
    setStatusError(null);
  };

  const invalidateEnrollmentQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ['client-enrollments', client.id] });
    await queryClient.invalidateQueries({ queryKey: ['service-enrollments'] });
    await queryClient.invalidateQueries({ queryKey: ['client', client.id] });
    await queryClient.invalidateQueries({ queryKey: ['services'] });
  };

  const handleSaveEnrollment = async (payload) => {
    setSubmittingForm(true);
    setFormError(null);
    try {
      if (editingEnrollment) {
        await updateClientServiceRequest(editingEnrollment.id, payload);
        toast.success(`Updated ${editingEnrollment.service?.code || 'service'} enrollment`);
      } else {
        await createClientEnrollmentRequest(client.id, payload);
        toast.success('Client enrolled in selected service');
      }
      setFormOpen(false);
      await invalidateEnrollmentQueries();
    } catch (error) {
      setFormError(error?.message || 'Unable to save enrollment');
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleConfirmStatus = async (payload) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    setStatusError(null);
    try {
      await updateClientServiceStatusRequest(statusTarget.enrollment.id, payload);
      toast.success(`Enrollment status updated to ${payload.status}`);
      setStatusTarget(null);
      await invalidateEnrollmentQueries();
    } catch (error) {
      setStatusError(error?.message || 'Unable to update enrollment status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const clientIsInactive = client.status === 'INACTIVE';

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-primary" aria-hidden="true" />
            Enrolled Services ({counts.total})
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? 'Active, paused, and historical service mandates, checklist selections, and recurrence settings.'
              : 'Read-only view of service mandates and checklists configured for this assigned client.'}
          </CardDescription>
        </div>

        {isAdmin && (
          <Button
            size="sm"
            onClick={openCreateDialog}
            disabled={clientIsInactive}
            title={clientIsInactive ? 'Activate client before creating new enrollments' : undefined}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Enroll Service
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Database-backed Summary Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border border-line bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Total Enrolled</p>
            <p className="text-lg font-bold text-navy">{counts.total}</p>
          </div>
          <div className="rounded-md border border-line bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Active</p>
            <p className="text-lg font-bold text-success">{counts.active}</p>
          </div>
          <div className="rounded-md border border-line bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Paused</p>
            <p className="text-lg font-bold text-warning">{counts.paused}</p>
          </div>
          <div className="rounded-md border border-line bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Discontinued</p>
            <p className="text-lg font-bold text-slate-600">{counts.discontinued}</p>
          </div>
        </div>

        {clientIsInactive && isAdmin && (
          <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-warning">
            This client profile is <strong>INACTIVE</strong>. New enrollments and reactivations are blocked until the
            client profile is reactivated.
          </div>
        )}

        {/* Filter & Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            filters.submitSearch();
          }}
          className="space-y-3"
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            <div className="relative min-w-0 sm:col-span-2 lg:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
              <Input
                ref={searchInputRef}
                aria-label="Search client enrolled services"
                placeholder="Search service or checklist..."
                value={filters.state.searchInput}
                onChange={(e) => filters.setSearchInput(e.target.value)}
                className="pl-9 pr-8"
              />
              {filters.state.searchInput && (
                <button
                  type="button"
                  aria-label="Clear enrolled services search"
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
                aria-label="Filter enrollments by status"
                value={filters.state.filters.status}
                onChange={(e) => filters.setFilter('status', e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                aria-label="Filter enrollments by frequency"
                value={filters.state.filters.frequency}
                onChange={(e) => filters.setFilter('frequency', e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                aria-label="Sort client enrollments"
                value={filters.state.sort}
                onChange={(e) => filters.setSort(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="createdAt:desc">Newest First</option>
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

        {/* Data States */}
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
            title="No service enrollments found"
            description={
              filters.isFiltered
                ? 'No service enrollments match your current search or filter settings.'
                : isAdmin
                  ? 'Enroll this client into an active firm service to configure checklists and recurrence.'
                  : 'No services have been enrolled for this client yet.'
            }
            action={
              filters.isFiltered ? (
                <Button variant="outline" size="sm" onClick={filters.resetFilters}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear Filters
                </Button>
              ) : isAdmin && !clientIsInactive ? (
                <Button size="sm" onClick={openCreateDialog}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Enroll Service
                </Button>
              ) : null
            }
          />
        ) : (
          <div className={enrollmentsQuery.isFetching ? 'space-y-3 opacity-75 transition-opacity' : 'space-y-3 transition-opacity'}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Service</TableHead>
                  <TableHead>Checklist Template</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Effective Period</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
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
                        <div className="text-sm font-medium text-navy">{item.service?.name}</div>
                        {!item.service?.isActive && (
                          <span className="text-[11px] font-medium text-warning">Catalog service inactive</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.checklistTemplate ? (
                          <div className="space-y-1">
                            <Link
                              to={`${basePath}/checklists/${item.checklistTemplate.id}`}
                              className="text-xs font-medium text-primary hover:underline"
                            >
                              {item.checklistTemplate.name}
                            </Link>
                            {!item.checklistTemplate.isActive && (
                              <div>
                                <StatusBadge variant="warning">Inactive Template</StatusBadge>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No checklist attached</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {formatRecurrenceSchedule(item)}
                      </TableCell>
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
                      <TableCell className="text-right">
                        <div className="flex justify-end flex-wrap gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => setViewingEnrollment(item)}>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            View
                          </Button>
                          {isAdmin && (
                            <>
                              {item.status !== 'DISCONTINUED' && (
                                <Button variant="outline" size="sm" onClick={() => openEditDialog(item)}>
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Edit
                                </Button>
                              )}
                              {item.status === 'ACTIVE' && (
                                <>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openStatusDialog(item, 'PAUSED')}
                                  >
                                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                                    Pause
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openStatusDialog(item, 'DISCONTINUED')}
                                  >
                                    <StopCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                                    Discontinue
                                  </Button>
                                </>
                              )}
                              {item.status === 'PAUSED' && (
                                <>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openStatusDialog(item, 'ACTIVE')}
                                  >
                                    <Play className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                                    Resume
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openStatusDialog(item, 'DISCONTINUED')}
                                  >
                                    <StopCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                                    Discontinue
                                  </Button>
                                </>
                              )}
                              {item.status === 'DISCONTINUED' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={clientIsInactive}
                                  onClick={() => openStatusDialog(item, 'ACTIVE')}
                                >
                                  <RotateCcw className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                                  Reactivate
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-slate-500">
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
          </div>
        )}
      </CardContent>

      <ClientServiceDetailsDialog
        open={Boolean(viewingEnrollment)}
        onOpenChange={(open) => !open && setViewingEnrollment(null)}
        enrollment={viewingEnrollment}
        basePath={basePath}
      />

      {isAdmin && (
        <>
          <ClientServiceFormDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            clientName={client.legalName}
            initialEnrollment={editingEnrollment}
            onSubmitEnrollment={handleSaveEnrollment}
            submitting={submittingForm}
            serverError={formError}
          />

          <ClientServiceStatusDialog
            open={Boolean(statusTarget)}
            onOpenChange={(open) => !open && setStatusTarget(null)}
            enrollment={statusTarget?.enrollment || null}
            targetStatus={statusTarget?.targetStatus || null}
            onConfirmStatus={handleConfirmStatus}
            submitting={updatingStatus}
            serverError={statusError}
          />
        </>
      )}
    </Card>
  );
}
