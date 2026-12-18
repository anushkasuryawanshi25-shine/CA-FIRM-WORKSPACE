import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import {
  DOCUMENT_REQUEST_STATUS_BADGE,
  formatDocumentRequestStatus,
  formatUtcDateDDMMMYYYY,
} from './documentRequestConstants';

export function DocumentRequestsTableSection({
  requests = [],
  pagination = { page: 1, totalPages: 1, total: 0 },
  isLoading = false,
  isError = false,
  error = null,
  onRetry,
  onPageChange,
  role = 'STAFF',
  actorStaffProfileId = null,
  basePath = '/staff/document-requests',
  clientBasePath = '/staff/clients',
  filingBasePath = '/staff/filings',
  hideClientColumn = false,
  hideFilingColumn = false,
  emptyAction = null,
}) {
  const isClient = role === 'CLIENT';

  if (isLoading && requests.length === 0) {
    return <LoadingState rows={5} />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load document requests"
        message={error?.message || 'An error occurred while retrieving document requests.'}
        onRetry={onRetry}
      />
    );
  }

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No document requests found"
        description={
          isClient
            ? 'No document requests match your selected organization or filters.'
            : 'Create a general or filing-specific document request to define required client files.'
        }
        action={emptyAction}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Request</TableHead>
            {!hideClientColumn && <TableHead>{isClient ? 'Organization' : 'Client'}</TableHead>}
            {!hideFilingColumn && <TableHead>Scope / Filing</TableHead>}
            <TableHead>Requirements</TableHead>
            <TableHead>Status</TableHead>
            {!isClient && <TableHead>Responsible Staff</TableHead>}
            <TableHead>Due Date</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((req) => {
            const isAssignedToActor = Boolean(
              !isClient && actorStaffProfileId && req.assignedStaffId === actorStaffProfileId
            );

            return (
              <TableRow key={req.id}>
                <TableCell className="max-w-[260px]">
                  <Link
                    to={`${basePath}/${req.id}`}
                    className="font-semibold text-navy hover:text-primary hover:underline"
                  >
                    {req.title}
                  </Link>
                  {req.instructions && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{req.instructions}</p>
                  )}
                </TableCell>

                {!hideClientColumn && (
                  <TableCell>
                    {req.client ? (
                      isClient ? (
                        <div>
                          <p className="font-medium text-navy">{req.client.legalName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{req.client.clientCode}</p>
                        </div>
                      ) : (
                        <Link
                          to={`${clientBasePath}/${req.client.id}`}
                          className="group block"
                        >
                          <p className="font-medium text-navy group-hover:text-primary group-hover:underline">
                            {req.client.legalName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{req.client.clientCode}</p>
                        </Link>
                      )
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </TableCell>
                )}

                {!hideFilingColumn && (
                  <TableCell>
                    {req.filing ? (
                      isClient ? (
                        <Link
                          to={`/client/filings/${req.filing.id}`}
                          className="block hover:text-primary"
                        >
                          <p className="font-medium text-navy hover:underline">
                            {req.filing.service?.code} • {req.filing.periodLabel}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{req.filing.filingPeriodKey}</p>
                        </Link>
                      ) : (
                        <Link
                          to={`${filingBasePath}/${req.filing.id}`}
                          className="group block"
                        >
                          <p className="font-medium text-navy group-hover:text-primary group-hover:underline">
                            {req.filing.service?.code} • {req.filing.periodLabel}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{req.filing.filingPeriodKey}</p>
                        </Link>
                      )
                    ) : (
                      <StatusBadge variant="neutral">General Client</StatusBadge>
                    )}
                  </TableCell>
                )}

                <TableCell className="tabular-nums">
                  <p className="font-medium text-navy">
                    {req.itemsSummary?.total ?? 0} item{(req.itemsSummary?.total ?? 0) === 1 ? '' : 's'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {req.itemsSummary?.mandatory ?? 0} mandatory • {req.itemsSummary?.optional ?? 0} optional
                  </p>
                </TableCell>

                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge variant={DOCUMENT_REQUEST_STATUS_BADGE[req.status] || 'neutral'} dot>
                      {formatDocumentRequestStatus(req.status)}
                    </StatusBadge>
                    {!isClient && req.needsAssignmentRecovery && (
                      <StatusBadge variant="warning">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Assignment Required
                      </StatusBadge>
                    )}
                  </div>
                </TableCell>

                {!isClient && (
                  <TableCell>
                    {req.assignedStaff ? (
                      <div>
                        <p className="font-medium text-navy">{req.assignedStaff.fullName}</p>
                        <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                          <span>{req.assignedStaff.designation}</span>
                          {role === 'STAFF' && (
                            <StatusBadge variant={isAssignedToActor ? 'teal' : 'neutral'}>
                              {isAssignedToActor ? 'Yours' : 'Read-Only'}
                            </StatusBadge>
                          )}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-warning">Unassigned</span>
                    )}
                  </TableCell>
                )}

                <TableCell className="tabular-nums">
                  {req.dueDate ? (
                    <div>
                      <p className={req.isOverdue ? 'font-semibold text-danger' : 'font-medium text-navy'}>
                        {formatUtcDateDDMMMYYYY(req.dueDate)}
                      </p>
                      {req.isOverdue && <p className="text-[11px] font-semibold text-danger">Overdue</p>}
                    </div>
                  ) : (
                    <span className="text-slate-400">No deadline</span>
                  )}
                </TableCell>

                <TableCell className="text-right">
                  <Button asChild variant="outline" size="sm">
                    <Link to={`${basePath}/${req.id}`}>View Details</Link>
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-slate-500">
        <p className="tabular-nums">
          Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} matching request
          {pagination.total === 1 ? '' : 's'})
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => onPageChange(pagination.page - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => onPageChange(pagination.page + 1)}
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
