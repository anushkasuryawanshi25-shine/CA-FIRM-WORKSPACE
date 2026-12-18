import React from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  CLIENT_DOCUMENT_REQUEST_SORT_OPTIONS,
  DOCUMENT_REQUEST_DUE_BUCKET_OPTIONS,
  DOCUMENT_REQUEST_SORT_OPTIONS,
  DOCUMENT_REQUEST_STATUS_OPTIONS,
  DOCUMENT_REQUEST_TYPE_OPTIONS,
} from './documentRequestConstants';

export function DocumentRequestToolbar({
  filters,
  role = 'STAFF',
  clients = [],
  staffList = [],
  hideClientFilter = false,
  hideFilingTypeFilter = false,
  searchInputRef = null,
}) {
  const isAdmin = role === 'ADMIN';
  const isClient = role === 'CLIENT';
  const sortOptions = isClient ? CLIENT_DOCUMENT_REQUEST_SORT_OPTIONS : DOCUMENT_REQUEST_SORT_OPTIONS;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        filters.submitSearch();
      }}
      className="space-y-3 rounded-lg border border-line bg-surface p-3.5"
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            type="text"
            aria-label="Search document requests"
            placeholder="Search request title, instructions, requirement, client, or period..."
            value={filters.state.searchInput}
            onChange={(e) => filters.setSearchInput(e.target.value)}
            className="pl-9 pr-8"
          />
          {filters.state.searchInput && (
            <button
              type="button"
              onClick={() => filters.setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy"
              aria-label="Clear search text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="outline" size="sm">
            Search
          </Button>

          {!isClient && (
            <select
              aria-label="Request ownership scope"
              value={filters.state.filters.scope}
              onChange={(e) => filters.setFilter('scope', e.target.value)}
              className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
            >
              <option value="ALL">All Accessible</option>
              <option value="MY_REQUESTS">{isAdmin ? 'Created by Me' : 'My Assigned Requests'}</option>
            </select>
          )}

          <select
            aria-label="Filter by request status"
            value={filters.state.filters.status}
            onChange={(e) => filters.setFilter('status', e.target.value)}
            className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
          >
            {DOCUMENT_REQUEST_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by due window"
            value={filters.state.filters.dueBucket}
            onChange={(e) => filters.setFilter('dueBucket', e.target.value)}
            className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
          >
            {DOCUMENT_REQUEST_DUE_BUCKET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort document requests"
            value={filters.state.sort}
            onChange={(e) => filters.setSort(e.target.value)}
            className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
        {!hideFilingTypeFilter && (
          <select
            aria-label="Filter by request type"
            value={filters.state.filters.requestType}
            onChange={(e) => filters.setFilter('requestType', e.target.value)}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            {DOCUMENT_REQUEST_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {!hideClientFilter && (
          <select
            aria-label={isClient ? 'Filter by organization' : 'Filter by client'}
            value={filters.state.filters.clientId}
            onChange={(e) => filters.setFilter('clientId', e.target.value)}
            className="h-8 max-w-[230px] rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            <option value="">{isClient ? 'All Organizations' : 'All Clients'}</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.legalName} ({client.clientCode})
              </option>
            ))}
          </select>
        )}

        {!isClient && staffList.length > 0 && (
          <select
            aria-label="Filter by responsible staff"
            value={filters.state.filters.assignedStaffId}
            onChange={(e) => filters.setFilter('assignedStaffId', e.target.value)}
            className="h-8 max-w-[220px] rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            <option value="">All Responsible Staff</option>
            {staffList.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.user?.fullName || staff.employeeCode || 'Staff'}
              </option>
            ))}
          </select>
        )}

        {!isClient && (
          <select
            aria-label="Filter by assignment recovery status"
            value={filters.state.filters.assignmentRequired || 'ALL'}
            onChange={(e) => filters.setFilter('assignmentRequired', e.target.value)}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            <option value="ALL">All Responsibility States</option>
            <option value="true">Assignment Required Only</option>
            <option value="false">Valid Responsibility Only</option>
          </select>
        )}

        {filters.isFiltered && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => filters.clearFilters()}
            className="h-8 text-xs text-slate-600 hover:text-navy"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>
    </form>
  );
}
