import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListTodo, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createTaskRequest,
  fetchClientTasksRequest,
  invalidateTaskQueries,
  taskKeys,
} from '@/api/tasks.api';
import { invalidateFilingQueries } from '@/api/filings.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery, useCatalogFilters } from '../services/useCatalogFilters';
import { TaskSummaryCards } from './TaskSummaryCards';
import { TaskToolbar } from './TaskToolbar';
import { TasksTableSection } from './TasksTableSection';
import { TaskFormDialog } from './TaskFormDialog';

const CLIENT_TASK_FILTERS = {
  scope: 'ALL',
  status: 'ALL',
  priority: 'ALL',
  dueBucket: 'ALL',
  taskType: 'ALL',
  assignedToId: '',
};

export function ClientTasksSection({ client, role = 'ADMIN' }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const searchInputRef = useRef(null);
  const [createOpen, setCreateOpen] = useState(false);

  const isAdmin = role === 'ADMIN';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const tasksBasePath = isAdmin ? '/admin/tasks' : '/staff/tasks';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';
  const isInactiveClient = client?.status === 'INACTIVE';

  const filters = useCatalogFilters({
    defaultFilters: CLIENT_TASK_FILTERS,
    defaultSort: 'dueDate:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const [sortBy, sortOrder] = filters.state.sort.split(':');
  const queryParams = {
    page: filters.state.page,
    limit: 10,
    search: filters.state.appliedSearch || undefined,
    scope: filters.state.filters.scope,
    status: filters.state.filters.status,
    priority: filters.state.filters.priority,
    dueBucket: filters.state.filters.dueBucket,
    taskType: filters.state.filters.taskType,
    assignedToId: isAdmin && filters.state.filters.assignedToId ? filters.state.filters.assignedToId : undefined,
    sortBy,
    sortOrder,
  };

  const clientTasksQueryKey = taskKeys.clientList(client.id, actorScope, queryParams);
  useCancelStaleQuery(clientTasksQueryKey, Boolean(client?.id));

  const tasksQuery = useQuery({
    queryKey: clientTasksQueryKey,
    queryFn: ({ signal }) => fetchClientTasksRequest(client.id, queryParams, { signal }),
    enabled: Boolean(client?.id),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[2] === client.id && previousQuery?.queryKey?.[3] === actorScope
        ? previousData
        : undefined,
  });

  const staffQuery = useQuery({
    queryKey: ['tasks-filter-staff'],
    queryFn: ({ signal }) => fetchStaffListRequest({ limit: 100 }, { signal }),
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: (payload) => createTaskRequest(payload),
    onSuccess: async (createdTask) => {
      toast.success('Task created');
      setCreateOpen(false);
      await Promise.all([
        invalidateTaskQueries(queryClient, {
          taskId: createdTask?.id,
          filingId: createdTask?.filingId,
          clientId: client.id,
        }),
        ...(createdTask?.filingId
          ? [invalidateFilingQueries(queryClient, { filingId: createdTask.filingId, clientId: client.id })]
          : []),
      ]);
    },
    onError: (err) => {
      toast.error(err?.message || 'Failed to create task');
    },
  });

  const data = tasksQuery.data;
  const tasks = data?.tasks || [];
  const counts = data?.counts;
  const countsScope = data?.countsScope || 'CLIENT_SCOPE';
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const handleSubmitCreate = async (payload) => {
    try {
      await createMutation.mutateAsync(payload);
    } catch {
      // Surface serverError in TaskFormDialog cleanly
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ListTodo className="h-4 w-4 text-primary" aria-hidden="true" />
            Internal Client Tasks ({counts?.total ?? 0})
          </CardTitle>
          <CardDescription>
            Standalone client tasks and filing-linked work items scoped to {client.legalName}.
          </CardDescription>
        </div>

        <Button
          size="sm"
          disabled={isInactiveClient}
          title={isInactiveClient ? 'Inactive clients cannot receive new tasks' : undefined}
          onClick={() => {
            createMutation.reset();
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Task
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {isInactiveClient && (
          <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-slate-700">
            This client is <strong className="text-navy">INACTIVE</strong>. Existing task history remains visible for Admin review, while new task creation is disabled.
          </div>
        )}

        <TaskSummaryCards counts={counts} countsScope={countsScope} role={role} />

        <TaskToolbar
          filters={filters}
          searchInputRef={searchInputRef}
          role={role}
          staffList={staffQuery.data?.staff || []}
          hideClientFilter
        />

        <TasksTableSection
          tasks={tasks}
          pagination={pagination}
          isLoading={tasksQuery.isLoading}
          isFetching={tasksQuery.isFetching}
          error={tasksQuery.error}
          onRetry={() => tasksQuery.refetch()}
          onPageChange={(nextPage) => filters.setPage(nextPage)}
          role={role}
          basePath={tasksBasePath}
          filingBasePath={filingBasePath}
          hideClientColumn
          emptyTitle={
            filters.isFiltered || (counts?.total ?? 0) > 0
              ? 'No client tasks match current filters'
              : 'No tasks recorded for this client yet'
          }
          emptyDescription={
            filters.isFiltered || (counts?.total ?? 0) > 0
              ? 'Adjust or clear active filters to view tasks for this client.'
              : 'Create a standalone client follow-up task or link tasks inside specific compliance filings.'
          }
          emptyAction={
            !isInactiveClient ? (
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

        <TaskFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          role={role}
          fixedClient={client}
          onSubmitTask={handleSubmitCreate}
          submitting={createMutation.isPending}
          serverError={createMutation.error}
        />
      </CardContent>
    </Card>
  );
}
