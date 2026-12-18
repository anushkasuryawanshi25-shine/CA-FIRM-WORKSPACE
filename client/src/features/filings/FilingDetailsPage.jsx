import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckSquare,
  Edit3,
  FileCheck2,
  History,
  Info,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchFilingByIdRequest,
  filingKeys,
  invalidateFilingQueries,
  transitionFilingRequest,
  updateFilingMetadataRequest,
} from '@/api/filings.api';
import { invalidateTaskQueries } from '@/api/tasks.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { FilingStatusTimeline } from './FilingStatusTimeline';
import { EditFilingMetadataDialog } from './EditFilingMetadataDialog';
import { FilingTransitionDialog } from './FilingTransitionDialog';
import { FilingTasksSection } from './FilingTasksSection';
import { FilingTaskAdvisory } from './FilingTaskAdvisory';
import { FilingDocumentRequestsSection } from '../documentRequests/FilingDocumentRequestsSection';
import { FilingDocumentsSection } from '../documents/FilingDocumentsSection';
import {
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  getFilingPriorityVariant,
  getFilingStatusVariant,
  getMetadataEditCapabilities,
} from './filingConstants';

export function FilingDetailsPage() {
  const { filingId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const role = user?.role || 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const isAdmin = role === 'ADMIN';
  const basePath = isAdmin ? '/admin' : '/staff';

  const [editOpen, setEditOpen] = useState(false);
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [activeTransition, setActiveTransition] = useState(null);
  const [transitionError, setTransitionError] = useState(null);
  const [transitioning, setTransitioning] = useState(false);

  const filingQuery = useQuery({
    queryKey: filingKeys.detail(filingId, actorScope),
    queryFn: ({ signal }) => fetchFilingByIdRequest(filingId, { signal }),
    enabled: Boolean(filingId),
  });

  const filing = filingQuery.data;
  const editCapabilities = useMemo(
    () => getMetadataEditCapabilities(filing, role, user?.id, user?.staffProfile?.id),
    [filing, role, user?.id, user?.staffProfile?.id]
  );

  const availableTransitions = Array.isArray(filing?.availableTransitions)
    ? filing.availableTransitions
    : [];

  const blockedReasons = useMemo(
    () => availableTransitions.filter((t) => !t.canExecuteNow && t.blockedReason),
    [availableTransitions]
  );

  const handleSaveMetadata = async (payload) => {
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await updateFilingMetadataRequest(filing.id, payload);
      toast.success('Filing metadata updated');
      setEditOpen(false);
      await Promise.all([
        invalidateFilingQueries(queryClient, { filingId: updated.id, clientId: updated.clientId }),
        invalidateTaskQueries(queryClient, { filingId: updated.id, clientId: updated.clientId }),
      ]);
    } catch (err) {
      setEditError(err);
      toast.error(err?.message || 'Unable to update filing metadata');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExecuteTransition = async (payload) => {
    setTransitioning(true);
    setTransitionError(null);
    try {
      const res = await transitionFilingRequest(filing.id, payload);
      toast.success(`Filing transitioned to ${formatFilingStatusLabel(res.filing.status)}`);
      const clearedStaff = res.historyEntry?.metadata?.clearedAssignedStaffId;
      const clearedReviewer = res.historyEntry?.metadata?.clearedReviewerAdminId;
      if (clearedStaff || clearedReviewer) {
        const parts = [];
        if (clearedStaff) parts.push('ineligible assigned staff');
        if (clearedReviewer) parts.push('ineligible reviewer Admin');
        toast.warning(
          `Filing reopened, and retained ${parts.join(' and ')} ${parts.length > 1 ? 'were' : 'was'} automatically cleared. Please reassign before advancing workflow.`
        );
      }
      setActiveTransition(null);
      await Promise.all([
        invalidateFilingQueries(queryClient, {
          filingId: res.filing.id,
          clientId: res.filing.clientId,
        }),
        invalidateTaskQueries(queryClient, {
          filingId: res.filing.id,
          clientId: res.filing.clientId,
        }),
      ]);
    } catch (err) {
      setTransitionError(err);
      toast.error(err?.message || 'Transition failed');
    } finally {
      setTransitioning(false);
    }
  };

  const handleRefreshFromServer = async () => {
    const res = await filingQuery.refetch();
    setEditError(null);
    setTransitionError(null);
    return res.data;
  };

  if (filingQuery.isLoading) {
    return <LoadingState rows={6} />;
  }

  if (filingQuery.isError || !filing) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={`${basePath}/filings`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Filings
          </Link>
        </Button>
        <ErrorState
          title="Unable to load filing"
          message={filingQuery.error?.message || 'Filing record was not found or access is denied.'}
          onRetry={() => filingQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={`${basePath}/filings`}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Filings
              </Link>
            </Button>
            <StatusBadge variant={getFilingStatusVariant(filing.status)} dot>
              {formatFilingStatusLabel(filing.status)}
            </StatusBadge>
            <StatusBadge variant={getFilingPriorityVariant(filing.priority)}>
              Priority: {filing.priority}
            </StatusBadge>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-navy break-words">
            {filing.service?.name} — {filing.periodLabel}
          </h1>
          <p className="text-sm text-slate-500 break-words">
            <Link
              to={`${basePath}/clients/${filing.clientId}`}
              className="font-semibold text-primary hover:underline"
            >
              {filing.client?.legalName} ({filing.client?.clientCode})
            </Link>
            {' • '}
            <span className="font-mono">{filing.service?.code}</span>
            {' • '}
            Period Key: <span className="font-mono font-medium text-navy">{filing.filingPeriodKey}</span>
            {filing.financialYear ? ` • ${filing.financialYear}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRefreshFromServer}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {editCapabilities.canEdit && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditError(null);
                setEditOpen(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              {editCapabilities.notesOnly ? 'Edit Internal Notes' : 'Edit Metadata'}
            </Button>
          )}
        </div>
      </div>

      {/* Hold or Permission Context Banner */}
      {filing.status === 'ON_HOLD' && filing.previousActiveStatus && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-warning-soft/50 px-4 py-3 text-xs text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <div>
            <p className="font-semibold text-navy">
              Filing is currently ON HOLD (previous active stage: {formatFilingStatusLabel(filing.previousActiveStatus)})
            </p>
            <p className="mt-0.5 text-slate-600">
              Resuming returns the filing strictly to {formatFilingStatusLabel(filing.previousActiveStatus)}.
            </p>
          </div>
        </div>
      )}

      {!editCapabilities.canEdit && editCapabilities.reason && (
        <div className="rounded-lg border border-line bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          {editCapabilities.reason}
        </div>
      )}

      {/* Main Grid: Metadata Overview + Workflow Transitions */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 min-w-0">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
                Filing Details &amp; Compliance References
              </CardTitle>
              <CardDescription>
                Authoritative record state, assignment attribution, deadlines, and notes.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Client &amp; Service</p>
                <p className="font-semibold text-navy">
                  <Link to={`${basePath}/clients/${filing.clientId}`} className="hover:text-primary hover:underline">
                    {filing.client?.legalName}
                  </Link>
                </p>
                <p className="text-slate-600">
                  Service:{' '}
                  <Link
                    to={`${basePath}/services/${filing.serviceId}/enrollments`}
                    className="font-medium text-primary hover:underline"
                  >
                    {filing.service?.code} — {filing.service?.name}
                  </Link>
                </p>
                <p className="text-slate-500">
                  Category: {filing.service?.category} • Requires Receipt: {filing.service?.requiresReceiptFile ? 'Yes' : 'No'}
                </p>
              </div>

              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Checklist Reference</p>
                {filing.checklistTemplate ? (
                  <>
                    <p className="font-semibold text-navy">
                      <Link
                        to={`${basePath}/checklists/${filing.checklistTemplate.id}`}
                        className="text-primary hover:underline"
                      >
                        {filing.checklistTemplate.name}
                      </Link>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Reference template inherited from enrollment (manual document readiness is tracked in workflow confirmations).
                    </p>
                  </>
                ) : (
                  <p className="text-slate-500">No checklist template linked on enrollment.</p>
                )}
              </div>

              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Deadlines &amp; Milestones
                </p>
                <p className="text-slate-600">
                  Internal Due: <strong className="text-navy">{formatUtcDateDDMMMYYYY(filing.internalDueDate)}</strong>
                </p>
                <p className="text-slate-600">
                  Statutory Due: <strong className="text-navy">{formatUtcDateDDMMMYYYY(filing.statutoryDueDate)}</strong>
                </p>
                {filing.filedAt && (
                  <p className="text-success font-medium">
                    Actual External Filing Date: {formatUtcDateDDMMMYYYY(filing.filedAt)}
                  </p>
                )}
                {filing.completedAt && (
                  <p className="text-navy">Completed At: {formatUtcDateTime(filing.completedAt)}</p>
                )}
                {filing.cancelledAt && (
                  <p className="text-danger">Cancelled At: {formatUtcDateTime(filing.cancelledAt)}</p>
                )}
              </div>

              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Responsibility &amp; Reviewer
                </p>
                <p className="text-slate-600">
                  Assigned Staff:{' '}
                  <strong className="text-navy">
                    {filing.assignedStaff ? `${filing.assignedStaff.fullName} (${filing.assignedStaff.designation})` : 'Unassigned'}
                  </strong>
                </p>
                <p className="text-slate-600">
                  Designated Reviewer:{' '}
                  <strong className="text-navy">
                    {filing.reviewerAdmin ? filing.reviewerAdmin.fullName : 'Not assigned yet'}
                  </strong>
                </p>
                <p className="text-slate-500">
                  Created by {filing.createdBy?.fullName || '—'} on {formatUtcDateTime(filing.createdAt)}
                </p>
                <p className="text-slate-500">Last Updated: {formatUtcDateTime(filing.updatedAt)}</p>
              </div>
            </div>

            <div className="rounded-md border border-line bg-surface p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Internal Notes</p>
              <p className="mt-1 whitespace-pre-wrap text-navy">
                {filing.notes || 'No internal notes recorded.'}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Backend-Driven Available Workflow Actions */}
        <Card className="min-w-0">
          <CardHeader>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                Workflow Actions
              </CardTitle>
              <CardDescription>
                Server-authorized transitions from {formatFilingStatusLabel(filing.status)}.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <FilingTaskAdvisory filingId={filing.id} actorScope={actorScope} variant="detail" />

            {availableTransitions.length === 0 ? (
              <p className="rounded-md border border-dashed border-line p-3 text-xs text-slate-500">
                {filing.status === 'COMPLETED'
                  ? 'This filing is COMPLETED (terminal stage). No further status transitions are available.'
                  : 'No workflow transitions are authorized for your account in the current filing state.'}
              </p>
            ) : (
              <div className="space-y-2">
                {availableTransitions.map((action) => (
                  <div key={`${action.toStatus}-${action.actionType}`} className="min-w-0 space-y-1">
                    <Button
                      variant={
                        action.toStatus === 'CANCELLED'
                          ? 'danger'
                          : action.toStatus === 'READY_TO_FILE' || action.toStatus === 'FILED' || action.toStatus === 'COMPLETED'
                            ? 'primary'
                            : 'outline'
                      }
                      className="h-auto min-h-9 w-full flex-col items-start justify-start gap-0.5 whitespace-normal px-3 py-2 text-left"
                      disabled={!action.canExecuteNow}
                      onClick={() => {
                        setTransitionError(null);
                        setActiveTransition(action);
                      }}
                    >
                      <span className="w-full break-words font-medium leading-snug">{action.label}</span>
                      <span className="text-[11px] font-normal opacity-80">
                        → {formatFilingStatusLabel(action.toStatus)}
                      </span>
                    </Button>
                  </div>
                ))}

                {blockedReasons.length > 0 && (
                  <div className="mt-3 space-y-1.5 rounded-md border border-amber-200 bg-warning-soft/50 p-2.5 text-xs text-slate-700">
                    <div className="flex items-center gap-1.5 font-semibold text-navy">
                      <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                      <span>Prerequisites required for disabled actions:</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-[11px]">
                      {blockedReasons.map((b) => (
                        <li key={b.toStatus}>
                          <strong>{b.label}:</strong> {b.blockedReason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filing Tasks & Work Progress */}
      <FilingTasksSection filing={filing} role={role} actorScope={actorScope} />

      {/* Filing Document Requests & Requirements (Phase 4A) */}
      <FilingDocumentRequestsSection filing={filing} role={role} actorScope={actorScope} />

      {/* Filing Documents Vault Section (Phase 4BCD) */}
      <FilingDocumentsSection filing={filing} role={role} actorScope={actorScope} />

      {/* Status History Timeline */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Filing Status History
            </CardTitle>
            <CardDescription>
              Immutable chronological log of filing status transitions, reasons, and manual confirmations.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <FilingStatusTimeline
            history={filing.statusHistory || []}
            designatedReviewerId={filing.reviewerAdminId}
          />
        </CardContent>
      </Card>

      {/* Dialogs */}
      <EditFilingMetadataDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        filing={filing}
        role={role}
        actorUserId={user?.id}
        actorStaffProfileId={user?.staffProfile?.id}
        onSubmitMetadata={handleSaveMetadata}
        onRefreshFiling={handleRefreshFromServer}
        submitting={savingEdit}
        serverError={editError}
      />

      <FilingTransitionDialog
        open={Boolean(activeTransition)}
        onOpenChange={(open) => !open && setActiveTransition(null)}
        filing={filing}
        action={activeTransition}
        onSubmitTransition={handleExecuteTransition}
        onRefreshFiling={handleRefreshFromServer}
        submitting={transitioning}
        serverError={transitionError}
      />
    </div>
  );
}
