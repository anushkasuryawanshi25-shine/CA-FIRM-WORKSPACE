import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, Building2, FileCheck2, FolderArchive, FolderOpen, KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { useAuth } from '@/features/auth/AuthContext';
import { WorkspaceDocumentSummaryCard } from '@/features/documents/WorkspaceDocumentSummaryCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Client Compliance Portal</h1>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-navy">{user?.fullName}</span> ({user?.email}).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="md">
            <Link to="/client/profile">
              <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
              Organization Profile
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to="/client/services">
              <Briefcase className="h-4 w-4 text-teal" aria-hidden="true" />
              Enrolled Services
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to="/client/filings">
              <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
              My Filings
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to="/client/document-requests">
              <FolderOpen className="h-4 w-4 text-teal" aria-hidden="true" />
              Document Requests
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to="/client/documents">
              <FolderArchive className="h-4 w-4 text-primary" aria-hidden="true" />
              Document Vault
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link to="/change-password">
              <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Change Password
            </Link>
          </Button>
        </div>
      </div>

      <WorkspaceDocumentSummaryCard role="CLIENT" />

      <div className="space-y-3">
        <h2 className="font-display text-base font-semibold text-navy">Linked Client Organization(s)</h2>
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
                <CardContent className="space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">PAN</span>
                    <span className="font-medium text-navy">{client.pan || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">GSTIN</span>
                    <span className="font-medium text-navy">{client.gstin || 'Not registered'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">Contact Person</span>
                    <span className="font-medium text-navy">{client.contactPerson || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-500">Primary Email</span>
                    <span className="font-medium text-navy">{client.primaryEmail || '—'}</span>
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
                <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                Portal Account
              </CardTitle>
              <CardDescription>Verified live via /api/v1/auth/me</CardDescription>
            </div>
            <StatusBadge variant="success" dot>
              {user?.status}
            </StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-line">
              <span className="text-slate-500">Name</span>
              <span className="font-medium text-navy">{user?.fullName}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Email</span>
              <span className="font-medium text-navy">{user?.email}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal" aria-hidden="true" />
                Portal Security
              </CardTitle>
              <CardDescription>Isolated client data access</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            You can view only client entities, enrolled services, and compliance filing timelines explicitly mapped to
            your portal account by your CA firm. Document request uploads will appear here in subsequent phases.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
