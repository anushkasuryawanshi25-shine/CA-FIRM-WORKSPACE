import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  History,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { documentRequestKeys, fetchDocumentRequestByIdRequest } from '@/api/documentRequests.api';
import { downloadAuthorizedDocumentRequest, uploadRequestItemDocumentRequest } from '@/api/documents.api';
import { invalidateDocumentLifecycleQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { CollectionProgress } from '@/features/documents/CollectionProgress';
import { DocumentVersionHistoryDialog } from '@/features/documents/DocumentVersionHistoryDialog';
import { ItemUploadDialog } from '@/features/documents/ItemUploadDialog';
import { formatFileSize } from '@/features/documents/documentConstants';
import {
  DOCUMENT_REQUEST_STATUS_BADGE,
  formatDocumentRequestStatus,
  formatRequestItemStatus,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  REQUEST_ITEM_STATUS_BADGE,
  REQUEST_TYPE_LABELS,
} from './documentRequestConstants';

export function ClientPortalDocumentRequestDetailsPage() {
  const { requestId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [uploadTargetItem, setUploadTargetItem] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [historyDocument, setHistoryDocument] = useState(null);
  const [downloadingDocId, setDownloadingDocId] = useState(null);

  const detailQuery = useQuery({
    queryKey: documentRequestKeys.detail(requestId, `CLIENT:${user?.id || 'anon'}`),
    queryFn: ({ signal }) => fetchDocumentRequestByIdRequest(requestId, { signal }),
    enabled: Boolean(requestId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const req = detailQuery.data;

  const uploadMutation = useMutation({
    mutationFn: ({ itemId, formData }) =>
      uploadRequestItemDocumentRequest(itemId, formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success('Document uploaded successfully');
      setUploadTargetItem(null);
      setUploadProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        requestId: res?.documentRequest?.id || requestId,
        clientId: res?.documentRequest?.clientId || req?.clientId,
        filingId: res?.documentRequest?.filingId || req?.filingId,
        documentId: res?.document?.id,
      });
    },
    onError: () => setUploadProgress(0),
  });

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

  const handleDownloadCurrent = async (item) => {
    if (!item?.document?.id || !item.currentVersion) return;
    setDownloadingDocId(item.document.id);
    try {
      await downloadAuthorizedDocumentRequest(item.document.id, {
        versionId: item.currentVersion.id,
        fallbackFileName: item.currentVersion.originalFileName,
      });
      toast.success(`Downloaded ${item.currentVersion.originalFileName}`);
    } catch (err) {
      toast.error(err?.message || 'Unable to download document');
    } finally {
      setDownloadingDocId(null);
    }
  };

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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={detailQuery.isFetching}
            onClick={() => detailQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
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

      {req.status === 'CANCELLED' && (
        <div className="rounded-md border border-danger/30 bg-red-50 px-4 py-3 text-xs text-danger">
          This document request was cancelled{req.cancelledAt ? ` on ${formatUtcDateDDMMMYYYY(req.cancelledAt)}` : ''}. Historical uploaded files remain available for download below.
        </div>
      )}

      {req.status === 'COMPLETED' && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Collection Completed{req.completedAt ? ` on ${formatUtcDateDDMMMYYYY(req.completedAt)}` : ''}.
            </p>
            {req.closureSummary?.waivedCount > 0 && (
              <p className="mt-0.5">
                {req.closureSummary.waivedCount} unsubmitted optional item(s) were closed cleanly by the firm team.
              </p>
            )}
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
              Request Overview &amp; Progress
            </CardTitle>
            <CardDescription>Instructions, deadlines, and live collection completion status.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <CollectionProgress progress={req.collectionProgress} />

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
              Upload matching files, review correction instructions if requested, and download submitted versions.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-line rounded-md border border-line">
            {items.map((item, idx) => (
              <div key={item.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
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

                  {item.status === 'CORRECTION_REQUIRED' && item.latestRejectionReason && (
                    <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">Action Needed — Correction Instructions</p>
                        <p className="whitespace-pre-wrap text-navy">{item.latestRejectionReason}</p>
                      </div>
                    </div>
                  )}

                  {item.currentVersion && (
                    <p className="text-[11px] text-slate-600">
                      Current submission: <strong className="text-navy">{item.currentVersion.originalFileName}</strong>{' '}
                      (v{item.currentVersion.versionNumber}, {formatFileSize(item.currentVersion.fileSizeBytes)}, uploaded{' '}
                      {formatUtcDateTime(item.currentVersion.createdAt)})
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {item.canClientUpload && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        uploadMutation.reset();
                        setUploadTargetItem(item);
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      {item.status === 'CORRECTION_REQUIRED' ? 'Upload Corrected File' : 'Upload Document'}
                    </Button>
                  )}

                  {item.document && item.currentVersion && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={downloadingDocId === item.document.id}
                        onClick={() => handleDownloadCurrent(item)}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setHistoryDocument(item.document)}
                      >
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Versions ({item.versionsCount})
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <ItemUploadDialog
        open={Boolean(uploadTargetItem)}
        onOpenChange={(open) => !open && setUploadTargetItem(null)}
        item={uploadTargetItem}
        onUpload={(itemId, formData) => uploadMutation.mutateAsync({ itemId, formData })}
        isSubmitting={uploadMutation.isPending}
        uploadProgress={uploadProgress}
        serverError={uploadMutation.error}
      />

      <DocumentVersionHistoryDialog
        open={Boolean(historyDocument)}
        onOpenChange={(open) => !open && setHistoryDocument(null)}
        document={historyDocument}
        role="CLIENT"
      />
    </div>
  );
}
