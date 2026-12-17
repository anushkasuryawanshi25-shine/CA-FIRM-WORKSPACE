import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListTodo, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { useCatalogFilters, useCancelStaleQuery } from '@/features/services/useCatalogFilters';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import {
  createTaskRequest,
  fetchTasksRequest,
  invalidateTaskQueries,
  taskKeys,
} from '@/api/tasks.api';
import { Button } from '@/components/ui/Button';
import { TaskSummaryCards } from './TaskSummaryCards';
import { TaskToolbar } from './TaskToolbar';
import { TasksTableSection } from './TasksTableSection';
import { TaskFormDialog } from './TaskFormDialog';

export function TasksDirectoryPage() {
  const { user } = useAuth();
  const role = user?.role || 'STAFF';
  const isAdmin = role === 'ADMIN';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const basePath = isAdmin ? '/admin/tasks' : '/staff/tasks';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';

  const queryClient = useQueryClient();
  const searchInputRef = useRef(null);
  const [createOpen, setCreateOpen] = useState(false);

  const defaultScope = isAdmin ? 'ALL' : 'MY_TASKS';

  const filters = useCatalogFilters({
    defaultFilters: {
      scope: defaultScope,
      status: 'ALL',
      priority: 'ALL',
      taskType: 'ALL',
      dueBucket: 'ALL',
      clientId: '',
      assignedToId: '',
    },
    defaultSort: 'dueDate:asc',
  });

  const { sortBy, sortOrder } = useMemo(() => {
    const [field, dir] = String(filters.state.sort || 'dueDate:asc').split(':');
    return { sortBy: field || 'dueDate', sortOrder: dir || 'asc' };
  }, [filters.state.sort]);

  const queryParams = useMemo(() => {
    const params = {
      page: filters.state.page,
      limit: 15,
      sortBy,
      sortOrder,
    };
    if (filters.state.appliedSearch) params.search = filters.state.appliedSearch;
    if (filters.state.filters.scope && filters.state.filters.scope !== 'ALL') {
      params.scope = filters.state.filters.scope;
    }
    if (filters.state.filters.status && filters.state.filters.status !== 'ALL') {
      params.status = filters.state.filters.status;
    }
    if (filters.state.filters.priority && filters.state.filters.priority !== 'ALL') {
      params.priority = filters.state.filters.priority;
    }
    if (filters.state.filters.taskType && filters.state.filters.taskType !== 'ALL') {
      params.taskType = filters.state.filters.taskType;
    }
    if (filters.state.filters.dueBucket && filters.state.filters.dueBucket !== 'ALL') {
      params.dueBucket = filters.state.filters.dueBucket;
    }
    if (filters.state.filters.clientId) {
      params.clientId = filters.state.filters.clientId;
    }
    if (isAdmin && filters.state.filters.assignedToId) {
      params.assignedToId = filters.state.filters.assignedToId;
    }
    return params;
  }, [filters.state, sortBy, sortOrder, isAdmin]);

  const tasksQueryKey = useMemo(
    () => taskKeys.list(actorScope, queryParams),
    [actorScope, queryParams]
  );

  useCancelStaleQuery(tasksQueryKey);

  const tasksQuery = useQuery({
    queryKey: tasksQueryKey,
    queryFn: ({ signal }) => fetchTasksRequest(queryParams, { signal }),
    placeholderData: (prev) => prev,
  });

  const clientsOptionsQuery = useQuery({
    queryKey: ['tasks-filter-clients', actorScope],
    queryFn: ({ signal }) =>
      fetchClientsRequest({ limit: 100, sortBy: 'legalName', sortOrder: 'asc' }, { signal }),
  });

  const staffOptionsQuery = useQuery({
    queryKey: ['tasks-filter-staff'],
    queryFn: ({ signal }) => fetchStaffListRequest({ assignableOnly: true, limit: 100 }, { signal }),
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: (payload) => createTaskRequest(payload),
    onSuccess: async (createdTask) => {
      toast.success('Internal task created');
      setCreateOpen(false);
      await invalidateTaskQueries(queryClient, {
        taskId: createdTask?.id,
        filingId: createdTask?.filingId,
        clientId: createdTask?.clientId,
      });
    },
  });

  const tasks = tasksQuery.data?.tasks || [];
  const counts = tasksQuery.data?.counts || {};
  const pagination = tasksQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const scopeHelper =
    filters.state.filters.scope === 'MY_TASKS'
      ? isAdmin
        ? 'Tasks created by your account'
        : 'Tasks assigned to your account'
      : filters.state.filters.scope === 'UNASSIGNED'
        ? 'Unassigned tasks in accessible scope'
        : isAdmin
          ? 'Across all firm tasks'
          : 'Across your actively assigned clients';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ListTodo className="h-5 w-5 text-primary" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold text-navy tracking-tight">
              {isAdmin ? 'Task Directory' : 'My Tasks Workspace'}
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin
              ? 'Create, assign, monitor, and manage filing-linked and client-level operational tasks across the firm.'
              : 'Track your assigned operational tasks and review open tasks across actively assigned clients.'}
          </p>
        </div>

        <Button
          onClick={() => {
            createMutation.reset();
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Task
        </Button>
      </div>

      <TaskSummaryCards counts={counts} scopeLabel={scopeHelper} />

      <TaskToolbar
        filters={filters}
        searchInputRef={searchInputRef}
        role={role}
        clients={clientsOptionsQuery.data?.clients || []}
        staffList={staffOptionsQuery.data?.staff || []}
      />

      <TasksTableSection
        tasks={tasks}
        pagination={pagination}
        isLoading={tasksQuery.isPending && !tasksQuery.data}
        isFetching={tasksQuery.isFetching}
        error={tasksQuery.error}
        onRetry={() => tasksQuery.refetch()}
        onPageChange={(page) => filters.setPage(page)}
        role={role}
        basePath={basePath}
        filingBasePath={filingBasePath}
        emptyTitle="No tasks match your filters"
        emptyDescription={
          isAdmin
            ? 'Create a new task or adjust your filters to view internal tasks.'
            : 'Switch scope to All Accessible Tasks or create a self-assigned task for an assigned client.'
        }
        emptyAction={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              createMutation.reset();
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Task
          </Button>
        }
      />

      <TaskFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        role={role}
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
    </div>
  );
}
