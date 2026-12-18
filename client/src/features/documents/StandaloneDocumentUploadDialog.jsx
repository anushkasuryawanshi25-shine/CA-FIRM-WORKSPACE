import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchClientFilingsRequest } from '@/api/filings.api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { FileUploadDropzone } from './FileUploadDropzone';
import { DOCUMENT_CATEGORY_OPTIONS } from './documentConstants';
import { STAFF_CREATABLE_FILING_STATUSES } from '../documentRequests/documentRequestConstants';

export function StandaloneDocumentUploadDialog({
  open,
  onOpenChange,
  fixedClient = null,
  fixedFiling = null,
  actorStaffProfileId = null,
  onUpload,
  isSubmitting = false,
  uploadProgress = 0,
  serverError = null,
}) {
  const [clientId, setClientId] = useState(fixedClient?.id || fixedFiling?.clientId || '');
  const [filingId, setFilingId] = useState(fixedFiling?.id || '');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState(null);
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setClientId(fixedClient?.id || fixedFiling?.clientId || '');
    setFilingId(fixedFiling?.id || '');
    setTitle('');
    setCategory(fixedFiling ? 'FILING_WORKING' : 'GENERAL');
    setNotes('');
    setFile(null);
    setLocalError(null);
  }, [open, fixedClient?.id, fixedFiling?.id]);

  const clientsQuery = useQuery({
    queryKey: ['standalone-doc-upload-clients'],
    queryFn: () => fetchClientsRequest({ limit: 100 }),
    enabled: open && !fixedClient && !fixedFiling,
  });

  const filingsQuery = useQuery({
    queryKey: ['standalone-doc-upload-filings', clientId],
    queryFn: () => fetchClientFilingsRequest(clientId, { limit: 100 }),
    enabled: open && Boolean(clientId) && !fixedFiling,
  });

  const clients = (clientsQuery.data?.clients || []).filter((c) => c.status !== 'INACTIVE');
  const eligibleFilings = (filingsQuery.data?.filings || []).filter(
    (f) =>
      STAFF_CREATABLE_FILING_STATUSES.has(f.status) &&
      (!actorStaffProfileId || f.assignedStaffId === actorStaffProfileId)
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    if (!clientId) {
      setLocalError('Select an active client.');
      return;
    }
    if (title.trim().length < 2) {
      setLocalError('Document title must be at least 2 characters.');
      return;
    }
    if (!file) {
      setLocalError('Select a valid file to upload.');
      return;
    }

    const formData = new FormData();
    formData.append('clientId', clientId);
    if (filingId) formData.append('filingId', filingId);
    formData.append('title', title.trim());
    formData.append('category', category || 'GENERAL');
    if (notes.trim()) formData.append('notes', notes.trim());
    formData.append('file', file);

    await onUpload(formData);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload Standalone Document</DialogTitle>
          <DialogDescription>
            Store a standalone client record in the Document Vault. Standalone uploads are stored securely and are not part of request verification.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!fixedClient && !fixedFiling && (
            <FormField label="Client Organization" htmlFor="standalone-client" required>
              <select
                id="standalone-client"
                value={clientId}
                disabled={isSubmitting}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setFilingId('');
                }}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
              >
                <option value="">Select active client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName} ({c.clientCode})
                  </option>
                ))}
              </select>
            </FormField>
          )}

          {!fixedFiling && clientId && (
            <FormField
              label="Link to Eligible Filing (Optional)"
              htmlFor="standalone-filing"
              hint="Only non-locked filings assigned to you are eligible."
            >
              <select
                id="standalone-filing"
                value={filingId}
                disabled={isSubmitting}
                onChange={(e) => setFilingId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
              >
                <option value="">Client-Level General Document (No Filing)</option>
                {eligibleFilings.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.service?.code} — {f.periodLabel} ({f.status})
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Document Title" htmlFor="standalone-title" required>
              <Input
                id="standalone-title"
                value={title}
                disabled={isSubmitting}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Board Resolution FY26-27"
                maxLength={255}
              />
            </FormField>

            <FormField label="Category" htmlFor="standalone-category">
              <select
                id="standalone-category"
                value={category}
                disabled={isSubmitting}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
              >
                {DOCUMENT_CATEGORY_OPTIONS.filter(
                  (c) => c.value !== 'ALL' && c.value !== 'CLIENT_REQUEST_DOCUMENT' && c.value !== 'FILING_DOCUMENT'
                ).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <FileUploadDropzone
            selectedFile={file}
            onSelectFile={setFile}
            uploading={isSubmitting}
            uploadProgress={uploadProgress}
            validationError={localError || serverError?.message || null}
          />

          <FormField label="Notes (Optional)" htmlFor="standalone-notes">
            <textarea
              id="standalone-notes"
              rows={2}
              value={notes}
              disabled={isSubmitting}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting} disabled={!file || isSubmitting}>
              Upload to Vault
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
