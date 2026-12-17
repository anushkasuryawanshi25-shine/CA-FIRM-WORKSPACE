import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { fetchClientAssignmentsRequest } from '@/api/clients.api';
import { fetchUsersRequest } from '@/api/users.api';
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
import {
  FILING_PRIORITY_OPTIONS,
  filterEligibleAssignedStaff,
  formatUtcDateTime,
  getMetadataEditCapabilities,
  isValidIsoCalendarDate,
  toUtcDateInputValue,
} from './filingConstants';

export function EditFilingMetadataDialog({
  open,
  onOpenChange,
  filing,
  role = 'ADMIN',
  actorUserId = null,
  actorStaffProfileId = null,
  onSubmitMetadata,
  onRefreshFiling,
  submitting = false,
  serverError = null,
}) {
  const isAdmin = role === 'ADMIN';
  const capabilities = useMemo(
    () => getMetadataEditCapabilities(filing, role, actorUserId, actorStaffProfileId),
    [filing, role, actorUserId, actorStaffProfileId]
  );

  const [priority, setPriority] = useState('MEDIUM');
  const [internalDueDate, setInternalDueDate] = useState('');
  const [statutoryDueDate, setStatutoryDueDate] = useState('');
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [reviewerAdminId, setReviewerAdminId] = useState('');
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState(null);
  const [refreshedNotice, setRefreshedNotice] = useState(null);

  useEffect(() => {
    if (!open || !filing) return;
    setPriority(filing.priority || 'MEDIUM');
    setInternalDueDate(toUtcDateInputValue(filing.internalDueDate));
    setStatutoryDueDate(toUtcDateInputValue(filing.statutoryDueDate));
    setAssignedStaffId(filing.assignedStaffId || '');
    setReviewerAdminId(filing.reviewerAdminId || '');
    setNotes(filing.notes || '');
    setValidationError(null);
    setRefreshedNotice(null);
  }, [open, filing?.id]);

  const clientAssignmentsQuery = useQuery({
    queryKey: ['filing-edit-client-staff', filing?.clientId],
    queryFn: ({ signal }) => fetchClientAssignmentsRequest(filing.clientId, {}, { signal }),
    enabled: open && isAdmin && Boolean(capabilities.fields.assignedStaffId) && Boolean(filing?.clientId),
    staleTime: 0,
  });

  const reviewerAdminsQuery = useQuery({
    queryKey: ['filing-edit-reviewer-admins'],
    queryFn: ({ signal }) => fetchUsersRequest({ role: 'ADMIN', status: 'ACTIVE', limit: 100 }, { signal }),
    enabled: open && isAdmin && Boolean(capabilities.fields.reviewerAdminId),
  });

  const eligibleClientStaff = useMemo(
    () => filterEligibleAssignedStaff(clientAssignmentsQuery.data),
    [clientAssignmentsQuery.data]
  );

  const activeAdmins = reviewerAdminsQuery.data?.users || [];

  const isStaleConflict =
    serverError?.code === 'STALE_FILING_CONFLICT' ||
    serverError?.code === 'CONCURRENT_FILING_CONFLICT';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!filing || !capabilities.canEdit) return;

    if (capabilities.fields.internalDueDate && !isValidIsoCalendarDate(internalDueDate)) {
      setValidationError('Enter a valid internal due date (YYYY-MM-DD)');
      return;
    }
    if (capabilities.fields.statutoryDueDate && !isValidIsoCalendarDate(statutoryDueDate)) {
      setValidationError('Enter a valid statutory due date (YYYY-MM-DD)');
      return;
    }

    const effectiveInternal = capabilities.fields.internalDueDate
      ? internalDueDate.trim()
      : toUtcDateInputValue(filing.internalDueDate);
    const effectiveStatutory = capabilities.fields.statutoryDueDate
      ? statutoryDueDate.trim()
      : toUtcDateInputValue(filing.statutoryDueDate);

    if (effectiveInternal && effectiveStatutory && effectiveInternal > effectiveStatutory) {
      setValidationError('Internal due date cannot be later than statutory due date');
      return;
    }

    if (capabilities.fields.assignedStaffId && !capabilities.canClearAssignedStaff && !assignedStaffId) {
      setValidationError('An active assigned staff member is required in this filing stage');
      return;
    }

    const payload = {
      expectedUpdatedAt: filing.updatedAt,
    };

    if (capabilities.fields.priority && priority !== filing.priority) {
      payload.priority = priority;
    }
    if (capabilities.fields.internalDueDate && internalDueDate !== toUtcDateInputValue(filing.internalDueDate)) {
      payload.internalDueDate = internalDueDate;
    }
    if (capabilities.fields.statutoryDueDate && statutoryDueDate !== toUtcDateInputValue(filing.statutoryDueDate)) {
      payload.statutoryDueDate = statutoryDueDate;
    }
    if (capabilities.fields.assignedStaffId && (assignedStaffId || null) !== (filing.assignedStaffId || null)) {
      payload.assignedStaffId = assignedStaffId || null;
    }
    if (capabilities.fields.reviewerAdminId && (reviewerAdminId || null) !== (filing.reviewerAdminId || null)) {
      payload.reviewerAdminId = reviewerAdminId || null;
    }
    const normalizedNotes = notes.trim() ? notes.trim() : null;
    if (capabilities.fields.notes && normalizedNotes !== (filing.notes || null)) {
      payload.notes = normalizedNotes;
    }

    if (Object.keys(payload).length === 1) {
      setValidationError('Modify at least one permitted field before saving');
      return;
    }

    setValidationError(null);
    onSubmitMetadata(payload);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Filing Metadata</DialogTitle>
          <DialogDescription>
            {filing?.service?.name} • {filing?.periodLabel}
          </DialogDescription>
        </DialogHeader>

        {capabilities.reason && (
          <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-slate-700">
            {capabilities.reason}
          </div>
        )}

        {refreshedNotice && !serverError && (
          <div className="rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700">
            {refreshedNotice}
          </div>
        )}

        {(validationError || serverError) && (
          <div className="space-y-2 rounded-md border border-red-200 bg-danger-soft/60 p-3 text-xs text-danger" role="alert">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">{validationError || serverError?.message}</p>
                {isStaleConflict && (
                  <p className="text-slate-700">
                    The filing changed on the server after this dialog loaded. Refresh the latest filing state, review values, and explicitly submit again.
                  </p>
                )}
              </div>
            </div>
            {isStaleConflict && onRefreshFiling && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  const latest = await onRefreshFiling();
                  if (latest) {
                    setRefreshedNotice(
                      `Refreshed latest server token (status: ${latest.status}, updated: ${formatUtcDateTime(latest.updatedAt)}). Review your inputs and click Save Metadata to submit again.`
                    );
                  }
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Latest Filing State
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!capabilities.notesOnly && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {capabilities.fields.internalDueDate && (
                <FormField label="Internal Due Date" htmlFor="edit-filing-internal-due" required>
                  <Input
                    id="edit-filing-internal-due"
                    type="date"
                    value={internalDueDate}
                    disabled={submitting}
                    onChange={(e) => setInternalDueDate(e.target.value)}
                  />
                </FormField>
              )}

              {capabilities.fields.statutoryDueDate && (
                <FormField label="Statutory Due Date" htmlFor="edit-filing-statutory-due" required>
                  <Input
                    id="edit-filing-statutory-due"
                    type="date"
                    value={statutoryDueDate}
                    disabled={submitting}
                    onChange={(e) => setStatutoryDueDate(e.target.value)}
                  />
                </FormField>
              )}

              {capabilities.fields.priority && (
                <FormField label="Priority" htmlFor="edit-filing-priority">
                  <select
                    id="edit-filing-priority"
                    value={priority}
                    disabled={submitting}
                    onChange={(e) => setPriority(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                  >
                    {FILING_PRIORITY_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
          )}

          {isAdmin && (capabilities.fields.assignedStaffId || capabilities.fields.reviewerAdminId) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {capabilities.fields.assignedStaffId && (
                <FormField
                  label="Assigned Staff"
                  htmlFor="edit-filing-staff"
                  error={
                    clientAssignmentsQuery.isError
                      ? clientAssignmentsQuery.error?.message || 'Unable to load assigned staff for this client'
                      : undefined
                  }
                  hint={
                    clientAssignmentsQuery.isLoading
                      ? 'Loading assigned staff...'
                      : clientAssignmentsQuery.isError
                        ? undefined
                        : eligibleClientStaff.length === 0
                          ? 'No active assigned staff found for this client.'
                          : !capabilities.canClearAssignedStaff
                            ? 'Staff assignment cannot be cleared in this stage.'
                            : undefined
                  }
                >
                  <select
                    id="edit-filing-staff"
                    value={assignedStaffId}
                    disabled={clientAssignmentsQuery.isLoading || submitting}
                    onChange={(e) => setAssignedStaffId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy disabled:bg-slate-50"
                  >
                    {capabilities.canClearAssignedStaff && <option value="">Unassigned</option>}
                    {!capabilities.canClearAssignedStaff && !assignedStaffId && (
                      <option value="">Select active assigned staff...</option>
                    )}
                    {filing?.assignedStaffId &&
                      !eligibleClientStaff.some((a) => a.staffProfileId === filing.assignedStaffId) && (
                        <option value={filing.assignedStaffId}>
                          {filing.assignedStaff?.fullName || filing.assignedStaffId} (Current — Ineligible/Inactive)
                        </option>
                      )}
                    {eligibleClientStaff.map((a) => (
                      <option key={a.staffProfileId} value={a.staffProfileId}>
                        {a.staff?.fullName} ({a.assignmentRole})
                      </option>
                    ))}
                  </select>
                </FormField>
              )}

              {capabilities.fields.reviewerAdminId && (
                <FormField label="Designated Reviewer (ADMIN)" htmlFor="edit-filing-reviewer">
                  <select
                    id="edit-filing-reviewer"
                    value={reviewerAdminId}
                    disabled={submitting}
                    onChange={(e) => setReviewerAdminId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                  >
                    <option value="">Auto-assign upon review</option>
                    {activeAdmins.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.email})
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
          )}

          {capabilities.fields.notes && (
            <FormField label="Internal Notes" htmlFor="edit-filing-notes">
              <textarea
                id="edit-filing-notes"
                rows={4}
                maxLength={4000}
                value={notes}
                disabled={submitting}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Internal preparation or review notes..."
                className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </FormField>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={!capabilities.canEdit}>
              Save Metadata
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
