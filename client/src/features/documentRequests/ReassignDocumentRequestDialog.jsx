import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { fetchClientAssignmentsRequest } from '@/api/clients.api';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/Input';

export function ReassignDocumentRequestDialog({
  open,
  onOpenChange,
  documentRequest,
  onSubmit,
  onRefreshLatest,
  isSubmitting = false,
  serverError = null,
}) {
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState(null);

  const assignmentsQuery = useQuery({
    queryKey: ['doc-request-reassign-staff', documentRequest?.clientId],
    queryFn: ({ signal }) => fetchClientAssignmentsRequest(documentRequest.clientId, {}, { signal }),
    enabled: open && Boolean(documentRequest?.clientId),
  });

  const eligibleStaff = (assignmentsQuery.data?.assignments || []).filter(
    (a) =>
      a.isActive &&
      a.staffProfile?.user?.status === 'ACTIVE' &&
      a.staffProfileId !== documentRequest?.assignedStaffId
  );

  useEffect(() => {
    if (!open) return;
    setAssignedStaffId('');
    setReason('');
    setLocalError(null);
  }, [open, documentRequest?.id]);

  const isStaleConflict =
    serverError?.code === 'STALE_DOCUMENT_REQUEST_CONFLICT' ||
    serverError?.code === 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);

    if (!assignedStaffId) {
      setLocalError('Select an active assigned staff member');
      return;
    }
    if (reason.trim().length < 5) {
      setLocalError('Reassignment reason must be at least 5 characters');
      return;
    }

    await onSubmit({
      expectedUpdatedAt: documentRequest.updatedAt,
      assignedStaffId,
      reason: reason.trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reassign Request Responsibility</DialogTitle>
          <DialogDescription>
            Transfer responsibility for this general client request to another active staff member assigned to this client.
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

          <FormField label="New Responsible Staff" htmlFor="reassign-dr-staff" required>
            <select
              id="reassign-dr-staff"
              value={assignedStaffId}
              onChange={(e) => setAssignedStaffId(e.target.value)}
              className="h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
            >
              <option value="">
                {eligibleStaff.length === 0
                  ? 'No other eligible active staff assigned to this client'
                  : 'Select active client-assigned staff...'}
              </option>
              {eligibleStaff.map((a) => (
                <option key={a.staffProfileId} value={a.staffProfileId}>
                  {a.staffProfile?.user?.fullName} ({a.assignmentRole})
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Reassignment Reason" htmlFor="reassign-dr-reason" required>
            <textarea
              id="reassign-dr-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              placeholder="Explain why responsibility is being transferred..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting} disabled={eligibleStaff.length === 0}>
              Reassign Responsibility
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
