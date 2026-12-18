import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, FileText, History, RefreshCw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  documentKeys,
  downloadAuthorizedDocumentRequest,
  fetchDocumentByIdRequest,
  uploadStandaloneDocumentVersionRequest,
} from '@/api/documents.api';
import { invalidateDocumentLifecycleQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { StandaloneVersionUploadDialog } from './StandaloneVersionUploadDialog';
import {
  DOCUMENT_REVIEW_DECISION_BADGE,
  DOCUMENT_REVIEW_DECISION_LABELS,
  DOCUMENT_VERIFICATION_STATUS_BADGE,
  formatFileSize,
  formatUtcDateTime,
  UPLOAD_SOURCE_LABELS,
} from './documentConstants';

export function DocumentDetailsPage() {
  const { documentId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const role = user?.role || 'CLIENT';
  const isAdmin = role === 'ADMIN';
  const isClient = role === 'CLIENT';
  const actorScope = `${role}:${user?.id || 'anon'}`;

  const basePath = isClient ? '/client/documents' : isAdmin ? '/admin/documents' : '/staff/documents';
  const reqBasePath = isClient
    ? '/client/document-requests'
    : isAdmin
      ? '/admin/document-requests'
      : '/staff/document-requests';

  const [versionDialogOpen, setVersionDialogOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [downloadingVersionId, setDownloadingVersionId] = useState(null);

  const detailQuery = useQuery({
    queryKey: documentKeys.detail(documentId, actorScope),
    queryFn: ({ signal }) => fetchDocumentByIdRequest(documentId, { signal }),
    enabled: Boolean(documentId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const versionMutation = useMutation({
    mutationFn: ({ docId, formData }) =>
      uploadStandaloneDocumentVersionRequest(docId, formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Uploaded v${res?.version?.versionNumber || ''} successfully`);
      setVersionDialogOpen(false);
      setUploadProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        documentId,
        clientId: res?.document?.clientId,
        filingId: res?.document?.filingId,
      });
    },
    onError: () => {
      setUploadProgress(0);
    },
  });

  const doc = detailQuery.data;

  if (detailQuery.isLoading) {
    return <LoadingState rows={5} />;
  }

  if (detailQuery.isError || !doc) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={basePath}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Document Vault
          </Link>
        </Button>
        <ErrorState
          title="Unable to load document"
          message={detailQuery.error?.message || 'Document was not found or access was denied.'}
          onRetry={() => detailQuery.refetch()}
        />
      </div>
    );
  }

  const handleDownload = async (version = null) => {
    const targetVer = version || doc.currentVersion;
    if (!targetVer) return;
    setDownloadingVersionId(targetVer.id);
    try {
      await downloadAuthorizedDocumentRequest(doc.id, {
        versionId: targetVer.id,
        fallbackFileName: targetVer.originalFileName,
      });
      toast.success(`Downloaded ${targetVer.originalFileName}`);
    } catch (err) {
      toast.error(err?.message || 'Unable to download document');
    } finally {
      setDownloadingVersionId(null);
    }
  };

  const canUploadNewVersion = Boolean(!isClient && !isAdmin && doc.permissions?.canUploadStandaloneVersion);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={basePath}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Document Vault
              </Link>
            </Button>
            <StatusBadge variant={DOCUMENT_VERIFICATION_STATUS_BADGE[doc.verificationStatus] || 'neutral'}>
              {doc.verificationStatusLabel}
            </StatusBadge>
            <StatusBadge variant="neutral">v{doc.currentVersionNumber}</StatusBadge>
            <StatusBadge variant="neutral">{doc.category}</StatusBadge>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">{doc.title}</h1>
          <p className="text-sm text-slate-500">
            {doc.client?.legalName} ({doc.client?.clientCode})
            {doc.documentRequestId && (
              <>
                {' '}• Request:{' '}
                <Link to={`${reqBasePath}/${doc.documentRequestId}`} className="font-medium text-primary hover:underline">
                  {doc.requestItem?.requestTitle || 'Open Document Request'}
                </Link>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          {doc.currentVersion && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloadingVersionId === doc.currentVersion.id}
              onClick={() => handleDownload(doc.currentVersion)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Current (v{doc.currentVersionNumber})
            </Button>
          )}
          {canUploadNewVersion && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                versionMutation.reset();
                setVersionDialogOpen(true);
              }}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload New Version
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
              Document Metadata
            </CardTitle>
            <CardDescription>Source provenance, client/filing association, and integrity verification.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Source Type</p>
            <p className="font-semibold text-navy">
              {doc.isStandalone ? 'Standalone Vault Document' : 'Request-Linked Submission'}
            </p>
          </div>
          <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Filing Link</p>
            <p className="font-semibold text-navy">
              {doc.filing ? `${doc.filing.service?.code} — ${doc.filing.periodLabel}` : 'Client-General (No Filing)'}
            </p>
          </div>
          <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Current Version File</p>
            <p className="font-semibold text-navy break-all">
              {doc.currentVersion?.originalFileName || '—'} ({formatFileSize(doc.currentVersion?.fileSizeBytes)})
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" aria-hidden="true" />
              Immutable Version &amp; Review History ({doc.versions?.length || 0})
            </CardTitle>
            <CardDescription>
              All stored versions (current and superseded) and verification remarks cannot be overwritten or deleted.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-line rounded-md border border-line">
            {(doc.versions || []).map((v) => (
              <div key={v.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge variant={v.isCurrent ? 'primary' : 'neutral'}>
                        v{v.versionNumber} {v.isCurrent ? '(Current)' : '(Historical)'}
                      </StatusBadge>
                      <span className="font-semibold text-navy break-all">{v.originalFileName}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatFileSize(v.fileSizeBytes)} • {v.mimeType} • {formatUtcDateTime(v.createdAt)} •{' '}
                      {isClient
                        ? v.uploaderLabel || UPLOAD_SOURCE_LABELS[v.uploadSource]
                        : `${v.uploadedBy?.fullName || 'User'} (${UPLOAD_SOURCE_LABELS[v.uploadSource]})`}
                    </p>
                    {!isClient && v.sha256Hash && (
                      <p className="text-[10px] font-mono text-slate-400 break-all">SHA-256: {v.sha256Hash}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={downloadingVersionId === v.id}
                    onClick={() => handleDownload(v)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download v{v.versionNumber}
                  </Button>
                </div>

                {Array.isArray(v.reviews) && v.reviews.length > 0 && (
                  <div className="rounded-md border border-line bg-slate-50/70 p-2.5 space-y-1">
                    {v.reviews.map((rev) => (
                      <div key={rev.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                        <StatusBadge variant={DOCUMENT_REVIEW_DECISION_BADGE[rev.decision] || 'neutral'}>
                          {DOCUMENT_REVIEW_DECISION_LABELS[rev.decision] || rev.decision}
                        </StatusBadge>
                        <span className="text-slate-600">
                          {isClient ? rev.reviewerLabel || 'Compliance Team' : rev.reviewer?.fullName}
                        </span>
                        <span className="text-slate-400">{formatUtcDateTime(rev.reviewedAt)}</span>
                        {rev.remarks && <span className="text-navy">— &ldquo;{rev.remarks}&rdquo;</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {canUploadNewVersion && (
        <StandaloneVersionUploadDialog
          open={versionDialogOpen}
          onOpenChange={setVersionDialogOpen}
          document={doc}
          onUploadVersion={(docId, formData) => versionMutation.mutateAsync({ docId, formData })}
          onRefreshLatest={() => detailQuery.refetch()}
          isSubmitting={versionMutation.isPending}
          uploadProgress={uploadProgress}
          serverError={versionMutation.error}
        />
      )}
    </div>
  );
}
