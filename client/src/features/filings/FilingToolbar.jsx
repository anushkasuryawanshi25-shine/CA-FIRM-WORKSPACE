import React from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  FILING_DUE_BUCKET_OPTIONS,
  FILING_PRIORITY_OPTIONS,
  FILING_STATUS_OPTIONS,
  getIndianFinancialYearOptions,
} from './filingConstants';

const FY_OPTIONS = getIndianFinancialYearOptions();

const INTERNAL_SORT_OPTIONS = [
  { value: 'statutoryDueDate:asc', label: 'Statutory Due (Earliest First)' },
  { value: 'statutoryDueDate:desc', label: 'Statutory Due (Latest First)' },
  { value: 'internalDueDate:asc', label: 'Internal Due (Earliest First)' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'createdAt:desc', label: 'Newest Created' },
  { value: 'priority:desc', label: 'Priority (High → Low)' },
  { value: 'status:asc', label: 'Status (A–Z)' },
];

const CLIENT_SORT_OPTIONS = [
  { value: 'statutoryDueDate:asc', label: 'Statutory Due (Earliest First)' },
  { value: 'statutoryDueDate:desc', label: 'Statutory Due (Latest First)' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'createdAt:desc', label: 'Newest Created' },
  { value: 'status:asc', label: 'Status (A–Z)' },
];

export function FilingToolbar({
  filters,
  searchInputRef,
  role = 'ADMIN',
  hideClientFilter = false,
  clients = [],
  services = [],
  enrollments = [],
  staffList = [],
  onClientFilterChange,
}) {
  const { state } = filters;
  const isClient = role === 'CLIENT';
  const isAdmin = role === 'ADMIN';
  const sortOptions = isClient ? CLIENT_SORT_OPTIONS : INTERNAL_SORT_OPTIONS;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        filters.submitSearch();
      }}
      className="space-y-3 rounded-lg border border-line bg-surface p-3.5"
    >
      {/* Row 1: Persistent search input + Search button + Status + Due Bucket + Sort */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
          <Input
            ref={searchInputRef}
            aria-label="Search filings"
            value={state.searchInput}
            onChange={(e) => filters.setSearchInput(e.target.value)}
            placeholder={
              isClient
                ? 'Search by period key, period label, FY, or service...'
                : 'Search period, client, service, or checklist...'
            }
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

        <select
          aria-label="Filter by status"
          value={state.filters.status}
          onChange={(e) => filters.setFilter('status', e.target.value)}
          className="flex h-9 min-w-[165px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="ALL">All Statuses</option>
          {FILING_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by deadline bucket"
          value={state.filters.dueBucket}
          onChange={(e) => filters.setFilter('dueBucket', e.target.value)}
          className="flex h-9 min-w-[155px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {FILING_DUE_BUCKET_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort filings"
          value={state.sort}
          onChange={(e) => filters.setSort(e.target.value)}
          className="flex h-9 min-w-[205px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {sortOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              Sort: {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Row 2: Role-authorized secondary dropdowns + Clear Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        {!isClient && (
          <select
            aria-label="Filter by priority"
            value={state.filters.priority}
            onChange={(e) => filters.setFilter('priority', e.target.value)}
            className="flex h-9 min-w-[135px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="ALL">All Priorities</option>
            {FILING_PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {!isClient && !hideClientFilter && (
          <select
            aria-label="Filter by client"
            value={state.filters.clientId}
            onChange={(e) => {
              if (onClientFilterChange) {
                onClientFilterChange(e.target.value);
              } else {
                filters.setFilter('clientId', e.target.value);
              }
            }}
            className="flex h-9 min-w-[180px] max-w-[240px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="ALL">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName} ({c.clientCode})
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter by service"
          value={state.filters.serviceId}
          onChange={(e) => filters.setFilter('serviceId', e.target.value)}
          className="flex h-9 min-w-[175px] max-w-[240px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="ALL">All Services</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>

        {!isClient && state.filters.clientServiceId !== undefined && enrollments.length > 0 && (
          <select
            aria-label="Filter by enrollment"
            value={state.filters.clientServiceId}
            onChange={(e) => filters.setFilter('clientServiceId', e.target.value)}
            className="flex h-9 min-w-[180px] max-w-[250px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="ALL">All Enrollments</option>
            {enrollments.map((enr) => (
              <option key={enr.id} value={enr.id}>
                {enr.service?.code || 'Enrollment'} ({enr.status})
              </option>
            ))}
          </select>
        )}

        {isAdmin && (
          <select
            aria-label="Filter by assigned staff"
            value={state.filters.assignedStaffId}
            onChange={(e) => filters.setFilter('assignedStaffId', e.target.value)}
            className="flex h-9 min-w-[170px] max-w-[220px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="ALL">All Assigned Staff</option>
            {staffList.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.user?.fullName || sp.fullName || sp.employeeCode || sp.id}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter by financial year"
          value={state.filters.financialYear}
          onChange={(e) => filters.setFilter('financialYear', e.target.value)}
          className="flex h-9 min-w-[140px] rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="ALL">All FYs</option>
          {FY_OPTIONS.map((fy) => (
            <option key={fy.value} value={fy.value}>
              {fy.label}
            </option>
          ))}
        </select>

        {filters.isFiltered && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => filters.resetFilters()}
            className="ml-auto shrink-0 text-slate-600"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>
    </form>
  );
}
