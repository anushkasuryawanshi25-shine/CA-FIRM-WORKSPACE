import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ListTodo, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createTaskRequest,
  fetchFilingTasksRequest,
  invalidateTaskQueries,
  taskKeys,
} from '@/api/tasks.api';
import { invalidateFilingQueries } from '@/api/filings.api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { TasksTableSection } from '../tasks/TasksTableSection';
import { TaskFormDialog } from '../tasks/TaskFormDialog';
import { formatFilingStatusLabel } from '../tasks/taskConstants';

const CLOSED_FILING_STATUSES = new Set(['COMPLETED', 'CANCELLED']);
const STAFF_CREATABLE_FILING_STATUSES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

export function FilingTasksSection({ filing, role = 'ADMIN', actorScope }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const isAdmin = role === 'ADMIN';
  const tasksBasePath = isAdmin ? '/admin/tasks' : '/staff/tasks';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';

  const listParams = { page, limit: 10, sortBy: 'dueDate', sortOrder: 'asc' };

  const filingTasksQuery = useQuery({
    queryKey: taskKeys.filingList(filing.id, actorScope, listParams),
    queryFn: ({ signal }) => fetchFilingTasksRequest(filing.id, listParams, { signal }),
    enabled: Boolean(filing?.id),
    placeholderData: (prev) => prev,
  });

  const createMutation = useMutation({
    mutationFn: (payload) => createTaskRequest(payload),
    onSuccess: async (createdTask) => {
      toast.success('Task linked to filing');
      setCreateOpen(false);
      await Promise.all([
        invalidateTaskQueries(queryClient, {
          taskId: createdTask?.id,
          filingId: filing.id,
          clientId: filing.clientId,
        }),
        invalidateFilingQueries(queryClient, {
          filingId: filing.id,
          clientId: filing.clientId,
        }),
      ]);
    },
  });

  const tasks = filingTasksQuery.data?.tasks || [];
  const counts = filingTasksQuery.data?.counts || {
    total: 0,
    open: 0,
    todo: 0,
    inProgress: 0,
    blocked: 0,
    done: 0,
    cancelled: 0,
    overdue: 0,
    completionPercentage: 0,
  };
  const pagination = filingTasksQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const nonCancelled = Math.max(0, (counts.total ?? 0) - (counts.cancelled ?? 0));
  const clientInactive = filing.client?.status === 'INACTIVE';
  const filingClosed = CLOSED_FILING_STATUSES.has(filing.status);
  const staffStageLocked = !isAdmin && !STAFF_CREATABLE_FILING_STATUSES.has(filing.status);
  const canCreateTask = !clientInactive && !filingClosed && !staffStageLocked;

  let createBlockedReason = null;
  if (clientInactive) {
    createBlockedReason = 'Client is INACTIVE — task creation disabled.';
  } else if (filingClosed) {
    createBlockedReason = `Filing is ${formatFilingStatusLabel(filing.status)} — new tasks cannot be added.`;
  } else if (staffStageLocked) {
    createBlockedReason = `Staff cannot create tasks while filing is ${formatFilingStatusLabel(filing.status)}.`;
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            <ListTodo className="h-4 w-4 text-primary" aria-hidden="true" />
            Filing Tasks &amp; Work Progress
          </CardTitle>
          <CardDescription>
            Database-derived internal work breakdown across all tasks linked to this filing.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          {canCreateTask && (
            <Button
              size="sm"
              onClick={() => {
                createMutation.reset();
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Task
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Progress & Summary Bar */}
        <div className="rounded-md border border-line bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-navy">
                Task Completion: {counts.completionPercentage ?? 0}%
              </span>
              <span className="text-slate-600 tabular-nums">
                ({counts.done ?? 0} done of {nonCancelled} active/completed; {counts.cancelled ?? 0} cancelled)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge variant="primary">{counts.open ?? 0} Open</StatusBadge>
              {(counts.blocked ?? 0) > 0 && (
                <StatusBadge variant="danger">{counts.blocked} Blocked</StatusBadge>
              )}
              {(counts.overdue ?? 0) > 0 && (
                <StatusBadge variant="warning">{counts.overdue} Overdue</StatusBadge>
              )}
            </div>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full bg-teal transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, counts.completionPercentage ?? 0))}%` }}
            />
          </div>

          {nonCancelled === 0 && (
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              No active or completed tasks exist on this filing yet (0% progress).
            </p>
          )}

          {(counts.blocked ?? 0) > 0 && (
            <div className="flex items-start gap-2 rounded border border-red-200 bg-danger-soft px-2.5 py-2 text-xs text-danger">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                <strong>{counts.blocked} blocked task(s)</strong> require attention on this filing.
                {(isAdmin || role === 'STAFF') && ' Resolve or cancel blocked tasks from their task detail views.'}
              </span>
            </div>
          )}

          {createBlockedReason && (
            <p className="text-[11px] text-slate-600">{createBlockedReason}</p>
          )}
        </div>

        <TasksTableSection
          tasks={tasks}
          pagination={pagination}
          isLoading={filingTasksQuery.isPending && !filingTasksQuery.data}
          isFetching={filingTasksQuery.isFetching}
          error={filingTasksQuery.error}
          onRetry={() => filingTasksQuery.refetch()}
          onPageChange={setPage}
          role={role}
          basePath={tasksBasePath}
          filingBasePath={filingBasePath}
          hideClientColumn
          hideFilingColumn
          emptyTitle="No tasks linked to this filing yet"
          emptyDescription={
            canCreateTask
              ? 'Create internal preparation, reconciliation, or follow-up tasks for this filing.'
              : createBlockedReason || 'No tasks have been recorded for this filing.'
          }
          emptyAction={
            canCreateTask ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  createMutation.reset();
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create First Task
              </Button>
            ) : null
          }
        />
      </CardContent>

      <TaskFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        role={role}
        fixedFiling={filing}
        fixedClient={filing.client}
        onSubmitTask={async (payload) => {
          try {
            await createMutation.mutateAsync(payload);
          } catch {
            // Surface serverError in TaskFormDialog cleanly
          }
        }}
        submitting={createMutation.isPending}
        serverError={createMutation.error}
      />
    </Card>
  );
}
