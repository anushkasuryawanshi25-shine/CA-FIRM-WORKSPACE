import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, Eye, FileText, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { downloadAuthorizedDocumentRequest } from '@/api/documents.api';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  DOCUMENT_VERIFICATION_STATUS_BADGE,
  formatFileSize,
  formatUtcDateDDMMMYYYY,
} from './documentConstants';

export function DocumentsTableSection({
  documents = [],
  pagination = { page: 1, totalPages: 1, total: 0 },
  isLoading = false,
  isError = false,
  error = null,
  onRetry,
  onPageChange,
  role = 'STAFF',
  basePath = '/staff/documents',
  hideClientColumn = false,
  hideFilingColumn = false,
  onUploadStandaloneVersion = null,
}) {
  const [downloadingId, setDownloadingId] = useState(null);
  const isStaff = role === 'STAFF';
  const isClient = role === 'CLIENT';

  if (isLoading) {
    return <LoadingState rows={5} />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load documents"
        message={error?.message || 'An error occurred while fetching documents.'}
        onRetry={onRetry}
      />
    );
  }

  if (documents.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No documents found"
        description="Adjust active filters or upload documents against a request or standalone vault."
      />
    );
  }

  const handleDownload = async (doc) => {
    setDownloadingId(doc.id);
    try {
      await downloadAuthorizedDocumentRequest(doc.id, {
        versionId: doc.currentVersion?.id,
        fallbackFileName: doc.currentVersion?.originalFileName || doc.title,
      });
      toast.success(`Downloaded ${doc.currentVersion?.originalFileName || doc.title}`);
    } catch (err) {
      toast.error(err?.message || 'Failed to download document');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-line bg-surface overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Document</TableHead>
              {!hideClientColumn && <TableHead>Client</TableHead>}
              {!hideFilingColumn && <TableHead>Context</TableHead>}
              <TableHead>Version &amp; File</TableHead>
              <TableHead>Verification Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {documents.map((doc) => (
              <TableRow key={doc.id}>
                <TableCell className="align-top">
                  <div className="space-y-1">
                    <Link to={`${basePath}/${doc.id}`} className="font-semibold text-navy hover:text-primary hover:underline">
                      {doc.title}
                    </Link>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge variant="neutral">{doc.category}</StatusBadge>
                      <StatusBadge variant={doc.isStandalone ? 'neutral' : 'primary'}>
                        {doc.isStandalone ? 'Standalone Vault' : 'Request-Linked'}
                      </StatusBadge>
                      {doc.currentVersion?.isDuplicateHash && (
                        <StatusBadge variant="warning">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Duplicate Hash
                        </StatusBadge>
                      )}
                    </div>
                  </div>
                </TableCell>

                {!hideClientColumn && (
                  <TableCell className="align-top text-xs">
                    <p className="font-medium text-navy">{doc.client?.legalName}</p>
                    <p className="font-mono text-[11px] text-slate-500">{doc.client?.clientCode}</p>
                  </TableCell>
                )}

                {!hideFilingColumn && (
                  <TableCell className="align-top text-xs">
                    {doc.filing ? (
                      <div>
                        <p className="font-medium text-navy">{doc.filing.service?.code}</p>
                        <p className="text-[11px] text-slate-500">{doc.filing.periodLabel}</p>
                      </div>
                    ) : (
                      <span className="text-slate-500">Client General</span>
                    )}
                  </TableCell>
                )}

                <TableCell className="align-top text-xs">
                  <p className="font-medium text-navy break-all max-w-[220px]">
                    {doc.currentVersion?.originalFileName || '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    v{doc.currentVersionNumber} • {formatFileSize(doc.currentVersion?.fileSizeBytes)} •{' '}
                    {formatUtcDateDDMMMYYYY(doc.updatedAt)}
                  </p>
                </TableCell>

                <TableCell className="align-top">
                  <StatusBadge variant={DOCUMENT_VERIFICATION_STATUS_BADGE[doc.verificationStatus] || 'neutral'}>
                    {doc.verificationStatusLabel}
                  </StatusBadge>
                </TableCell>

                <TableCell className="align-top text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={downloadingId === doc.id}
                      onClick={() => handleDownload(doc)}
                      aria-label={`Download ${doc.title}`}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download
                    </Button>
                    {isStaff && !isClient && doc.permissions?.canUploadStandaloneVersion && onUploadStandaloneVersion && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onUploadStandaloneVersion(doc)}
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        New Version
                      </Button>
                    )}
                    <Button asChild variant="ghost" size="sm">
                      <Link to={`${basePath}/${doc.id}`}>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Details
                      </Link>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} documents)
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pagination.page <= 1}
              onClick={() => onPageChange(pagination.page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => onPageChange(pagination.page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
