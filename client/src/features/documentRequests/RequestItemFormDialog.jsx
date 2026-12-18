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
import {
  ALLOWED_DOCUMENT_FORMATS,
  DEFAULT_ACCEPTED_FORMATS,
  MAX_REQUEST_FILE_SIZE_MB,
  parseAcceptedFormatsList,
  toggleFormatInList,
  toUtcDateInputValue,
} from './documentRequestConstants';

export function RequestItemFormDialog({
  open,
  onOpenChange,
  item = null,
  requestDueDate = null,
  expectedUpdatedAt,
  onSubmit,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const isEditing = Boolean(item?.id);
  const specsLocked = Boolean(isEditing && item?.hasDocuments);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isMandatory, setIsMandatory] = useState(true);
  const [acceptedFormats, setAcceptedFormats] = useState(DEFAULT_ACCEPTED_FORMATS);
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(MAX_REQUEST_FILE_SIZE_MB);
  const [dueDate, setDueDate] = useState('');
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setTitle(item?.title || '');
    setDescription(item?.description || '');
    setIsMandatory(item ? Boolean(item.isMandatory) : true);
    setAcceptedFormats(item?.acceptedFormats || DEFAULT_ACCEPTED_FORMATS);
    setMaxFileSizeMb(item?.maxFileSizeMb || MAX_REQUEST_FILE_SIZE_MB);
    setDueDate(item?.dueDate ? toUtcDateInputValue(item.dueDate) : '');
    setLocalError(null);
  }, [open, item]);

  const isStaleConflict =
    serverError?.code === 'STALE_DOCUMENT_REQUEST_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT';

  const parentDueDateStr = requestDueDate ? toUtcDateInputValue(requestDueDate) : '';
  const initialItemDueDateStr = item?.dueDate ? toUtcDateInputValue(item.dueDate) : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);

    if (title.trim().length < 2) {
      setLocalError('Requirement title must be at least 2 characters');
      return;
    }
    const parsedSize = Number(maxFileSizeMb);
    if (!Number.isInteger(parsedSize) || parsedSize < 1 || parsedSize > MAX_REQUEST_FILE_SIZE_MB) {
      setLocalError(`Max file size must be between 1 and ${MAX_REQUEST_FILE_SIZE_MB} MB`);
      return;
    }

    const dueDateChanged = !isEditing || dueDate !== initialItemDueDateStr;
    if (dueDateChanged && parentDueDateStr && dueDate && dueDate > parentDueDateStr) {
      setLocalError(`Requirement deadline cannot exceed overall request deadline (${parentDueDateStr})`);
      return;
    }

    const payload = specsLocked
      ? {
          expectedUpdatedAt,
          ...(dueDateChanged ? { dueDate: dueDate || null } : {}),
        }
      : {
          expectedUpdatedAt,
          title: title.trim(),
          description: description.trim() ? description.trim() : null,
          isMandatory: Boolean(isMandatory),
          acceptedFormats,
          maxFileSizeMb: parsedSize,
          ...(dueDateChanged ? { dueDate: dueDate || null } : {}),
        };

    await onSubmit(payload);
  };

  const selectedFormats = parseAcceptedFormatsList(acceptedFormats);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Document Requirement' : 'Add Document Requirement'}</DialogTitle>
          <DialogDescription>
            {specsLocked
              ? 'This requirement already has uploaded evidence. Title, description, format, size, and mandatory rules are locked; only the deadline can be adjusted.'
              : isEditing
                ? 'Modify requirement title, file constraints, mandatory status, or deadline.'
                : 'Append a new document requirement to this open request.'}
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

          <FormField label="Requirement Title" htmlFor="req-item-title" required>
            <Input
              id="req-item-title"
              value={title}
              disabled={specsLocked}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
            />
          </FormField>

          <FormField label="Description / Guidance" htmlFor="req-item-desc">
            <textarea
              id="req-item-desc"
              rows={2}
              value={description}
              disabled={specsLocked}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy disabled:bg-slate-100 disabled:text-slate-500"
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Max File Size (MB)" htmlFor="req-item-size" required>
              <Input
                id="req-item-size"
                type="number"
                min={1}
                max={MAX_REQUEST_FILE_SIZE_MB}
                value={maxFileSizeMb}
                disabled={specsLocked}
                onChange={(e) => setMaxFileSizeMb(e.target.value)}
              />
            </FormField>

            <FormField
              label="Item Deadline (Optional)"
              htmlFor="req-item-due"
              hint={parentDueDateStr ? `Must be on or before ${parentDueDateStr}` : undefined}
            >
              <Input
                id="req-item-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </FormField>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-navy cursor-pointer">
            <input
              type="checkbox"
              checked={isMandatory}
              disabled={specsLocked}
              onChange={(e) => setIsMandatory(e.target.checked)}
              className="h-4 w-4 rounded border-line text-primary"
            />
            Mandatory Requirement
          </label>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Accepted File Formats
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ALLOWED_DOCUMENT_FORMATS.map((ext) => {
                const active = selectedFormats.includes(ext);
                return (
                  <button
                    key={ext}
                    type="button"
                    disabled={specsLocked}
                    onClick={() => setAcceptedFormats((prev) => toggleFormatInList(prev, ext))}
                    className={`rounded px-2 py-0.5 text-[11px] font-mono uppercase border transition disabled:opacity-60 ${
                      active
                        ? 'border-primary bg-indigo-50 text-primary font-semibold'
                        : 'border-line bg-slate-50 text-slate-500 hover:text-navy'
                    }`}
                  >
                    {ext}
                  </button>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {isEditing ? 'Save Requirement' : 'Add Requirement'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
