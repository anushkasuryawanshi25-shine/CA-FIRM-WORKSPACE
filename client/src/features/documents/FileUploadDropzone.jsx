import React, { useId, useRef, useState } from 'react';
import { AlertCircle, FileUp, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import {
  buildAcceptAttribute,
  formatFileSize,
  parseAllowedExtensions,
} from './documentConstants';

export function FileUploadDropzone({
  acceptedFormats = 'pdf,jpg,jpeg,png,xlsx,csv,xls,docx,doc,txt',
  maxFileSizeMb = 15,
  selectedFile = null,
  onSelectFile,
  disabled = false,
  uploading = false,
  uploadProgress = 0,
  validationError = null,
}) {
  const inputId = useId();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState(null);

  const allowedList = parseAllowedExtensions(acceptedFormats);
  const maxBytes = Number(maxFileSizeMb || 15) * 1024 * 1024;

  const validateAndEmit = (file) => {
    setLocalError(null);
    if (!file) {
      onSelectFile(null);
      return;
    }

    const parts = String(file.name || '').toLowerCase().split('.').filter(Boolean);
    const ext = parts.length > 1 ? parts[parts.length - 1] : '';

    if (!ext || !allowedList.includes(ext)) {
      setLocalError(
        `Unsupported file ".${ext || 'unknown'}". Allowed formats: ${allowedList.join(', ').toUpperCase()}.`
      );
      onSelectFile(null);
      return;
    }

    if (file.size === 0) {
      setLocalError('Selected file is empty (0 bytes). Choose a valid non-empty document.');
      onSelectFile(null);
      return;
    }

    if (file.size > maxBytes) {
      setLocalError(
        `File size (${formatFileSize(file.size)}) exceeds the ${maxFileSizeMb} MB limit.`
      );
      onSelectFile(null);
      return;
    }

    onSelectFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (disabled || uploading) return;
    const file = e.dataTransfer?.files?.[0] || null;
    if (file) validateAndEmit(file);
  };

  const activeError = localError || validationError;
  const clampedProgress = Math.max(0, Math.min(100, Math.round(uploadProgress || 0)));
  const isProcessingOnServer = uploading && clampedProgress >= 100;

  return (
    <div className="space-y-2.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragging(false);
        }}
        onDrop={handleDrop}
        className={cn(
          'rounded-lg border-2 border-dashed p-5 text-center transition-colors',
          dragging
            ? 'border-primary bg-indigo-50/70'
            : activeError
              ? 'border-danger/50 bg-red-50/40'
              : 'border-line bg-slate-50/60 hover:border-slate-400',
          (disabled || uploading) && 'opacity-70 cursor-not-allowed'
        )}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept={buildAcceptAttribute(acceptedFormats)}
          disabled={disabled || uploading}
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            validateAndEmit(file);
          }}
          className="sr-only"
          aria-label="Choose document file"
        />

        <div className="flex flex-col items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white border border-line text-primary shadow-xs">
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <FileUp className="h-5 w-5" aria-hidden="true" />
            )}
          </div>

          {!selectedFile ? (
            <>
              <p className="text-sm font-medium text-navy">
                Drag and drop your file here, or{' '}
                <label
                  htmlFor={inputId}
                  className={cn(
                    'cursor-pointer text-primary underline hover:text-primary/80',
                    (disabled || uploading) && 'pointer-events-none'
                  )}
                >
                  browse files
                </label>
              </p>
              <p className="text-[11px] text-slate-500">
                Allowed: <span className="font-mono uppercase text-navy">{allowedList.join(', ')}</span> • Max{' '}
                <strong className="text-navy">{maxFileSizeMb} MB</strong>
              </p>
            </>
          ) : (
            <div className="flex w-full items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-left text-xs">
              <div className="min-w-0">
                <p className="font-medium text-navy truncate">{selectedFile.name}</p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {formatFileSize(selectedFile.size)}
                </p>
              </div>
              {!uploading && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Clear selected file"
                  onClick={() => {
                    setLocalError(null);
                    if (inputRef.current) inputRef.current.value = '';
                    onSelectFile(null);
                  }}
                >
                  <X className="h-4 w-4 text-slate-500" />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {uploading && (
        <div className="space-y-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 p-3 text-xs">
          <div className="flex items-center justify-between font-medium text-navy tabular-nums">
            <span>
              {isProcessingOnServer
                ? 'Validating signature & securing file...'
                : 'Uploading document...'}
            </span>
            <span>{clampedProgress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-100">
            <div
              className="h-full bg-primary transition-all duration-150"
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
        </div>
      )}

      {activeError && (
        <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{activeError}</span>
        </div>
      )}
    </div>
  );
}
