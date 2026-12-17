import React from 'react';
import { Link } from 'react-router-dom';
import { ListTodo } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import {
  formatTaskStatusLabel,
  formatUtcDateDDMMMYYYY,
  getTaskPriorityVariant,
  getTaskStatusVariant,
  isTaskOverdue,
  TASK_PRIORITY_META,
} from './taskConstants';

export function TasksTableSection({
  tasks = [],
  pagination = { page: 1, totalPages: 1, total: 0 },
  isLoading = false,
  isFetching = false,
  error = null,
  onRetry,
  onPageChange,
  role = 'ADMIN',
  basePath = '/admin/tasks',
  filingBasePath = '/admin/filings',
  clientBasePath = filingBasePath.replace(/\/filings$/, '/clients'),
  hideClientColumn = false,
  hideFilingColumn = false,
  emptyTitle = 'No tasks match your filters',
  emptyDescription = 'Create a task or adjust your filters to see tasks.',
  emptyAction = null,
}) {
  if (isLoading) {
    return <LoadingState rows={5} />;
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load tasks"
        message={error?.message || 'Unexpected error'}
        onRetry={onRetry}
      />
    );
  }

  if (tasks.length === 0) {
    return (
      <EmptyState
        icon={ListTodo}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  const showResponsibilityBadge = role === 'STAFF';

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-line bg-surface overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-2.5 whitespace-normal">Task</TableHead>
              {!hideClientColumn && <TableHead className="px-2.5 whitespace-normal">Client</TableHead>}
              {!hideFilingColumn && <TableHead className="px-2.5 whitespace-normal">Parent Filing</TableHead>}
              <TableHead className="px-2.5 whitespace-normal">Status</TableHead>
              <TableHead className="px-2.5 whitespace-normal">Priority</TableHead>
              <TableHead className="px-2.5 whitespace-normal">Assignee</TableHead>
              <TableHead className="px-2.5 whitespace-normal">Due Date</TableHead>
              <TableHead className="px-2.5 text-right whitespace-nowrap">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((task) => {
              const overdue = isTaskOverdue(task);
              return (
                <TableRow key={task.id}>
                  <TableCell className="px-2.5 py-2.5 align-top">
                    <div className="min-w-0 max-w-[230px]">
                      <Link
                        to={`${basePath}/${task.id}`}
                        className="font-medium text-navy hover:text-primary hover:underline break-words leading-snug"
                      >
                        {task.title}
                      </Link>
                      {task.description && (
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 break-words">
                          {task.description}
                        </p>
                      )}
                    </div>
                  </TableCell>

                  {!hideClientColumn && (
                    <TableCell className="px-2.5 py-2.5 align-top">
                      <div className="min-w-0 max-w-[165px]">
                        {task.client?.id ? (
                          <Link
                            to={`${clientBasePath}/${task.client.id}`}
                            className="font-medium text-navy hover:text-primary hover:underline break-words leading-snug block"
                          >
                            {task.client.legalName}
                          </Link>
                        ) : (
                          <p className="font-medium text-navy break-words leading-snug">
                            {task.client?.legalName || '—'}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {task.client?.clientCode || ''}
                        </p>
                      </div>
                    </TableCell>
                  )}

                  {!hideFilingColumn && (
                    <TableCell className="px-2.5 py-2.5 align-top">
                      {task.filing ? (
                        <div className="min-w-0 max-w-[165px]">
                          <Link
                            to={`${filingBasePath}/${task.filing.id}`}
                            className="font-medium text-primary hover:underline break-words leading-snug"
                          >
                            {task.filing.service?.name || 'Filing'}
                          </Link>
                          <p className="text-[11px] text-slate-500">
                            {task.filing.periodLabel || task.filing.filingPeriodKey}
                          </p>
                        </div>
                      ) : (
                        <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                          Standalone
                        </span>
                      )}
                    </TableCell>
                  )}

                  <TableCell className="px-2.5 py-2.5 align-top whitespace-nowrap">
                    <StatusBadge variant={getTaskStatusVariant(task.status)} dot>
                      {formatTaskStatusLabel(task.status)}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 align-top whitespace-nowrap">
                    <StatusBadge variant={getTaskPriorityVariant(task.priority)}>
                      {TASK_PRIORITY_META[task.priority]?.label || task.priority}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 align-top">
                    <div className="min-w-0 max-w-[155px] space-y-1">
                      <p className="text-xs text-navy break-words leading-snug">
                        {task.assignedTo ? task.assignedTo.fullName : 'Unassigned'}
                      </p>
                      {showResponsibilityBadge && (
                        <div>
                          {task.isAssignedToMe ? (
                            <StatusBadge variant="teal">Assigned to You</StatusBadge>
                          ) : (
                            <StatusBadge variant="neutral">Read-Only</StatusBadge>
                          )}
                        </div>
                      )}
                    </div>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 align-top whitespace-nowrap tabular-nums">
                    <span className={overdue ? 'font-semibold text-danger' : 'text-navy'}>
                      {formatUtcDateDDMMMYYYY(task.dueDate, 'No due date')}
                    </span>
                    {overdue && (
                      <span className="block text-[10px] font-semibold uppercase text-danger">
                        Overdue
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 align-top text-right whitespace-nowrap">
                    <Button asChild variant="outline" size="sm" className="px-2.5">
                      <Link to={`${basePath}/${task.id}`}>View Details</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-2.5 text-xs text-slate-600">
        <div>
          Showing page <strong className="text-navy">{pagination.page}</strong> of{' '}
          <strong className="text-navy">{pagination.totalPages}</strong> ({pagination.total} matching tasks)
          {isFetching && <span className="ml-2 text-primary">Refreshing...</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => onPageChange(pagination.page - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => onPageChange(pagination.page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
