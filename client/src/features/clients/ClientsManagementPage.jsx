import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Edit3, Eye, Plus, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  createClientRequest,
  fetchClientsRequest,
  updateClientRequest,
  updateClientStatusRequest,
} from '@/api/clients.api';
import { invalidateClientQueries } from '@/api/invalidation';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { ClientFormDialog } from './ClientFormDialog';
import {
  CLIENT_STATUS_BADGE,
  CLIENT_STATUS_OPTIONS,
  ENTITY_TYPE_OPTIONS,
  formatDateDDMMMYYYY,
  formatEntityType,
} from './clientConstants';

export function ClientsManagementPage() {
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');

  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [formError, setFormError] = useState(null);
  const [submittingForm, setSubmittingForm] = useState(false);

  const [statusDialogClient, setStatusDialogClient] = useState(null);
  const [targetStatus, setTargetStatus] = useState('ACTIVE');
  const [statusReason, setStatusReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const clientsQuery = useQuery({
    queryKey: ['clients', { page, search, entityType: entityTypeFilter, status: statusFilter, sortBy, sortOrder }],
    queryFn: () =>
      fetchClientsRequest({
        page,
        limit: 15,
        search,
        entityType: entityTypeFilter,
        status: statusFilter,
        sortBy,
        sortOrder,
      }),
  });

  const data = clientsQuery.data;
  const clients = data?.clients || [];
  const counts = data?.counts || { total: 0, ONBOARDING: 0, ACTIVE: 0, INACTIVE: 0 };
  const pagination = data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const openCreateModal = () => {
    setEditingClient(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (client) => {
    setEditingClient(client);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveClient = async (payload) => {
    setSubmittingForm(true);
    setFormError(null);
    try {
      if (editingClient) {
        await updateClientRequest(editingClient.id, payload);
        toast.success(`Updated client ${payload.legalName}`);
      } else {
        await createClientRequest(payload);
        toast.success(`Created client ${payload.legalName}`);
      }
      setFormOpen(false);
      await invalidateClientQueries(queryClient, {
        clientId: editingClient?.id || null,
      });
    } catch (error) {
      setFormError(error?.message || 'Unable to save client profile');
    } finally {
      setSubmittingForm(false);
    }
  };

  const openStatusDialog = (client) => {
    setStatusDialogClient(client);
    setTargetStatus(client.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
    setStatusReason('');
  };

  const handleConfirmStatus = async () => {
    if (!statusDialogClient) return;
    setUpdatingStatus(true);
    try {
      await updateClientStatusRequest(statusDialogClient.id, {
        status: targetStatus,
        reason: statusReason.trim() || undefined,
      });
      toast.success(`Client status changed to ${targetStatus}`);
      setStatusDialogClient(null);
      await invalidateClientQueries(queryClient, {
        clientId: statusDialogClient.id,
      });
    } catch (error) {
      toast.error(error?.message || 'Unable to update client status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Client Directory</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage client entities, tax registrations, lifecycle status, staff assignments, and client portal mappings.
          </p>
        </div>

        <Button onClick={openCreateModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Client
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'All Clients', value: counts.total, filter: 'ALL', tone: 'text-navy' },
          { label: 'Active', value: counts.ACTIVE, filter: 'ACTIVE', tone: 'text-success' },
          { label: 'Onboarding', value: counts.ONBOARDING, filter: 'ONBOARDING', tone: 'text-warning' },
          { label: 'Inactive / Archived', value: counts.INACTIVE, filter: 'INACTIVE', tone: 'text-slate-500' },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={() => {
              setStatusFilter(stat.filter);
              setPage(1);
            }}
            className={`rounded-xl border px-4 py-3.5 text-left shadow-card transition-colors ${
              statusFilter === stat.filter
                ? 'border-primary bg-indigo-50/50'
                : 'border-line bg-surface hover:border-slate-400'
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">{stat.label}</p>
            <p className={`mt-1.5 font-display text-[28px] leading-tight font-bold tabular-nums ${stat.tone}`}>{stat.value}</p>
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleSearchSubmit} className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search code, legal name, PAN, GSTIN, or email..."
                className="pl-9"
                aria-label="Search clients"
              />
            </div>

            <div className="md:col-span-2">
              <select
                value={entityTypeFilter}
                onChange={(e) => {
                  setEntityTypeFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by entity type"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="ALL">All Types</option>
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by status"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="ALL">All Statuses</option>
                {CLIENT_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={`${sortBy}:${sortOrder}`}
                onChange={(e) => {
                  const [field, order] = e.target.value.split(':');
                  setSortBy(field);
                  setSortOrder(order);
                  setPage(1);
                }}
                aria-label="Sort clients"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="createdAt:desc">Newest First</option>
                <option value="legalName:asc">Legal Name (A–Z)</option>
                <option value="clientCode:asc">Client Code (A–Z)</option>
                <option value="onboardingDate:desc">Onboarding Date (Newest First)</option>
                <option value="onboardingDate:asc">Onboarding Date (Oldest First)</option>
              </select>
            </div>

            <div className="flex gap-2 md:col-span-1">
              <Button type="submit" variant="secondary" className="w-full">
                Go
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {clientsQuery.isLoading ? (
        <LoadingState rows={5} />
      ) : clientsQuery.isError ? (
        <ErrorState
          title="Failed to load client directory"
          message={clientsQuery.error?.message}
          onRetry={() => clientsQuery.refetch()}
        />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No client profiles found"
          description={
            search || entityTypeFilter !== 'ALL' || statusFilter !== 'ALL'
              ? 'No clients match your current search or filter selection.'
              : 'Create your first individual or business client profile to start assigning staff and linking portal users.'
          }
          action={
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Client Profile
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Type &amp; Tax IDs</TableHead>
                <TableHead>Primary Contact</TableHead>
                <TableHead>Team &amp; Portal</TableHead>
                <TableHead>Onboarding Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((client) => (
                <TableRow key={client.id}>
                  <TableCell>
                    <Link to={`/admin/clients/${client.id}`} className="font-medium text-navy hover:text-primary">
                      {client.legalName}
                    </Link>
                    <p className="text-xs text-slate-500 font-mono">{client.clientCode}</p>
                    {client.tradeName && <p className="text-xs text-slate-400">Trade: {client.tradeName}</p>}
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-medium text-navy">{formatEntityType(client.entityType)}</p>
                    <p className="text-xs text-slate-500">PAN: {client.pan || '—'}</p>
                    <p className="text-xs text-slate-500">GSTIN: {client.gstin || 'Not registered'}</p>
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-medium text-navy">{client.contactPerson || '—'}</p>
                    <p className="text-xs text-slate-500">{client.primaryEmail || '—'}</p>
                    <p className="text-xs text-slate-500">{client.primaryPhone || '—'}</p>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-0.5 text-xs text-slate-600">
                      <p>{client.activeAssignmentsCount} active staff</p>
                      <p>{client.activePortalUsersCount} portal user(s)</p>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className={client.onboardingDate ? 'text-xs font-medium text-navy' : 'text-xs text-slate-400'}>
                      {formatDateDDMMMYYYY(client.onboardingDate)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge variant={CLIENT_STATUS_BADGE[client.status] || 'neutral'} dot>
                      {client.status}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/admin/clients/${client.id}`}>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </Link>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEditModal(client)}>
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => openStatusDialog(client)}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Status
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total clients)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      <ClientFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        initialClient={editingClient}
        onSubmitClient={handleSaveClient}
        submitting={submittingForm}
        serverError={formError}
      />

      <Dialog open={Boolean(statusDialogClient)} onOpenChange={(open) => !open && setStatusDialogClient(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Client Lifecycle Status</DialogTitle>
            <DialogDescription>
              Change lifecycle status for <span className="font-medium text-navy">{statusDialogClient?.legalName}</span> ({statusDialogClient?.clientCode}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <FormField label="New Status" htmlFor="client-status-select" required>
              <select
                id="client-status-select"
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {CLIENT_STATUS_OPTIONS.filter((st) => st !== statusDialogClient?.status).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label="Reason / Remarks (Optional)"
              htmlFor="client-status-reason"
              hint={
                targetStatus === 'INACTIVE'
                  ? 'Marking INACTIVE archives the client without deleting historical records and restricts Staff/Client portal access.'
                  : undefined
              }
            >
              <Input
                id="client-status-reason"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Reason recorded in audit log"
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStatusDialogClient(null)}>
              Cancel
            </Button>
            <Button
              variant={targetStatus === 'INACTIVE' ? 'danger' : 'primary'}
              onClick={handleConfirmStatus}
              loading={updatingStatus}
            >
              Confirm Status Change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
