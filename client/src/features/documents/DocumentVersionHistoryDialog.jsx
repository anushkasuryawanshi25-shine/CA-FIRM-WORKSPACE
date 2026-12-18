import React, { useState } from 'react';
import { AlertTriangle, Download, History } from 'lucide-react';
import { toast } from 'sonner';
import { downloadAuthorizedDocumentRequest } from '@/api/documents.api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import {
  DOCUMENT_REVIEW_DECISION_BADGE,
  DOCUMENT_REVIEW_DECISION_LABELS,
  formatFileSize,
  formatUtcDateTime,
  UPLOAD_SOURCE_LABELS,
} from './documentConstants';

export function DocumentVersionHistoryDialog({
  open,
  onOpenChange,
  document,
  role = 'CLIENT',
}) {
  const [downloadingVersionId, setDownloadingVersionId] = useState(null);

  if (!document) return null;
  const versions = document.versions || [];
  const isClient = role === 'CLIENT';

  const handleDownload = async (version) => {
    setDownloadingVersionId(version.id);
    try {
      await downloadAuthorizedDocumentRequest(document.id, {
        versionId: version.id,
        fallbackFileName: version.originalFileName,
      });
      toast.success(`Downloaded v${version.versionNumber}: ${version.originalFileName}`);
    } catch (err) {
      toast.error(err?.message || 'Unable to download document version');
    } finally {
      setDownloadingVersionId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" aria-hidden="true" />
            Version History — {document.title}
          </DialogTitle>
          <DialogDescription>
            Every uploaded version and verification review record is preserved immutably.
          </DialogDescription>
        </DialogHeader>

        {versions.length === 0 ? (
          <p className="py-4 text-xs text-slate-500">No document versions recorded yet.</p>
        ) : (
          <div className="divide-y divide-line rounded-md border border-line">
            {versions.map((v) => {
              const uploaderDisplay = isClient
                ? v.uploaderLabel || UPLOAD_SOURCE_LABELS[v.uploadSource] || 'Portal'
                : `${v.uploadedBy?.fullName || 'User'} (${UPLOAD_SOURCE_LABELS[v.uploadSource] || v.uploadSource})`;

              return (
                <div key={v.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge variant={v.isCurrent ? 'primary' : 'neutral'}>
                          v{v.versionNumber} {v.isCurrent ? '(Current)' : '(Historical)'}
                        </StatusBadge>
                        <span className="font-semibold text-navy break-all">{v.originalFileName}</span>
                        {v.isDuplicateHash && (
                          <StatusBadge variant="warning">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Duplicate Content Notice
                          </StatusBadge>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {formatFileSize(v.fileSizeBytes)} • {v.mimeType} • Uploaded {formatUtcDateTime(v.createdAt)} • By{' '}
                        <strong className="text-navy">{uploaderDisplay}</strong>
                      </p>
                      {!isClient && v.sha256Hash && (
                        <p className="text-[10px] font-mono text-slate-400 break-all">
                          SHA-256: {v.sha256Hash}
                        </p>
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
                    <div className="space-y-1.5 rounded-md border border-line bg-slate-50/80 p-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Verification History
                      </p>
                      {v.reviews.map((rev) => (
                        <div key={rev.id} className="space-y-0.5 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge variant={DOCUMENT_REVIEW_DECISION_BADGE[rev.decision] || 'neutral'}>
                              {DOCUMENT_REVIEW_DECISION_LABELS[rev.decision] || rev.decision}
                            </StatusBadge>
                            <span className="text-slate-600">
                              {isClient
                                ? rev.reviewerLabel || 'Compliance Team'
                                : rev.reviewer?.fullName || 'Staff'}
                            </span>
                            <span className="text-slate-400 tabular-nums">
                              {formatUtcDateTime(rev.reviewedAt)}
                            </span>
                          </div>
                          {rev.remarks && (
                            <p className="text-navy whitespace-pre-wrap pl-1">
                              &ldquo;{rev.remarks}&rdquo;
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
