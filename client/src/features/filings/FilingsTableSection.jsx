import React from 'react';
import { Link } from 'react-router-dom';
import { Eye, FileSpreadsheet, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  getFilingPriorityVariant,
  getFilingStatusVariant,
  isStaffResponsibleForFiling,
} from './filingConstants';

export function FilingsTableSection({
  filings = [],
  pagination = { page: 1, totalPages: 1, total: 0 },
  totalBaseCount = 0,
  isLoading = false,
  isFetching = false,
  isError = false,
  errorMessage = null,
  onRetry,
  onPageChange,
  hasActiveFilters = false,
  onResetFilters,
  onOpenCreate,
  canCreate = false,
  role = 'ADMIN',
  actorUserId = null,
  actorStaffProfileId = null,
  basePath = '/admin',
  hideClientColumn = false,
}) {
  if (isLoading) {
    return <LoadingState rows={5} />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load filings"
        message={errorMessage || 'Failed to fetch filings from server.'}
        onRetry={onRetry}
      />
    );
  }

  if (filings.length === 0) {
    const emptyDueToFilters = hasActiveFilters || totalBaseCount > 0;
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title={emptyDueToFilters ? 'No filings match current filters' : 'No filings created yet'}
        description={
          emptyDueToFilters
            ? 'Adjust or clear your search and filter selections to view matching compliance filings.'
            : 'Filings are initiated against operational client-service enrollments. Create your first filing to track deadlines and review stages.'
        }
        action={
          emptyDueToFilters && onResetFilters ? (
            <Button variant="outline" size="sm" onClick={onResetFilters}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Filters
            </Button>
          ) : canCreate && onOpenCreate ? (
            <Button size="sm" onClick={onOpenCreate}>
              Create Filing
            </Button>
          ) : null
        }
      />
    );
  }

  const page = pagination?.page || 1;
  const totalPages = pagination?.totalPages || 1;
  const total = pagination?.total ?? filings.length;

  return (
    <div className="space-y-3">
      <div className={isFetching ? 'opacity-75 transition-opacity' : ''}>
        <Table>
          <TableHeader>
            <TableRow>
              {!hideClientColumn && <TableHead className="px-2.5 py-2.5 whitespace-normal">Client</TableHead>}
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Service</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Period</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Status</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Priority</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Assigned Staff</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Internal Due</TableHead>
              <TableHead className="px-2.5 py-2.5 whitespace-normal">Statutory Due</TableHead>
              <TableHead className="px-2.5 py-2.5 text-right whitespace-nowrap">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filings.map((filing) => {
              const isMine = isStaffResponsibleForFiling(filing, actorStaffProfileId, actorUserId);
              return (
                <TableRow key={filing.id}>
                  {!hideClientColumn && (
                    <TableCell className="px-2.5 py-2.5 max-w-[165px]">
                      <div className="min-w-0">
                        <Link
                          to={`${basePath}/clients/${filing.clientId}`}
                          className="font-semibold text-navy hover:text-primary hover:underline break-words leading-snug block"
                        >
                          {filing.client?.legalName || 'Unknown Client'}
                        </Link>
                        <p className="font-mono text-[11px] text-slate-500">{filing.client?.clientCode}</p>
                      </div>
                    </TableCell>
                  )}

                  <TableCell className="px-2.5 py-2.5 max-w-[150px]">
                    <div className="min-w-0">
                      {filing.service?.code ? (
                        <Link
                          to={`${basePath}/services?search=${encodeURIComponent(filing.service.code)}`}
                          className="font-semibold text-navy hover:text-primary hover:underline break-words leading-snug block"
                        >
                          {filing.service?.name || 'Service'}
                        </Link>
                      ) : (
                        <p className="font-semibold text-navy break-words leading-snug">{filing.service?.name || 'Service'}</p>
                      )}
                      <p className="font-mono text-[11px] text-slate-500">{filing.service?.code}</p>
                    </div>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 max-w-[135px]">
                    <div className="min-w-0">
                      <p className="font-medium text-navy break-words leading-snug">{filing.periodLabel}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {filing.filingPeriodKey}
                        {filing.financialYear ? ` • ${filing.financialYear}` : ''}
                      </p>
                    </div>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5">
                    <StatusBadge variant={getFilingStatusVariant(filing.status)} dot>
                      {formatFilingStatusLabel(filing.status)}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5">
                    <StatusBadge variant={getFilingPriorityVariant(filing.priority)}>
                      {filing.priority}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 max-w-[130px]">
                    {filing.assignedStaff ? (
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium text-navy break-words leading-snug">
                          {filing.assignedStaff.fullName}
                        </p>
                        {role === 'STAFF' && (
                          <StatusBadge variant={isMine ? 'teal' : 'neutral'}>
                            {isMine ? 'Assigned to You' : 'Read-Only'}
                          </StatusBadge>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="text-xs text-slate-400">Unassigned</span>
                        {role === 'STAFF' && (
                          <div>
                            <StatusBadge variant="neutral">Read-Only</StatusBadge>
                          </div>
                        )}
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                    {formatUtcDateDDMMMYYYY(filing.internalDueDate)}
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 whitespace-nowrap text-xs font-medium text-navy tabular-nums">
                    {formatUtcDateDDMMMYYYY(filing.statutoryDueDate)}
                  </TableCell>

                  <TableCell className="px-2.5 py-2.5 text-right whitespace-nowrap">
                    <Button asChild variant="outline" size="sm" className="px-2.5">
                      <Link to={`${basePath}/filings/${filing.id}`}>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        View Details
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-500">
        <span>
          Showing page <strong className="text-navy">{page}</strong> of{' '}
          <strong className="text-navy">{totalPages}</strong> ({total} matching filing{total === 1 ? '' : 's'})
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
