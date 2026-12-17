import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { fetchClientAssignmentsRequest } from '@/api/clients.api';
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
  TASK_PRIORITY_OPTIONS,
  toUtcDateInputValue,
} from './taskConstants';

export function EditTaskDialog({
  open,
  onOpenChange,
  task,
  role = 'ADMIN',
  onSubmitMetadata,
  onRefreshTask,
  submitting = false,
  serverError = null,
}) {
  const isAdmin = role === 'ADMIN';
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [fieldError, setFieldError] = useState(null);

  useEffect(() => {
    if (!open || !task) return;
    setTitle(task.title || '');
    setDescription(task.description || '');
    setPriority(task.priority || 'MEDIUM');
    setDueDate(toUtcDateInputValue(task.dueDate));
    setAssignedToId(task.assignedToId || '');
    setFieldError(null);
  }, [open, task]);

  const clientAssignmentsQuery = useQuery({
    queryKey: ['task-edit-client-staff', task?.clientId],
    queryFn: ({ signal }) => fetchClientAssignmentsRequest(task.clientId, {}, { signal }),
    enabled: open && isAdmin && Boolean(task?.clientId),
    staleTime: 0,
  });

  const eligibleStaff = useMemo(
    () => filterEligibleAssignedStaff(clientAssignmentsQuery.data),
    [clientAssignmentsQuery.data]
  );

  if (!task) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || title.trim().length < 2) {
      setFieldError('Task title must be at least 2 characters');
      return;
    }
    setFieldError(null);

    await onSubmitMetadata({
      expectedUpdatedAt: task.updatedAt,
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priority,
      dueDate: dueDate ? dueDate : null,
      ...(isAdmin ? { assignedToId: assignedToId || null } : {}),
    });
  };

  const errCode = serverError?.response?.data?.error?.code;
  const errMessage = serverError?.response?.data?.error?.message || serverError?.message;
  const isStaleConflict = errCode === 'STALE_TASK_CONFLICT' || errCode === 'CONCURRENT_TASK_CONFLICT';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Task Details</DialogTitle>
          <DialogDescription>
            Updates task metadata safely using optimistic concurrency checks.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errMessage && (
            <div className="space-y-2 rounded-md border border-red-200 bg-danger-soft p-3 text-xs text-danger">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errMessage}</span>
              </div>
              {isStaleConflict && onRefreshTask && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onRefreshTask()}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh Latest Task
                </Button>
              )}
            </div>
          )}

          <FormField label="Task Title" htmlFor="edit-task-title" required error={fieldError}>
            <Input
              id="edit-task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
            />
          </FormField>

          <FormField label="Description" htmlFor="edit-task-desc">
            <textarea
              id="edit-task-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={4000}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Priority" htmlFor="edit-task-priority">
              <select
                id="edit-task-priority"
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

            <FormField label="Due Date" htmlFor="edit-task-due">
              <Input
                id="edit-task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </FormField>
          </div>

          {isAdmin && (
            <FormField label="Assigned Staff" htmlFor="edit-task-assignee">
              <select
                id="edit-task-assignee"
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="">Unassigned</option>
                {task.assignedTo &&
                  !eligibleStaff.some((a) => a.staffProfileId === task.assignedTo.id) && (
                    <option value={task.assignedTo.id} disabled>
                      {task.assignedTo.fullName} (Currently assigned — inactive or unassigned from client)
                    </option>
                  )}
                {eligibleStaff.map((a) => (
                  <option key={a.staffProfileId} value={a.staffProfileId}>
                    {a.staff?.fullName} — {a.staff?.designation} ({a.assignmentRole})
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Save Task Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
