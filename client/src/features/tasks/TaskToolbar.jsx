import React from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  TASK_DUE_BUCKET_OPTIONS,
  TASK_PRIORITY_OPTIONS,
  TASK_SCOPE_OPTIONS,
  TASK_STATUS_OPTIONS,
  TASK_TYPE_OPTIONS,
} from './taskConstants';

const SORT_OPTIONS = [
  { value: 'dueDate:asc', label: 'Due Date (Earliest First)' },
  { value: 'dueDate:desc', label: 'Due Date (Latest First)' },
  { value: 'priority:desc', label: 'Priority (High → Low)' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'createdAt:desc', label: 'Newest Created' },
  { value: 'status:asc', label: 'Status (A–Z)' },
];

export function TaskToolbar({
  filters,
  searchInputRef,
  role = 'ADMIN',
  clients = [],
  staffList = [],
  hideClientFilter = false,
  hideScopeToggle = false,
}) {
  const { state } = filters;
  const isAdmin = role === 'ADMIN';

  const scopeOptions = isAdmin
    ? TASK_SCOPE_OPTIONS.map((opt) =>
        opt.value === 'MY_TASKS' ? { value: 'MY_TASKS', label: 'Created by Me' } : opt
      )
    : TASK_SCOPE_OPTIONS;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        filters.submitSearch();
      }}
      className="space-y-3 rounded-lg border border-line bg-surface p-3.5"
    >
      {/* Row 1: Persistent search input + Search button + Primary dropdowns */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
          <Input
            ref={searchInputRef}
            aria-label="Search tasks"
            value={state.searchInput}
            onChange={(e) => filters.setSearchInput(e.target.value)}
            placeholder="Search task title, description, client, or filing period..."
            className="pl-9 pr-8"
          />
          {state.searchInput && (
            <button
              type="button"
              onClick={() => {
                filters.clearSearch();
                searchInputRef?.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-secondary hover:text-navy"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <Button type="submit" variant="secondary" size="sm">
          Search
        </Button>

        {!hideScopeToggle && (
          <select
            aria-label="Task scope"
            value={state.filters.scope}
            onChange={(e) => filters.setFilter('scope', e.target.value)}
            className="flex h-9 min-w-[175px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {scopeOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter by status"
          value={state.filters.status}
          onChange={(e) => filters.setFilter('status', e.target.value)}
          className="flex h-9 min-w-[155px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="ALL">All Statuses</option>
          {TASK_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by due bucket"
          value={state.filters.dueBucket}
          onChange={(e) => filters.setFilter('dueBucket', e.target.value)}
          className="flex h-9 min-w-[165px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {TASK_DUE_BUCKET_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort tasks"
          value={state.sort}
          onChange={(e) => filters.setSort(e.target.value)}
          className="flex h-9 min-w-[195px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              Sort: {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Row 2: Secondary filters + Clear Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by priority"
          value={state.filters.priority}
          onChange={(e) => filters.setFilter('priority', e.target.value)}
          className="flex h-9 min-w-[135px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="ALL">All Priorities</option>
          {TASK_PRIORITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by task type"
          value={state.filters.taskType}
          onChange={(e) => filters.setFilter('taskType', e.target.value)}
          className="flex h-9 min-w-[155px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {TASK_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {!hideClientFilter && (
          <select
            aria-label="Filter by client"
            value={state.filters.clientId}
            onChange={(e) => filters.setFilter('clientId', e.target.value)}
            className="flex h-9 min-w-[180px] max-w-[230px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName} ({c.clientCode})
              </option>
            ))}
          </select>
        )}

        {isAdmin && (
          <select
            aria-label="Filter by assignee"
            value={state.filters.assignedToId}
            onChange={(e) => filters.setFilter('assignedToId', e.target.value)}
            className="flex h-9 min-w-[175px] max-w-[220px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="">All Assignees</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.user?.fullName || s.designation}
              </option>
            ))}
          </select>
        )}

        {filters.isFiltered && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              filters.resetFilters();
              searchInputRef?.current?.focus();
            }}
            className="text-slate-600"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>
    </form>
  );
}
