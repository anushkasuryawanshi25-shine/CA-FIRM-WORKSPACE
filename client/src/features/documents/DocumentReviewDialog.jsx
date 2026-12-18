import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Download, RefreshCw } from 'lucide-react';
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
import { FormField } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { formatFileSize, formatUtcDateTime } from './documentConstants';

export function DocumentReviewDialog({
  open,
  onOpenChange,
  item,
  onSubmitReview,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const [decision, setDecision] = useState('ACCEPTED');
  const [remarks, setRemarks] = useState('');
  const [localError, setLocalError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    setDecision('ACCEPTED');
    setRemarks('');
    setLocalError(null);
  }, [open, item?.id, item?.currentVersion?.id]);

  if (!item || !item.currentVersion) return null;

  const doc = item.document;
  const currentVersion = item.currentVersion;
  const canMarkUnderReview = item.status !== 'UNDER_REVIEW';
  const isStaleError =
    serverError?.code === 'STALE_DOCUMENT_VERSION' ||
    serverError?.code === 'STALE_REQUEST_ITEM_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_CONFLICT';

  const handleDownloadCurrent = async () => {
    if (!doc?.id) return;
    setDownloading(true);
    try {
      await downloadAuthorizedDocumentRequest(doc.id, {
        versionId: currentVersion.id,
        fallbackFileName: currentVersion.originalFileName,
      });
      toast.success(`Downloaded ${currentVersion.originalFileName}`);
    } catch (err) {
      toast.error(err?.message || 'Unable to download submission');
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = remarks.trim();
    if (decision === 'CORRECTION_REQUIRED' && trimmed.length < 5) {
      setLocalError('Provide clear client-facing correction instructions (at least 5 characters).');
      return;
    }

    await onSubmitReview(item.id, {
      decision,
      remarks: trimmed || null,
      expectedVersionId: currentVersion.id,
      expectedItemUpdatedAt: item.updatedAt,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Review Submission — {item.title}</DialogTitle>
          <DialogDescription>
            Verify version v{currentVersion.versionNumber}. Staff approval is final operational approval.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-navy break-all">{currentVersion.originalFileName}</p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                v{currentVersion.versionNumber} • {formatFileSize(currentVersion.fileSizeBytes)} •{' '}
                {formatUtcDateTime(currentVersion.createdAt)}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloading}
              onClick={handleDownloadCurrent}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download File
            </Button>
          </div>
          {currentVersion.isDuplicateHash && (
            <div className="flex items-center gap-1.5 text-[11px] text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span>Matches another uploaded file checksum for this client.</span>
            </div>
          )}
        </div>

        {(localError || serverError) && (
          <div className="rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger space-y-2" role="alert">
            <p>{localError || serverError?.message}</p>
            {isStaleError && onRefreshLatest && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await onRefreshLatest();
                  onOpenChange(false);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Latest Submission
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Verification Decision" required>
            <div className="space-y-2 pt-1 text-xs">
              <label className="flex items-center gap-2 rounded-md border border-line p-2.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="radio"
                  name="review-decision"
                  value="ACCEPTED"
                  checked={decision === 'ACCEPTED'}
                  onChange={() => setDecision('ACCEPTED')}
                />
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-navy">Accept Document</span>
                  <p className="text-[11px] text-slate-500">Marks requirement Accepted (final).</p>
                </div>
              </label>

              <label className="flex items-center gap-2 rounded-md border border-line p-2.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="radio"
                  name="review-decision"
                  value="CORRECTION_REQUIRED"
                  checked={decision === 'CORRECTION_REQUIRED'}
                  onChange={() => setDecision('CORRECTION_REQUIRED')}
                />
                <AlertTriangle className="h-4 w-4 text-danger" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-navy">Request Correction</span>
                  <p className="text-[11px] text-slate-500">Rejects current version with mandatory instructions.</p>
                </div>
              </label>

              {canMarkUnderReview && (
                <label className="flex items-center gap-2 rounded-md border border-line p-2.5 cursor-pointer hover:bg-slate-50">
                  <input
                    type="radio"
                    name="review-decision"
                    value="UNDER_REVIEW"
                    checked={decision === 'UNDER_REVIEW'}
                    onChange={() => setDecision('UNDER_REVIEW')}
                  />
                  <Clock className="h-4 w-4 text-teal" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-navy">Mark Under Review</span>
                    <p className="text-[11px] text-slate-500">Signals active inspection before final approval/rejection.</p>
                  </div>
                </label>
              )}
            </div>
          </FormField>

          <FormField
            label={decision === 'CORRECTION_REQUIRED' ? 'Correction Instructions (Visible to Client)' : 'Review Remarks (Optional)'}
            htmlFor="review-remarks-input"
            required={decision === 'CORRECTION_REQUIRED'}
          >
            <textarea
              id="review-remarks-input"
              rows={3}
              value={remarks}
              disabled={isSubmitting}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={2000}
              placeholder={
                decision === 'CORRECTION_REQUIRED'
                  ? 'Specify exactly what is invalid or missing so the client can resubmit accurately...'
                  : 'Optional review note...'
              }
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={decision === 'CORRECTION_REQUIRED' ? 'danger' : 'primary'}
              loading={isSubmitting}
            >
              {decision === 'ACCEPTED'
                ? 'Approve Document'
                : decision === 'CORRECTION_REQUIRED'
                  ? 'Send Correction Request'
                  : 'Save Under Review'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
