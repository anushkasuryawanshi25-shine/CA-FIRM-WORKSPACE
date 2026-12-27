import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, ShieldCheck, UserCheck } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { useAuth } from '@/features/auth/AuthContext';
import { WorkspaceDocumentSummaryCard } from '@/features/documents/WorkspaceDocumentSummaryCard';
import { DashboardHeader } from '@/components/common/DashboardHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { CLIENT_STATUS_BADGE, formatEntityType } from './clientConstants';

export function ClientPortalHomePage() {
  const { user } = useAuth();

  const clientsQuery = useQuery({
    queryKey: ['client-portal-home-clients'],
    queryFn: () => fetchClientsRequest({ limit: 20 }),
  });

  const clients = clientsQuery.data?.clients || [];
  const greeting = user?.fullName
    ? `Welcome back, ${user.fullName}`
    : 'Client Compliance Portal';

  return (
    <div className="space-y-4">
      <DashboardHeader
        greeting={greeting}
        description="Track your compliance filings, submit documents and manage your organization."
      />

      <WorkspaceDocumentSummaryCard role="CLIENT" />

      <div className="space-y-3">
        <h2 className="font-display text-xl font-semibold tracking-tight text-navy">Linked Client Organization(s)</h2>
        {clientsQuery.isLoading ? (
          <LoadingState rows={3} />
        ) : clientsQuery.isError ? (
          <ErrorState
            title="Unable to load linked client profiles"
            message={clientsQuery.error?.message}
            onRetry={() => clientsQuery.refetch()}
          />
        ) : clients.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No client profile linked yet"
            description="Your account is active, but no active client entity has been mapped to it yet. Contact your CA firm administrator to link your organization."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {clients.map((client) => (
              <Card key={client.id}>
                <CardHeader>
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                      {client.legalName}
                    </CardTitle>
                    <CardDescription>
                      <span className="font-mono">{client.clientCode}</span> • {formatEntityType(client.entityType)}
                    </CardDescription>
                  </div>
                  <StatusBadge variant={CLIENT_STATUS_BADGE[client.status] || 'neutral'} dot>
                    {client.status}
                  </StatusBadge>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
                    <span className="text-secondary">PAN</span>
                    <span className="font-semibold text-navy">{client.pan || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
                    <span className="text-secondary">GSTIN</span>
                    <span className="font-semibold text-navy">{client.gstin || 'Not registered'}</span>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
                    <span className="text-secondary">Contact Person</span>
                    <span className="font-semibold text-navy">{client.contactPerson || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-4 py-1.5">
                    <span className="text-secondary">Primary Email</span>
                    <span className="font-semibold text-navy">{client.primaryEmail || '—'}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
                Portal Account
              </CardTitle>
              <CardDescription>Active client portal account summary</CardDescription>
            </div>
            <StatusBadge variant="success" dot>
              {user?.status}
            </StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
              <span className="text-secondary">Name</span>
              <span className="font-semibold text-navy">{user?.fullName}</span>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <span className="text-secondary">Email</span>
              <span className="font-semibold text-navy">{user?.email}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-[18px] w-[18px] text-teal" aria-hidden="true" />
                Portal Security
              </CardTitle>
              <CardDescription>Scoped client data and document access</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-body">
            You can view only client organizations, enrolled services, compliance filing statuses, active document
            requests, and verified Document Vault records explicitly mapped to your portal account by your CA firm.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
