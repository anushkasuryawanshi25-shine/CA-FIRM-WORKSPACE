import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckSquare,
  Edit3,
  FileCheck2,
  History,
  Lock,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import {
  fetchTaskByIdRequest,
  invalidateTaskQueries,
  taskKeys,
  transitionTaskRequest,
  updateTaskMetadataRequest,
} from '@/api/tasks.api';
import { invalidateFilingQueries } from '@/api/filings.api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  formatFilingStatusLabel,
  formatTaskStatusLabel,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  getTaskPriorityVariant,
  getTaskStatusVariant,
  isTaskOverdue,
  TASK_PRIORITY_META,
} from './taskConstants';
import { TaskActivityTimeline } from './TaskActivityTimeline';
import { EditTaskDialog } from './EditTaskDialog';
import { TaskTransitionDialog } from './TaskTransitionDialog';

export function TaskDetailsPage() {
  const { taskId } = useParams();
  const { user } = useAuth();
  const role = user?.role || 'STAFF';
  const isAdmin = role === 'ADMIN';
  const actorScope = `${role}:${user?.id || 'anon'}`;

  const tasksBasePath = isAdmin ? '/admin/tasks' : '/staff/tasks';
  const clientsBasePath = isAdmin ? '/admin/clients' : '/staff/clients';
  const filingsBasePath = isAdmin ? '/admin/filings' : '/staff/filings';

  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [activeAction, setActiveAction] = useState(null);

  const taskQuery = useQuery({
    queryKey: taskKeys.detail(taskId, actorScope),
    queryFn: ({ signal }) => fetchTaskByIdRequest(taskId, { signal }),
    enabled: Boolean(taskId),
  });

  const editMutation = useMutation({
    mutationFn: (payload) => updateTaskMetadataRequest(taskId, payload),
    onSuccess: async (updatedTask) => {
      toast.success('Task details updated');
      setEditOpen(false);
      await Promise.all([
        invalidateTaskQueries(queryClient, {
          taskId,
          filingId: updatedTask?.filingId,
          clientId: updatedTask?.clientId,
        }),
        updatedTask?.filingId
          ? invalidateFilingQueries(queryClient, {
              filingId: updatedTask.filingId,
              clientId: updatedTask.clientId,
            })
          : Promise.resolve(),
      ]);
    },
  });

  const transitionMutation = useMutation({
    mutationFn: (payload) => transitionTaskRequest(taskId, payload),
    onSuccess: async (updatedTask) => {
      const latestEntry = Array.isArray(updatedTask.activityHistory)
        ? updatedTask.activityHistory[updatedTask.activityHistory.length - 1]
        : null;
      const clearedOnReopen = Boolean(latestEntry?.details?.clearedIneligibleAssigneeId);

      if (clearedOnReopen) {
        toast.warning(
          'Task reopened to To Do. Retained assignee was ineligible or unassigned and has been cleared — reassignment is required.'
        );
      } else {
        toast.success(`Task moved to ${formatTaskStatusLabel(updatedTask.status)}`);
      }
      setActiveAction(null);
      await Promise.all([
        invalidateTaskQueries(queryClient, {
          taskId,
          filingId: updatedTask?.filingId,
          clientId: updatedTask?.clientId,
        }),
        updatedTask?.filingId
          ? invalidateFilingQueries(queryClient, {
              filingId: updatedTask.filingId,
              clientId: updatedTask.clientId,
            })
          : Promise.resolve(),
      ]);
    },
  });

  if (taskQuery.isPending && !taskQuery.data) {
    return <LoadingState rows={6} />;
  }

  if (taskQuery.error) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={tasksBasePath}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Tasks
          </Link>
        </Button>
        <ErrorState
          title="Unable to load task details"
          message={taskQuery.error?.message}
          onRetry={() => taskQuery.refetch()}
        />
      </div>
    );
  }

  const task = taskQuery.data;
  if (!task) return null;

  const overdue = isTaskOverdue(task);
  const availableTransitions = task.availableTransitions || [];
  const canEditMetadata = Boolean(task.permissions?.canEditMetadata);
  const isStaff = role === 'STAFF';

  let lockNotice = null;
  if (task.status === 'DONE') {
    lockNotice = 'This task is DONE (terminal). No further metadata edits or lifecycle transitions are allowed.';
  } else if (task.client?.status === 'INACTIVE') {
    lockNotice = 'Parent client is INACTIVE. Normal edits and reopening are disabled; only Admin cleanup cancellation is allowed.';
  } else if (task.filing?.status === 'COMPLETED' || task.filing?.status === 'CANCELLED') {
    lockNotice =
      task.filing.status === 'COMPLETED'
        ? 'Parent filing is COMPLETED. Task metadata edits and reopening are locked; Admin may close leftover open tasks.'
        : 'Parent filing is CANCELLED. Task metadata edits and reopening are locked; Admin may cancel leftover open tasks.';
  } else if (isStaff && !task.isAssignedToMe) {
    lockNotice = 'Read-only view: only the currently assigned staff member or Admin can modify or transition this task.';
  } else if (isStaff && task.filing && !['CREATED', 'AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'IN_PREPARATION', 'CORRECTION_REQUIRED', 'ON_HOLD'].includes(task.filing.status)) {
    lockNotice = `Parent filing is ${formatFilingStatusLabel(task.filing.status)}. Staff task mutations are locked while awaiting CA review or external filing.`;
  } else if (task.status === 'CANCELLED') {
    lockNotice = 'This task is CANCELLED. Metadata edits remain disabled unless reopened to To Do by Admin.';
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <Button asChild variant="outline" size="sm">
            <Link to={tasksBasePath}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Tasks
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-navy tracking-tight break-words">
              {task.title}
            </h1>
            <StatusBadge variant={getTaskStatusVariant(task.status)} dot>
              {formatTaskStatusLabel(task.status)}
            </StatusBadge>
            <StatusBadge variant={getTaskPriorityVariant(task.priority)}>
              {TASK_PRIORITY_META[task.priority]?.label || task.priority} Priority
            </StatusBadge>
            {overdue && <StatusBadge variant="danger">Overdue</StatusBadge>}
          </div>
          <p className="text-xs text-slate-600">
            {task.filing ? 'Filing-Linked Operational Task' : 'Standalone Client Task'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            disabled={!canEditMetadata}
            onClick={() => {
              editMutation.reset();
              setEditOpen(true);
            }}
          >
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            {isAdmin ? 'Edit Task & Assignment' : 'Edit Task'}
          </Button>
        </div>
      </div>

      {lockNotice && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-warning-soft/50 px-3.5 py-2.5 text-xs text-slate-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{lockNotice}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Task Details Card */}
        <Card className="lg:col-span-2 min-w-0">
          <CardHeader>
            <div className="min-w-0">
              <CardTitle>Task Summary &amp; Linkage</CardTitle>
              <CardDescription>Parent client/filing context, ownership, and deadline details.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Client &amp; Parent Filing
                </p>
                <p className="text-slate-600">
                  Client:{' '}
                  {task.client ? (
                    <Link
                      to={`${clientsBasePath}/${task.client.id}`}
                      className="font-semibold text-primary hover:underline"
                    >
                      {task.client.legalName} ({task.client.clientCode})
                    </Link>
                  ) : (
                    '—'
                  )}
                </p>
                <p className="text-slate-600">
                  Parent Filing:{' '}
                  {task.filing ? (
                    <Link
                      to={`${filingsBasePath}/${task.filing.id}`}
                      className="font-semibold text-primary hover:underline"
                    >
                      {task.filing.service?.name} — {task.filing.periodLabel}
                    </Link>
                  ) : (
                    <strong className="text-navy">Standalone Client Task</strong>
                  )}
                </p>
                {task.filing && (
                  <p className="text-slate-600">
                    Filing Status:{' '}
                    <strong className="text-navy">{formatFilingStatusLabel(task.filing.status)}</strong>
                  </p>
                )}
              </div>

              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Assignment &amp; Dates
                </p>
                <p className="text-slate-600">
                  Assigned Staff:{' '}
                  <strong className="text-navy">
                    {task.assignedTo ? `${task.assignedTo.fullName} (${task.assignedTo.designation})` : 'Unassigned'}
                  </strong>
                </p>
                <p className="flex items-center gap-1 text-slate-600">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Due Date:{' '}
                  <strong className={overdue ? 'text-danger tabular-nums' : 'text-navy tabular-nums'}>
                    {formatUtcDateDDMMMYYYY(task.dueDate, 'No due date')}
                  </strong>
                </p>
                {task.completedAt && (
                  <p className="text-success font-medium tabular-nums">
                    Completed: {formatUtcDateTime(task.completedAt)}
                  </p>
                )}
                <p className="text-slate-500">
                  Created by {task.createdBy?.fullName || '—'} on {formatUtcDateTime(task.createdAt)}
                </p>
                <p className="text-slate-500">Last Updated: {formatUtcDateTime(task.updatedAt)}</p>
              </div>
            </div>

            <div className="rounded-md border border-line bg-surface p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Description</p>
              <p className="mt-1 whitespace-pre-wrap text-navy break-words">
                {task.description || 'No description provided.'}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Server-Driven Workflow Actions */}
        <Card className="min-w-0">
          <CardHeader>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                Task Actions
              </CardTitle>
              <CardDescription>
                Server-authorized transitions from {formatTaskStatusLabel(task.status)}.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {availableTransitions.length === 0 ? (
              <p className="rounded-md border border-dashed border-line p-3 text-xs text-slate-500">
                No status transitions are authorized for your account in the current task, client, or filing state.
              </p>
            ) : (
              availableTransitions.map((action) => (
                <div key={`${action.toStatus}-${action.actionType}`} className="min-w-0">
                  <Button
                    variant={
                      action.toStatus === 'CANCELLED'
                        ? 'danger'
                        : action.toStatus === 'DONE'
                          ? 'primary'
                          : 'outline'
                    }
                    className="h-auto min-h-9 w-full flex-col items-start justify-start gap-0.5 whitespace-normal px-3 py-2 text-left"
                    disabled={!action.canExecuteNow}
                    onClick={() => {
                      transitionMutation.reset();
                      setActiveAction(action);
                    }}
                  >
                    <span className="w-full break-words font-medium leading-snug">{action.label}</span>
                    <span className="text-[11px] font-normal opacity-80">
                      → {formatTaskStatusLabel(action.toStatus)}
                    </span>
                  </Button>
                </div>
              ))
            )}

            {task.filing && (
              <div className="pt-2 border-t border-line">
                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link to={`${filingsBasePath}/${task.filing.id}`}>
                    <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                    Open Parent Filing
                  </Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Activity Timeline */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Task Activity History
            </CardTitle>
            <CardDescription>
              Sanitized audit timeline of task creation, edits, reassignments, and lifecycle changes.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <TaskActivityTimeline history={task.activityHistory || []} />
        </CardContent>
      </Card>

      <EditTaskDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        task={task}
        role={role}
        onSubmitMetadata={async (payload) => {
          try {
            await editMutation.mutateAsync(payload);
          } catch {
            // Surface serverError in EditTaskDialog cleanly
          }
        }}
        onRefreshTask={async () => {
          editMutation.reset();
          await taskQuery.refetch();
        }}
        submitting={editMutation.isPending}
        serverError={editMutation.error}
      />

      <TaskTransitionDialog
        open={Boolean(activeAction)}
        onOpenChange={(open) => !open && setActiveAction(null)}
        task={task}
        action={activeAction}
        onSubmitTransition={async (payload) => {
          try {
            await transitionMutation.mutateAsync(payload);
          } catch {
            // Surface serverError in TaskTransitionDialog cleanly
          }
        }}
        onRefreshTask={async () => {
          transitionMutation.reset();
          await taskQuery.refetch();
        }}
        submitting={transitionMutation.isPending}
        serverError={transitionMutation.error}
      />
    </div>
  );
}
