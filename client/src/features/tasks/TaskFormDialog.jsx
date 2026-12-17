import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Info } from 'lucide-react';
import { fetchClientsRequest, fetchClientAssignmentsRequest } from '@/api/clients.api';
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
import {
  filterEligibleAssignedStaff,
  formatFilingStatusLabel,
  TASK_PRIORITY_OPTIONS,
} from './taskConstants';

const NON_CREATABLE_FILING_STATUSES = new Set(['COMPLETED', 'CANCELLED']);
const STAFF_CREATABLE_FILING_STATUSES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

export function TaskFormDialog({
  open,
  onOpenChange,
  role = 'ADMIN',
  fixedClient = null,
  fixedFiling = null,
  onSubmitTask,
  submitting = false,
  serverError = null,
}) {
  const isAdmin = role === 'ADMIN';
  const [taskMode, setTaskMode] = useState(fixedFiling ? 'FILING_LINKED' : 'FILING_LINKED');
  const [clientId, setClientId] = useState(fixedFiling?.clientId || fixedClient?.id || '');
  const [filingId, setFilingId] = useState(fixedFiling?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [assignedToId, setAssignedToId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setTaskMode(fixedFiling ? 'FILING_LINKED' : 'FILING_LINKED');
    setClientId(fixedFiling?.clientId || fixedClient?.id || '');
    setFilingId(fixedFiling?.id || '');
    setTitle('');
    setDescription('');
    setPriority('MEDIUM');
    setAssignedToId('');
    setDueDate('');
    setFieldErrors({});
  }, [open, fixedClient?.id, fixedFiling?.id, fixedFiling?.clientId]);

  const clientsQuery = useQuery({
    queryKey: ['task-create-clients', role],
    queryFn: ({ signal }) =>
      fetchClientsRequest({ limit: 100, sortBy: 'legalName', sortOrder: 'asc' }, { signal }),
    enabled: open && !fixedClient && !fixedFiling,
  });

  const clientFilingsQuery = useQuery({
    queryKey: ['task-create-client-filings', clientId, role],
    queryFn: ({ signal }) =>
      fetchClientFilingsRequest(clientId, { limit: 100, sortBy: 'statutoryDueDate', sortOrder: 'asc' }, { signal }),
    enabled: open && !fixedFiling && Boolean(clientId) && taskMode === 'FILING_LINKED',
  });

  const clientAssignmentsQuery = useQuery({
    queryKey: ['task-create-client-staff', clientId],
    queryFn: ({ signal }) => fetchClientAssignmentsRequest(clientId, {}, { signal }),
    enabled: open && isAdmin && Boolean(clientId),
    staleTime: 0,
  });

  const clientOptions = useMemo(() => {
    if (fixedClient) return [fixedClient];
    const all = clientsQuery.data?.clients || [];
    return all.filter((c) => c.status !== 'INACTIVE');
  }, [fixedClient, clientsQuery.data]);

  const eligibleFilings = useMemo(() => {
    const rows = clientFilingsQuery.data?.filings || [];
    return rows.filter((f) => {
      if (NON_CREATABLE_FILING_STATUSES.has(f.status)) return false;
      if (!isAdmin && !STAFF_CREATABLE_FILING_STATUSES.has(f.status)) return false;
      return true;
    });
  }, [clientFilingsQuery.data, isAdmin]);

  const eligibleStaff = useMemo(
    () => filterEligibleAssignedStaff(clientAssignmentsQuery.data),
    [clientAssignmentsQuery.data]
  );

  const handleClientChange = (nextClientId) => {
    setClientId(nextClientId);
    setFilingId('');
    setAssignedToId('');
    setFieldErrors((prev) => ({ ...prev, clientId: undefined, filingId: undefined }));
  };

  const handleModeChange = (nextMode) => {
    setTaskMode(nextMode);
    if (nextMode === 'STANDALONE') {
      setFilingId('');
    }
    setFieldErrors((prev) => ({ ...prev, filingId: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!fixedFiling && !clientId) {
      errs.clientId = 'Select an active or onboarding client';
    }
    if (!fixedFiling && taskMode === 'FILING_LINKED' && !filingId) {
      errs.filingId = 'Select a parent compliance filing or switch to Standalone Client Task';
    }
    if (!title.trim() || title.trim().length < 2) {
      errs.title = 'Enter a task title (at least 2 characters)';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});

    await onSubmitTask({
      ...(fixedFiling
        ? { filingId: fixedFiling.id }
        : taskMode === 'FILING_LINKED'
          ? { filingId, clientId }
          : { clientId, filingId: null }),
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priority,
      ...(isAdmin ? { assignedToId: assignedToId || null } : {}),
      dueDate: dueDate ? dueDate : null,
    });
  };

  const apiErrorMsg =
    serverError?.response?.data?.error?.message || serverError?.message || null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Create Internal Task</DialogTitle>
          <DialogDescription>
            Create a filing-linked or client-level operational task. Internal tasks are never exposed to Client Portal accounts.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {apiErrorMsg && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-danger-soft p-3 text-xs text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{apiErrorMsg}</span>
            </div>
          )}

          {fixedFiling ? (
            <div className="rounded-md border border-line bg-slate-50/70 p-3 text-xs space-y-1">
              <p className="font-semibold text-navy">
                Parent Filing: {fixedFiling.service?.name} — {fixedFiling.periodLabel}
              </p>
              <p className="text-slate-600">
                Client: <strong className="text-navy">{fixedFiling.client?.legalName}</strong> ({fixedFiling.client?.clientCode}) • Status:{' '}
                <strong className="text-navy">{formatFilingStatusLabel(fixedFiling.status)}</strong>
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-md border border-line bg-slate-50/70 p-1">
                <button
                  type="button"
                  onClick={() => handleModeChange('FILING_LINKED')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    taskMode === 'FILING_LINKED'
                      ? 'bg-surface text-navy shadow-sm'
                      : 'text-slate-600 hover:text-navy'
                  }`}
                >
                  Filing-Linked Task
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('STANDALONE')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    taskMode === 'STANDALONE'
                      ? 'bg-surface text-navy shadow-sm'
                      : 'text-slate-600 hover:text-navy'
                  }`}
                >
                  Standalone Client Task
                </button>
              </div>

              <FormField label="Client" htmlFor="task-client" required error={fieldErrors.clientId}>
                <select
                  id="task-client"
                  value={clientId}
                  onChange={(e) => handleClientChange(e.target.value)}
                  disabled={Boolean(fixedClient)}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                >
                  <option value="">
                    {clientsQuery.isLoading ? 'Loading clients...' : 'Select client...'}
                  </option>
                  {clientOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legalName} ({c.clientCode})
                    </option>
                  ))}
                </select>
              </FormField>

              {taskMode === 'FILING_LINKED' && (
                <FormField label="Parent Compliance Filing" htmlFor="task-filing" required error={fieldErrors.filingId}>
                  <select
                    id="task-filing"
                    value={filingId}
                    onChange={(e) => {
                      setFilingId(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, filingId: undefined }));
                    }}
                    disabled={!clientId}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                  >
                    <option value="">
                      {!clientId
                        ? 'Select a client first...'
                        : clientFilingsQuery.isLoading
                          ? 'Loading eligible filings...'
                          : eligibleFilings.length === 0
                            ? 'No eligible open filings found'
                            : 'Select filing...'}
                    </option>
                    {eligibleFilings.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.service?.name || 'Filing'} — {f.periodLabel} ({formatFilingStatusLabel(f.status)})
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </>
          )}

          <FormField label="Task Title" htmlFor="task-title" required error={fieldErrors.title}>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Reconcile GSTR-2B input credit mismatches"
              maxLength={200}
            />
          </FormField>

          <FormField label="Description" htmlFor="task-description">
            <textarea
              id="task-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={4000}
              placeholder="Internal instructions or working reference..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Priority" htmlFor="task-priority">
              <select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {TASK_PRIORITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Due Date (Optional)" htmlFor="task-due-date">
              <Input
                id="task-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </FormField>
          </div>

          {isAdmin ? (
            <FormField label="Assign Staff (Optional)" htmlFor="task-assignee">
              <select
                id="task-assignee"
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                disabled={!clientId}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                <option value="">
                  {!clientId
                    ? 'Select a client first...'
                    : clientAssignmentsQuery.isLoading
                      ? 'Loading assigned client team...'
                      : 'Unassigned (assign later)'}
                </option>
                {eligibleStaff.map((a) => (
                  <option key={a.staffProfileId} value={a.staffProfileId}>
                    {a.staff?.fullName} — {a.staff?.designation} ({a.assignmentRole})
                  </option>
                ))}
              </select>
              {clientId && !clientAssignmentsQuery.isLoading && clientAssignmentsQuery.isError && (
                <p className="text-[11px] text-danger">
                  Unable to load client staff assignments right now.
                </p>
              )}
              {clientId && !clientAssignmentsQuery.isLoading && !clientAssignmentsQuery.isError && eligibleStaff.length === 0 && (
                <p className="text-[11px] text-slate-500">
                  No active assigned staff currently available on this client. You may still create an unassigned task.
                </p>
              )}
            </FormField>
          ) : (
            <div className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 p-2.5 text-xs text-slate-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Staff-created tasks are automatically assigned to your account. Only Admin users can assign tasks to other staff members.
              </span>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create Task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
