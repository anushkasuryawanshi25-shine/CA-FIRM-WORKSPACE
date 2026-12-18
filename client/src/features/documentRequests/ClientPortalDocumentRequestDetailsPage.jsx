import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calendar, FileText, Info } from 'lucide-react';
import { documentRequestKeys, fetchDocumentRequestByIdRequest } from '@/api/documentRequests.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  DOCUMENT_REQUEST_STATUS_BADGE,
  formatDocumentRequestStatus,
  formatRequestItemStatus,
  formatUtcDateDDMMMYYYY,
  REQUEST_ITEM_STATUS_BADGE,
  REQUEST_TYPE_LABELS,
} from './documentRequestConstants';

export function ClientPortalDocumentRequestDetailsPage() {
  const { requestId } = useParams();
  const { user } = useAuth();

  const detailQuery = useQuery({
    queryKey: documentRequestKeys.detail(requestId, `CLIENT:${user?.id || 'anon'}`),
    queryFn: ({ signal }) => fetchDocumentRequestByIdRequest(requestId, { signal }),
    enabled: Boolean(requestId),
  });

  const req = detailQuery.data;

  if (detailQuery.isLoading) {
    return <LoadingState rows={5} />;
  }

  if (detailQuery.isError || !req) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/client/document-requests">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Document Requests
          </Link>
        </Button>
        <ErrorState
          title="Unable to load document request"
          message={detailQuery.error?.message || 'Document request was not found or access was denied.'}
          onRetry={() => detailQuery.refetch()}
        />
      </div>
    );
  }

  const items = req.items || [];

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/client/document-requests">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Document Requests
            </Link>
          </Button>
          <StatusBadge variant={DOCUMENT_REQUEST_STATUS_BADGE[req.status] || 'neutral'} dot>
            {formatDocumentRequestStatus(req.status)}
          </StatusBadge>
          <StatusBadge variant="neutral">{REQUEST_TYPE_LABELS[req.requestType]}</StatusBadge>
          {req.isOverdue && <StatusBadge variant="danger">Overdue</StatusBadge>}
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy">{req.title}</h1>
        <p className="text-sm text-slate-500">
          {req.client?.legalName} ({req.client?.clientCode})
          {req.filing && (
            <>
              {' '}
              • Filing:{' '}
              <Link to={`/client/filings/${req.filing.id}`} className="font-medium text-primary hover:underline">
                {req.filing.service?.name} — {req.filing.periodLabel}
              </Link>
            </>
          )}
        </p>
      </div>

      {req.status === 'CANCELLED' ? (
        <div className="rounded-md border border-danger/30 bg-red-50 px-4 py-3 text-xs text-danger">
          This document request was cancelled{req.cancelledAt ? ` on ${formatUtcDateDDMMMYYYY(req.cancelledAt)}` : ''}. No document submission is required for this request.
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-md border border-indigo-100 bg-indigo-50/70 px-4 py-2.5 text-xs text-slate-700">
          <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Direct file uploads will become available in the next release. Please keep the requested records ready in the listed file formats.
          </span>
        </div>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
              Request Overview
            </CardTitle>
            <CardDescription>Instructions and deadline details for your organization.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Overall Due Date
              </p>
              <p className={`mt-1 font-semibold tabular-nums ${req.isOverdue ? 'text-danger' : 'text-navy'}`}>
                {req.dueDate ? formatUtcDateDDMMMYYYY(req.dueDate) : 'No deadline specified'}
              </p>
            </div>
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Requirements Count</p>
              <p className="mt-1 font-semibold text-navy tabular-nums">
                {req.itemsSummary?.total ?? 0} total ({req.itemsSummary?.mandatory ?? 0} mandatory)
              </p>
            </div>
            <div className="rounded-md border border-line bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Requested On</p>
              <p className="mt-1 font-semibold text-navy tabular-nums">
                {formatUtcDateDDMMMYYYY(req.createdAt)}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-line bg-surface p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Instructions</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-navy">
              {req.instructions || 'No additional instructions provided.'}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Requested Documents ({items.length})</CardTitle>
            <CardDescription>
              Check mandatory status, accepted file formats, maximum size per file, and individual due dates.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-line rounded-md border border-line">
            {items.map((item, idx) => (
              <div key={item.id} className="p-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-navy tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="font-semibold text-sm text-navy">{item.title}</span>
                  <StatusBadge variant={item.isMandatory ? 'primary' : 'neutral'}>
                    {item.isMandatory ? 'Mandatory' : 'Optional'}
                  </StatusBadge>
                  <StatusBadge variant={REQUEST_ITEM_STATUS_BADGE[item.status] || 'neutral'}>
                    {formatRequestItemStatus(item.status)}
                  </StatusBadge>
                  {item.isOverdue && <StatusBadge variant="danger">Overdue</StatusBadge>}
                </div>

                {item.description && <p className="text-xs text-slate-600">{item.description}</p>}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                  <span>
                    Accepted formats: <strong className="font-mono uppercase text-navy">{item.acceptedFormats}</strong>
                  </span>
                  <span>
                    Max file size: <strong className="text-navy">{item.maxFileSizeMb} MB</strong>
                  </span>
                  <span>
                    Deadline:{' '}
                    <strong className={item.isOverdue ? 'text-danger' : 'text-navy'}>
                      {item.dueDate
                        ? formatUtcDateDDMMMYYYY(item.dueDate)
                        : req.dueDate
                          ? formatUtcDateDDMMMYYYY(req.dueDate)
                          : 'No deadline'}
                    </strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
