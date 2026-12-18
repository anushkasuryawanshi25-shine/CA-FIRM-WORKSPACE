import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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
import { FileUploadDropzone } from './FileUploadDropzone';

export function ItemUploadDialog({
  open,
  onOpenChange,
  item,
  isStaffOffline = false,
  onUpload,
  isSubmitting = false,
  uploadProgress = 0,
  serverError = null,
}) {
  const [file, setFile] = useState(null);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setNotes('');
  }, [open, item?.id]);

  if (!item) return null;

  const isResubmission = item.status === 'CORRECTION_REQUIRED';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file || isSubmitting) return;
    const formData = new FormData();
    formData.append('file', file);
    if (notes.trim()) {
      formData.append('notes', notes.trim());
    }
    if (item.updatedAt) {
      formData.append('expectedItemUpdatedAt', item.updatedAt);
    }
    await onUpload(item.id, formData);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isResubmission
              ? `Resubmit Corrected Document — ${item.title}`
              : isStaffOffline
                ? `Offline Staff Upload — ${item.title}`
                : `Upload Document — ${item.title}`}
          </DialogTitle>
          <DialogDescription>
            {isStaffOffline
              ? 'Upload a client document received offline. Origin is recorded as Staff Offline Upload.'
              : isResubmission
                ? 'Upload a corrected version. Previous versions and review remarks remain preserved.'
                : 'Select and upload a document matching the accepted file specifications.'}
          </DialogDescription>
        </DialogHeader>

        {isResubmission && item.latestRejectionReason && (
          <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-red-50 px-3 py-2.5 text-xs text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold">Correction Instructions</p>
              <p className="whitespace-pre-wrap text-navy">{item.latestRejectionReason}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FileUploadDropzone
            acceptedFormats={item.acceptedFormats}
            maxFileSizeMb={item.maxFileSizeMb}
            selectedFile={file}
            onSelectFile={setFile}
            uploading={isSubmitting}
            uploadProgress={uploadProgress}
            validationError={serverError?.message || null}
          />

          <FormField
            label="Submission Note (Optional)"
            htmlFor="item-upload-notes"
            hint="Optional brief context recorded in audit metadata."
          >
            <textarea
              id="item-upload-notes"
              rows={2}
              value={notes}
              disabled={isSubmitting}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="Optional note for compliance team..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting} disabled={!file || isSubmitting}>
              {isResubmission ? 'Upload Corrected Version' : 'Upload Document'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
