import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, Eye, Search } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  ASSIGNMENT_ROLE_BADGE,
  CLIENT_STATUS_BADGE,
  ENTITY_TYPE_OPTIONS,
  formatEntityType,
} from './clientConstants';

export function StaffClientsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('ALL');

  const clientsQuery = useQuery({
    queryKey: ['staff-clients', { page, search, entityType: entityTypeFilter }],
    queryFn: () =>
      fetchClientsRequest({
        page,
        limit: 15,
        search,
        entityType: entityTypeFilter,
      }),
  });

  const data = clientsQuery.data;
  const clients = data?.clients || [];
  const pagination = data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy">My Assigned Clients</h1>
        <p className="mt-1 text-sm text-slate-500">
          Clients actively assigned to you by firm administration. Unassigned client records remain restricted.
        </p>
      </div>

      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleSearchSubmit} className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-7">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search assigned clients by code, name, PAN, or GSTIN..."
                className="pl-9"
                aria-label="Search assigned clients"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={entityTypeFilter}
                onChange={(e) => {
                  setEntityTypeFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter assigned clients by entity type"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="ALL">All Entity Types</option>
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <Button type="submit" variant="secondary" className="w-full">
                Filter
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {clientsQuery.isLoading ? (
        <LoadingState rows={4} />
      ) : clientsQuery.isError ? (
        <ErrorState
          title="Unable to load assigned clients"
          message={clientsQuery.error?.message}
          onRetry={() => clientsQuery.refetch()}
        />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No clients assigned yet"
          description="Once an Administrator assigns active clients to your profile, they will appear here."
        />
      ) : (
        <div className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Entity &amp; Tax IDs</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>My Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((client) => (
                <TableRow key={client.id}>
                  <TableCell>
                    <Link to={`/staff/clients/${client.id}`} className="font-medium text-navy hover:text-primary">
                      {client.legalName}
                    </Link>
                    <p className="text-xs text-slate-500 font-mono">{client.clientCode}</p>
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-medium text-navy">{formatEntityType(client.entityType)}</p>
                    <p className="text-xs text-slate-500">PAN: {client.pan || '—'}</p>
                    <p className="text-xs text-slate-500">GSTIN: {client.gstin || 'Not registered'}</p>
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-medium text-navy">{client.contactPerson || '—'}</p>
                    <p className="text-xs text-slate-500">{client.primaryEmail || '—'}</p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge variant={ASSIGNMENT_ROLE_BADGE[client.myAssignmentRole] || 'neutral'}>
                      {client.myAssignmentRole || 'ASSIGNED'}
                    </StatusBadge>
                  </TableCell>
                  <TableCell>
                    <StatusBadge variant={CLIENT_STATUS_BADGE[client.status] || 'neutral'} dot>
                      {client.status}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/staff/clients/${client.id}`}>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        View
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} assigned clients)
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
    </div>
  );
}
