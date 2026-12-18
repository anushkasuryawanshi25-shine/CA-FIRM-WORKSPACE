import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calendar, FileCheck2, History } from 'lucide-react';
import { fetchFilingByIdRequest, filingKeys } from '@/api/filings.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { FilingStatusTimeline } from './FilingStatusTimeline';
import { FilingDocumentRequestsSection } from '../documentRequests/FilingDocumentRequestsSection';
import { FilingDocumentsSection } from '../documents/FilingDocumentsSection';
import {
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  getFilingStatusVariant,
} from './filingConstants';

export function ClientPortalFilingDetailsPage() {
  const { filingId } = useParams();
  const { user } = useAuth();

  const filingQuery = useQuery({
    queryKey: filingKeys.detail(filingId, `CLIENT:${user?.id || 'anon'}`),
    queryFn: ({ signal }) => fetchFilingByIdRequest(filingId, { signal }),
    enabled: Boolean(filingId),
  });

  const filing = filingQuery.data;

  if (filingQuery.isLoading) {
    return <LoadingState rows={5} />;
  }

  if (filingQuery.isError || !filing) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/client/filings">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to My Filings
          </Link>
        </Button>
        <ErrorState
          title="Unable to load filing"
          message={filingQuery.error?.message || 'Filing record was not found.'}
          onRetry={() => filingQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/client/filings">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to My Filings
            </Link>
          </Button>
          <StatusBadge variant={getFilingStatusVariant(filing.status)} dot>
            {formatFilingStatusLabel(filing.status)}
          </StatusBadge>
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy">
          {filing.service?.name} — {filing.periodLabel}
        </h1>
        <p className="text-sm text-slate-500">
          {filing.client?.legalName} ({filing.client?.clientCode}) • {filing.service?.code}
          {filing.financialYear ? ` • ${filing.financialYear}` : ''}
        </p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
              Filing Summary
            </CardTitle>
            <CardDescription>
              Read-only compliance milestones recorded by your CA firm. Submission dates reflect entries recorded by your CA firm and do not represent a live government portal connection.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Period Key</p>
              <p className="mt-1 font-mono font-semibold text-navy">{filing.filingPeriodKey}</p>
            </div>
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Statutory Due Date
              </p>
              <p className="mt-1 font-semibold text-navy tabular-nums">
                {formatUtcDateDDMMMYYYY(filing.statutoryDueDate)}
              </p>
            </div>
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Recorded Filing Date</p>
              <p className="mt-1 font-semibold text-navy tabular-nums">
                {filing.filedAt ? formatUtcDateDDMMMYYYY(filing.filedAt) : 'Not filed yet'}
              </p>
            </div>
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Completed Date</p>
              <p className="mt-1 font-semibold text-navy tabular-nums">
                {filing.completedAt ? formatUtcDateDDMMMYYYY(filing.completedAt) : 'In progress'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <FilingDocumentRequestsSection
        filing={filing}
        role="CLIENT"
        actorScope={`CLIENT:${user?.id || 'anon'}`}
      />

      <FilingDocumentsSection
        filing={filing}
        role="CLIENT"
        actorScope={`CLIENT:${user?.id || 'anon'}`}
      />

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Filing Timeline
            </CardTitle>
            <CardDescription>
              Recorded compliance status milestones for this engagement.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <FilingStatusTimeline history={filing.statusHistory || []} clientSafe />
        </CardContent>
      </Card>
    </div>
  );
}
