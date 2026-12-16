import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { CLIENT_STATUS_BADGE, formatEntityType } from './clientConstants';

export function ClientPortalProfilePage() {
  const clientsQuery = useQuery({
    queryKey: ['client-portal-profiles'],
    queryFn: () => fetchClientsRequest({ limit: 50 }),
  });

  const clients = clientsQuery.data?.clients || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy">My Organization Profile</h1>
        <p className="mt-1 text-sm text-slate-500">
          Verified business and registration details linked to your CA Practice Hub portal account.
        </p>
      </div>

      {clientsQuery.isLoading ? (
        <LoadingState rows={4} />
      ) : clientsQuery.isError ? (
        <ErrorState
          title="Unable to load organization profile"
          message={clientsQuery.error?.message}
          onRetry={() => clientsQuery.refetch()}
        />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No active client organization linked yet"
          description="Your user account is active, but no client entity has been linked by your CA firm administrator yet. Please contact your CA firm for entity onboarding."
        />
      ) : (
        <div className="space-y-4">
          {clients.map((client) => (
            <Card key={client.id}>
              <CardHeader>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{client.legalName}</CardTitle>
                    <StatusBadge variant={CLIENT_STATUS_BADGE[client.status] || 'neutral'} dot>
                      {client.status}
                    </StatusBadge>
                    {client.portalLink?.isPrimaryContact && (
                      <StatusBadge variant="primary">Primary Contact</StatusBadge>
                    )}
                  </div>
                  <CardDescription>
                    <span className="font-mono">{client.clientCode}</span> • {formatEntityType(client.entityType)}
                    {client.tradeName ? ` • Trade Name: ${client.tradeName}` : ''}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2 text-xs">
                <div className="space-y-2 rounded-md border border-line bg-slate-50/60 p-3.5">
                  <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-500 text-[11px]">
                    <ShieldCheck className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    Tax &amp; Statutory Identifiers
                  </p>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">PAN</span>
                    <span className="font-medium text-navy">{client.pan || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">GSTIN</span>
                    <span className="font-medium text-navy">{client.gstin || 'Not registered'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">TAN</span>
                    <span className="font-medium text-navy">{client.tan || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-500">CIN</span>
                    <span className="font-medium text-navy">{client.cin || '—'}</span>
                  </div>
                </div>

                <div className="space-y-2 rounded-md border border-line bg-slate-50/60 p-3.5">
                  <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-500 text-[11px]">
                    <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Registered Contact &amp; Address
                  </p>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="text-slate-500">Contact Person</span>
                    <span className="font-medium text-navy">{client.contactPerson || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="flex items-center gap-1 text-slate-500">
                      <Mail className="h-3 w-3" aria-hidden="true" /> Email
                    </span>
                    <span className="font-medium text-navy">{client.primaryEmail || '—'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-line">
                    <span className="flex items-center gap-1 text-slate-500">
                      <Phone className="h-3 w-3" aria-hidden="true" /> Phone
                    </span>
                    <span className="font-medium text-navy">{client.primaryPhone || '—'}</span>
                  </div>
                  <div className="pt-1">
                    <span className="text-slate-500 block">Address</span>
                    <span className="font-medium text-navy">
                      {[client.addressLine, client.city, client.state, client.pincode].filter(Boolean).join(', ') || '—'}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
