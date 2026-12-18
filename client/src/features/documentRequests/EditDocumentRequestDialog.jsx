import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { FormField, Input } from '@/components/ui/Input';
import { toUtcDateInputValue } from './documentRequestConstants';

export function EditDocumentRequestDialog({
  open,
  onOpenChange,
  documentRequest,
  onSubmit,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open || !documentRequest) return;
    setTitle(documentRequest.title || '');
    setInstructions(documentRequest.instructions || '');
    setDueDate(toUtcDateInputValue(documentRequest.dueDate));
    setLocalError(null);
  }, [open, documentRequest]);

  const isStaleConflict =
    serverError?.code === 'STALE_DOCUMENT_REQUEST_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    if (title.trim().length < 3) {
      setLocalError('Request title must be at least 3 characters');
      return;
    }

    await onSubmit({
      expectedUpdatedAt: documentRequest.updatedAt,
      title: title.trim(),
      instructions: instructions.trim() ? instructions.trim() : null,
      dueDate: dueDate || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Document Request</DialogTitle>
          <DialogDescription>
            Update the request title, client-facing instructions, or overall deadline.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {(localError || serverError) && (
            <div className="rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger space-y-2">
              <p>{localError || serverError?.message}</p>
              {isStaleConflict && onRefreshLatest && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    await onRefreshLatest();
                    onOpenChange(false);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh Latest Details
                </Button>
              )}
            </div>
          )}

          <FormField label="Request Title" htmlFor="edit-dr-title" required>
            <Input
              id="edit-dr-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
            />
          </FormField>

          <FormField label="Overall Request Due Date" htmlFor="edit-dr-due-date">
            <Input
              id="edit-dr-due-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </FormField>

          <FormField label="Client Instructions" htmlFor="edit-dr-instructions">
            <textarea
              id="edit-dr-instructions"
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              maxLength={4000}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
