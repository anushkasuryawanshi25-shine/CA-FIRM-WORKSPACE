import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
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

export function StandaloneVersionUploadDialog({
  open,
  onOpenChange,
  document,
  onUploadVersion,
  onRefreshLatest,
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
  }, [open, document?.id, document?.currentVersionNumber]);

  if (!document) return null;

  const isStaleVersion =
    serverError?.code === 'STALE_DOCUMENT_VERSION' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_CONFLICT';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file || isSubmitting) return;
    const formData = new FormData();
    formData.append('expectedCurrentVersionNumber', String(document.currentVersionNumber));
    if (notes.trim()) formData.append('notes', notes.trim());
    formData.append('file', file);
    await onUploadVersion(document.id, formData);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload New Version — {document.title}</DialogTitle>
          <DialogDescription>
            Creates v{Number(document.currentVersionNumber || 1) + 1} while preserving v1–v{document.currentVersionNumber} immutably.
          </DialogDescription>
        </DialogHeader>

        {isStaleVersion && onRefreshLatest && (
          <div className="rounded-md border border-warning/40 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-2">
            <p>{serverError?.message}</p>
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
              Refresh Latest Document
            </Button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FileUploadDropzone
            selectedFile={file}
            onSelectFile={setFile}
            uploading={isSubmitting}
            uploadProgress={uploadProgress}
            validationError={!isStaleVersion ? serverError?.message || null : null}
          />

          <FormField label="Version Note (Optional)" htmlFor="standalone-version-notes">
            <textarea
              id="standalone-version-notes"
              rows={2}
              value={notes}
              disabled={isSubmitting}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="Summary of changes in this version..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting} disabled={!file || isSubmitting}>
              Upload v{Number(document.currentVersionNumber || 1) + 1}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
