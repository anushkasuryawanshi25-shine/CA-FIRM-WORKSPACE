import React, { useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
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
import { StatusBadge } from '@/components/ui/Badge';
import { formatTaskStatusLabel, getTaskStatusVariant } from './taskConstants';

export function TaskTransitionDialog({
  open,
  onOpenChange,
  task,
  action,
  onSubmitTransition,
  onRefreshTask,
  submitting = false,
  serverError = null,
}) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setLocalError(null);
  }, [open, action?.toStatus, action?.actionType]);

  if (!task || !action) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (action.reasonRequired && !reason.trim()) {
      setLocalError('Please provide a meaningful reason for this task status change.');
      return;
    }
    setLocalError(null);

    await onSubmitTransition({
      expectedCurrentStatus: task.status,
      expectedUpdatedAt: task.updatedAt,
      toStatus: action.toStatus,
      reason: reason.trim() ? reason.trim() : null,
    });
  };

  const errCode = serverError?.response?.data?.error?.code;
  const errMessage = serverError?.response?.data?.error?.message || serverError?.message;
  const isStaleConflict =
    errCode === 'STALE_TASK_CONFLICT' ||
    errCode === 'STALE_STATUS_CONFLICT' ||
    errCode === 'CONCURRENT_TASK_CONFLICT';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{action.label}</DialogTitle>
          <DialogDescription>
            Transition task &ldquo;{task.title}&rdquo; to the next lifecycle stage.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-slate-50/70 p-3 text-xs">
            <StatusBadge variant={getTaskStatusVariant(task.status)}>
              {formatTaskStatusLabel(task.status)}
            </StatusBadge>
            <span className="text-slate-400">→</span>
            <StatusBadge variant={getTaskStatusVariant(action.toStatus)}>
              {formatTaskStatusLabel(action.toStatus)}
            </StatusBadge>
            {action.isCleanup && (
              <StatusBadge variant="warning">Closed Filing Cleanup</StatusBadge>
            )}
          </div>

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

          <FormField
            label={action.reasonRequired ? 'Reason / Note' : 'Optional Note'}
            htmlFor="task-transition-reason"
            required={action.reasonRequired}
            error={localError}
          >
            <textarea
              id="task-transition-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              placeholder={
                action.toStatus === 'BLOCKED'
                  ? 'Describe the blocker clearly (e.g., waiting for bank statement clarification)...'
                  : action.reasonRequired
                    ? 'Enter reason for this status change...'
                    : 'Optional note for audit timeline...'
              }
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={action.toStatus === 'CANCELLED' ? 'danger' : 'primary'}
              loading={submitting}
            >
              {action.label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
