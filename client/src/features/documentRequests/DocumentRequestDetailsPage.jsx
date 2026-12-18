import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  FileCheck2,
  History,
  Info,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  addRequestItemRequest,
  cancelDocumentRequestRequest,
  completeDocumentRequestRequest,
  documentRequestKeys,
  fetchDocumentRequestByIdRequest,
  fetchDocumentRequestHistoryRequest,
  reassignDocumentRequestRequest,
  removeRequestItemRequest,
  reorderRequestItemsRequest,
  updateDocumentRequestMetadataRequest,
  updateRequestItemRequest,
} from '@/api/documentRequests.api';
import {
  downloadAuthorizedDocumentRequest,
  reviewRequestItemDocumentRequest,
  uploadRequestItemDocumentRequest,
} from '@/api/documents.api';
import { invalidateDocumentLifecycleQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { CollectionProgress } from '@/features/documents/CollectionProgress';
import { CompleteCollectionDialog } from '@/features/documents/CompleteCollectionDialog';
import { DocumentReviewDialog } from '@/features/documents/DocumentReviewDialog';
import { DocumentVersionHistoryDialog } from '@/features/documents/DocumentVersionHistoryDialog';
import { ItemUploadDialog } from '@/features/documents/ItemUploadDialog';
import { formatFileSize } from '@/features/documents/documentConstants';
import { EditDocumentRequestDialog } from './EditDocumentRequestDialog';
import { RequestItemFormDialog } from './RequestItemFormDialog';
import { CancelDocumentRequestDialog } from './CancelDocumentRequestDialog';
import { ReassignDocumentRequestDialog } from './ReassignDocumentRequestDialog';
import { DocumentRequestActivityTimeline } from './DocumentRequestActivityTimeline';
import {
  ASSIGNMENT_RECOVERY_REASON_LABELS,
  DOCUMENT_REQUEST_STATUS_BADGE,
  formatDocumentRequestStatus,
  formatRequestItemStatus,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  REQUEST_ITEM_STATUS_BADGE,
  REQUEST_TYPE_LABELS,
} from './documentRequestConstants';

export function DocumentRequestDetailsPage() {
  const { requestId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const role = user?.role || 'STAFF';
  const isAdmin = role === 'ADMIN';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const basePath = isAdmin ? '/admin/document-requests' : '/staff/document-requests';
  const clientBasePath = isAdmin ? '/admin/clients' : '/staff/clients';
  const filingBasePath = isAdmin ? '/admin/filings' : '/staff/filings';

  const [editOpen, setEditOpen] = useState(false);
  const [itemDialogState, setItemDialogState] = useState({ open: false, item: null });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [uploadTargetItem, setUploadTargetItem] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [reviewTargetItem, setReviewTargetItem] = useState(null);
  const [historyDocument, setHistoryDocument] = useState(null);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [downloadingDocId, setDownloadingDocId] = useState(null);

  const detailQuery = useQuery({
    queryKey: documentRequestKeys.detail(requestId, actorScope),
    queryFn: ({ signal }) => fetchDocumentRequestByIdRequest(requestId, { signal }),
    enabled: Boolean(requestId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const historyQuery = useQuery({
    queryKey: documentRequestKeys.history(requestId, actorScope),
    queryFn: ({ signal }) => fetchDocumentRequestHistoryRequest(requestId, { signal }),
    enabled: Boolean(requestId) && Boolean(detailQuery.data),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const req = detailQuery.data;

  const invalidateAll = async (updated) => {
    await invalidateDocumentLifecycleQueries(queryClient, {
      requestId: updated?.id || requestId,
      clientId: updated?.clientId || req?.clientId,
      filingId: updated?.filingId || req?.filingId,
    });
  };

  const editMutation = useMutation({
    mutationFn: (payload) => updateDocumentRequestMetadataRequest(req.id, payload),
    onSuccess: async (updated) => {
      toast.success('Document request updated');
      setEditOpen(false);
      await invalidateAll(updated);
    },
  });

  const addItemMutation = useMutation({
    mutationFn: (payload) => addRequestItemRequest(req.id, payload),
    onSuccess: async (updated) => {
      toast.success('Requirement added');
      setItemDialogState({ open: false, item: null });
      await invalidateAll(updated);
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: ({ itemId, payload }) => updateRequestItemRequest(req.id, itemId, payload),
    onSuccess: async (updated) => {
      toast.success('Requirement updated');
      setItemDialogState({ open: false, item: null });
      await invalidateAll(updated);
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: ({ itemId }) => removeRequestItemRequest(req.id, itemId, req.updatedAt),
    onSuccess: async (updated) => {
      toast.success('Requirement removed');
      await invalidateAll(updated);
    },
    onError: (err) => {
      toast.error(err?.message || 'Unable to remove requirement');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (itemIds) =>
      reorderRequestItemsRequest(req.id, {
        expectedUpdatedAt: req.updatedAt,
        itemIds,
      }),
    onSuccess: async (updated) => {
      toast.success('Requirements reordered');
      await invalidateAll(updated);
    },
    onError: (err) => {
      toast.error(err?.message || 'Unable to reorder requirements');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (payload) => cancelDocumentRequestRequest(req.id, payload),
    onSuccess: async (updated) => {
      toast.success('Document request cancelled');
      setCancelOpen(false);
      await invalidateAll(updated);
    },
  });

  const reassignMutation = useMutation({
    mutationFn: (payload) => reassignDocumentRequestRequest(req.id, payload),
    onSuccess: async (updated) => {
      toast.success('Responsibility reassigned');
      setReassignOpen(false);
      await invalidateAll(updated);
    },
    onError: (err) => {
      toast.error(err?.message || 'Unable to reassign responsibility');
    },
  });

  const uploadMutation = useMutation({
    mutationFn: ({ itemId, formData }) =>
      uploadRequestItemDocumentRequest(itemId, formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success('Offline document uploaded successfully');
      setUploadTargetItem(null);
      setUploadProgress(0);
      await invalidateAll(res?.documentRequest);
    },
    onError: () => {
      setUploadProgress(0);
    },
  });

  const reviewMutation = useMutation({
    mutationFn: ({ itemId, payload }) => reviewRequestItemDocumentRequest(itemId, payload),
    onSuccess: async (res) => {
      toast.success('Verification decision recorded');
      setReviewTargetItem(null);
      await invalidateAll(res?.documentRequest);
    },
  });

  const completeMutation = useMutation({
    mutationFn: (payload) => completeDocumentRequestRequest(req.id, payload),
    onSuccess: async (updated) => {
      toast.success('Document collection completed');
      setCompleteOpen(false);
      await invalidateAll(updated);
    },
  });

  const handleDownloadCurrent = async (item) => {
    if (!item?.document?.id || !item.currentVersion) return;
    setDownloadingDocId(item.document.id);
    try {
      await downloadAuthorizedDocumentRequest(item.document.id, {
        versionId: item.currentVersion.id,
        fallbackFileName: item.currentVersion.originalFileName,
      });
      toast.success(`Downloaded ${item.currentVersion.originalFileName}`);
    } catch (err) {
      toast.error(err?.message || 'Unable to download document');
    } finally {
      setDownloadingDocId(null);
    }
  };

  if (detailQuery.isLoading) {
    return <LoadingState rows={6} />;
  }

  if (detailQuery.isError || !req) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={basePath}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Document Requests
          </Link>
        </Button>
        <ErrorState
          title="Unable to load document request"
          message={detailQuery.error?.message || 'Document request record was not found or access was denied.'}
          onRetry={() => detailQuery.refetch()}
        />
      </div>
    );
  }

  const perms = req.permissions || {};
  const items = req.items || [];
  const mandatoryCount = items.filter((i) => i.isMandatory).length;

  const handleMoveItem = (index, direction) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    const ids = items.map((i) => i.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    reorderMutation.mutate(ids);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={basePath}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Document Requests
              </Link>
            </Button>
            <StatusBadge variant={DOCUMENT_REQUEST_STATUS_BADGE[req.status] || 'neutral'} dot>
              {formatDocumentRequestStatus(req.status)}
            </StatusBadge>
            <StatusBadge variant="neutral">{REQUEST_TYPE_LABELS[req.requestType]}</StatusBadge>
            {req.isOverdue && <StatusBadge variant="danger">Overdue</StatusBadge>}
            {req.needsAssignmentRecovery && (
              <StatusBadge variant="warning">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Assignment Required
              </StatusBadge>
            )}
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">{req.title}</h1>
          <p className="text-sm text-slate-500">
            Client:{' '}
            <Link to={`${clientBasePath}/${req.client?.id}`} className="font-medium text-primary hover:underline">
              {req.client?.legalName} ({req.client?.clientCode})
            </Link>
            {req.filing && (
              <>
                {' '}
                • Filing:{' '}
                <Link to={`${filingBasePath}/${req.filing.id}`} className="font-medium text-primary hover:underline">
                  {req.filing.service?.code} — {req.filing.periodLabel}
                </Link>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => detailQuery.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {perms.canEditMetadata && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                editMutation.reset();
                setEditOpen(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Request
            </Button>
          )}
          {perms.canReassign && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                reassignMutation.reset();
                setReassignOpen(true);
              }}
            >
              <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
              Reassign Staff
            </Button>
          )}
          {perms.canSyncToFilingAssignee && req.filing?.assignedStaffId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={reassignMutation.isPending}
              onClick={() => {
                reassignMutation.mutate({
                  assignedStaffId: req.filing.assignedStaffId,
                  expectedUpdatedAt: req.updatedAt,
                  reason: 'Sync request responsibility to parent filing assignee',
                });
              }}
            >
              <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
              Sync to Filing Assignee
            </Button>
          )}
          {perms.canCompleteCollection && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                completeMutation.reset();
                setCompleteOpen(true);
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Complete Collection
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={detailQuery.isFetching}
            onClick={() => {
              detailQuery.refetch();
              historyQuery.refetch();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {perms.canCancel && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => {
                cancelMutation.reset();
                setCancelOpen(true);
              }}
            >
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              {perms.exceptionalAdminCancelEligible ? 'Exceptional Cancel' : 'Cancel Request'}
            </Button>
          )}
        </div>
      </div>

      {req.needsAssignmentRecovery && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-md border border-warning/40 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p className="font-semibold">Responsibility Recovery Needed</p>
              <p className="mt-0.5">
                {ASSIGNMENT_RECOVERY_REASON_LABELS[req.assignmentRecoveryReason] ||
                  'Responsible staff assignment requires attention.'}
              </p>
            </div>
          </div>
          {isAdmin && req.filing && (
            <Button asChild variant="outline" size="sm">
              <Link to={`${filingBasePath}/${req.filing.id}`}>Reassign Parent Filing</Link>
            </Button>
          )}
        </div>
      )}

      {!perms.canEditMetadata && perms.readOnlyReason && (
        <div className="flex items-center gap-2 rounded-md border border-line bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          <Info className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>{perms.readOnlyReason}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Request Specifications & Context</CardTitle>
              <CardDescription>
                Client-facing instructions, deadlines, and checklist snapshot provenance.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-navy">
                  <Building2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Client & Parent Context
                </p>
                <p>
                  <span className="text-slate-500">Client:</span>{' '}
                  <strong className="text-navy">{req.client?.legalName}</strong> ({req.client?.status})
                </p>
                <p>
                  <span className="text-slate-500">Filing:</span>{' '}
                  {req.filing ? (
                    <Link
                      to={`${filingBasePath}/${req.filing.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {req.filing.service?.code} • {req.filing.periodLabel} ({req.filing.status})
                    </Link>
                  ) : (
                    <span className="text-navy">Standalone Client Request</span>
                  )}
                </p>
                {req.checklistTemplate && (
                  <p>
                    <span className="text-slate-500">Checklist Origin:</span>{' '}
                    <strong className="text-navy">{req.checklistTemplate.name}</strong>
                  </p>
                )}
              </div>

              <div className="rounded-md border border-line bg-slate-50/70 p-3 space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-navy">
                  <UserCheck className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                  Responsibility & Schedule
                </p>
                <p>
                  <span className="text-slate-500">Responsible Staff:</span>{' '}
                  <strong className="text-navy">
                    {req.assignedStaff?.fullName || 'Unassigned'}
                  </strong>
                  {req.assignedStaff?.designation ? ` (${req.assignedStaff.designation})` : ''}
                </p>
                <p>
                  <span className="text-slate-500">Created By:</span>{' '}
                  <span className="text-navy">{req.createdBy?.fullName}</span>
                </p>
                <p className="tabular-nums">
                  <span className="text-slate-500">Overall Due Date:</span>{' '}
                  <strong className={req.isOverdue ? 'text-danger' : 'text-navy'}>
                    {req.dueDate ? formatUtcDateDDMMMYYYY(req.dueDate) : 'No deadline'}
                  </strong>
                </p>
                {req.cancelledAt && (
                  <p className="tabular-nums text-danger">
                    Cancelled: {formatUtcDateTime(req.cancelledAt)}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-md border border-line bg-surface p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Client-Facing Instructions
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-navy">
                {req.instructions || 'No additional instructions provided.'}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Collection Scope &amp; Progress</CardTitle>
              <CardDescription>Live mandatory acceptance, review queue, and closure status.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <CollectionProgress progress={req.collectionProgress} />
            <div className="flex justify-between py-1.5 border-b border-line tabular-nums">
              <span className="text-slate-500">Total Requirements</span>
              <span className="font-semibold text-navy">{req.itemsSummary?.total ?? 0}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line tabular-nums">
              <span className="text-slate-500">Mandatory / Optional</span>
              <span className="font-semibold text-navy">
                {req.itemsSummary?.mandatory ?? 0} / {req.itemsSummary?.optional ?? 0}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line tabular-nums">
              <span className="text-slate-500">Overdue Items</span>
              <span className="font-semibold text-danger">{req.itemsSummary?.overdue ?? 0}</span>
            </div>

            {req.completedAt && req.closureSummary && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5 text-[11px] text-emerald-950 space-y-1">
                <p className="font-semibold">
                  Completed {formatUtcDateTime(req.completedAt)} ({req.closureSummary.completionMode === 'AUTO' ? 'Automatic' : 'Explicit Staff Closure'})
                </p>
                {req.closureSummary.waivedCount > 0 && (
                  <p>
                    {req.closureSummary.waivedCount} optional item(s) waived without marking Accepted.
                  </p>
                )}
              </div>
            )}

            {isAdmin && req.filing && perms.reassignGuidance === 'REASSIGN_PARENT_FILING' && (
              <div className="rounded-md border border-line bg-slate-50 p-2.5 text-[11px] text-slate-600 space-y-2">
                <p>
                  Filing-specific request ownership automatically follows the parent filing&apos;s assigned staff member.
                </p>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link to={`${filingBasePath}/${req.filing.id}`}>
                    <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Open Parent Filing
                  </Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle>Document Requirements ({items.length})</CardTitle>
            <CardDescription>
              Ordered requirements with accepted file types, max file size limits, and deadlines.
            </CardDescription>
          </div>

          {perms.canManageItems && items.length < 50 && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                addItemMutation.reset();
                setItemDialogState({ open: true, item: null });
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Requirement
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-line rounded-md border border-line">
            {items.map((item, idx) => {
              const cannotRemoveLastOrMandatory =
                items.length <= 1 || (item.isMandatory && mandatoryCount <= 1);

              return (
                <div key={item.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-navy tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-sm text-navy">{item.title}</span>
                      <StatusBadge variant={item.isMandatory ? 'primary' : 'neutral'}>
                        {item.isMandatory ? 'Mandatory' : 'Optional'}
                      </StatusBadge>
                      <StatusBadge variant={REQUEST_ITEM_STATUS_BADGE[item.status] || 'neutral'}>
                        {formatRequestItemStatus(item.status)}
                      </StatusBadge>
                      {item.isOverdue && <StatusBadge variant="danger">Overdue</StatusBadge>}
                      {item.checklistItemId && (
                        <StatusBadge variant="teal">Checklist Origin</StatusBadge>
                      )}
                    </div>

                    {item.description && (
                      <p className="text-xs text-slate-600">{item.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        Allowed: <strong className="font-mono uppercase text-navy">{item.acceptedFormats}</strong>
                      </span>
                      <span>
                        Max size: <strong className="text-navy">{item.maxFileSizeMb} MB</strong>
                      </span>
                      <span>
                        Item Due:{' '}
                        <strong className={item.isOverdue ? 'text-danger' : 'text-navy'}>
                          {item.dueDate
                            ? formatUtcDateDDMMMYYYY(item.dueDate)
                            : req.dueDate
                              ? `Inherits ${formatUtcDateDDMMMYYYY(req.dueDate)}`
                              : 'No deadline'}
                        </strong>
                      </span>
                    </div>

                    {item.latestRejectionReason && (
                      <div className="rounded-md border border-danger/30 bg-red-50 px-2.5 py-1.5 text-xs text-danger">
                        <strong>Correction Instructions:</strong> {item.latestRejectionReason}
                      </div>
                    )}

                    {item.currentVersion && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-600">
                        <span>
                          Latest file:{' '}
                          <strong className="text-navy">{item.currentVersion.originalFileName}</strong> (v
                          {item.currentVersion.versionNumber}, {formatFileSize(item.currentVersion.fileSizeBytes)})
                        </span>
                        {item.currentVersion.isDuplicateHash && (
                          <StatusBadge variant="warning">Duplicate Hash</StatusBadge>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {item.document && item.currentVersion && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          loading={downloadingDocId === item.document.id}
                          onClick={() => handleDownloadCurrent(item)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setHistoryDocument(item.document)}
                        >
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                          Versions ({item.versionsCount})
                        </Button>
                      </>
                    )}

                    {item.canStaffUploadOffline && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          uploadMutation.reset();
                          setUploadTargetItem(item);
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.status === 'CORRECTION_REQUIRED' ? 'Offline Resubmit' : 'Upload Offline'}
                      </Button>
                    )}

                    {item.canStaffReview && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          reviewMutation.reset();
                          setReviewTargetItem(item);
                        }}
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Review
                      </Button>
                    )}

                    {perms.canManageItems && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === 0 || reorderMutation.isPending}
                          onClick={() => handleMoveItem(idx, -1)}
                          aria-label={`Move ${item.title} up`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === items.length - 1 || reorderMutation.isPending}
                          onClick={() => handleMoveItem(idx, 1)}
                          aria-label={`Move ${item.title} down`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        {item.canEditDueDate && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              updateItemMutation.reset();
                              setItemDialogState({ open: true, item });
                            }}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                        )}
                        {item.canRemove && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={cannotRemoveLastOrMandatory || removeItemMutation.isPending}
                            title={
                              cannotRemoveLastOrMandatory
                                ? 'Request must retain at least 1 item and 1 mandatory item'
                                : 'Remove requirement'
                            }
                            onClick={() => removeItemMutation.mutate({ itemId: item.id })}
                            aria-label={`Remove ${item.title}`}
                            className="text-danger hover:text-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" aria-hidden="true" />
              Request Activity & Audit History
            </CardTitle>
            <CardDescription>
              Transactional audit records across request lifecycle, requirement updates, and ownership transfers.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {historyQuery.isLoading ? (
            <LoadingState rows={3} />
          ) : historyQuery.isError ? (
            <ErrorState
              title="Unable to load audit history"
              message={historyQuery.error?.message}
              onRetry={() => historyQuery.refetch()}
            />
          ) : (
            <DocumentRequestActivityTimeline history={historyQuery.data?.history || []} />
          )}
        </CardContent>
      </Card>

      {perms.canEditMetadata && (
        <EditDocumentRequestDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          documentRequest={req}
          onSubmit={(payload) => editMutation.mutateAsync(payload)}
          onRefreshLatest={() => detailQuery.refetch()}
          isSubmitting={editMutation.isPending}
          serverError={editMutation.error}
        />
      )}

      {perms.canManageItems && (
        <RequestItemFormDialog
          open={itemDialogState.open}
          onOpenChange={(open) => setItemDialogState((prev) => ({ ...prev, open }))}
          item={itemDialogState.item}
          requestDueDate={req.dueDate}
          expectedUpdatedAt={req.updatedAt}
          onSubmit={(payload) =>
            itemDialogState.item
              ? updateItemMutation.mutateAsync({ itemId: itemDialogState.item.id, payload })
              : addItemMutation.mutateAsync(payload)
          }
          onRefreshLatest={() => detailQuery.refetch()}
          isSubmitting={addItemMutation.isPending || updateItemMutation.isPending}
          serverError={itemDialogState.item ? updateItemMutation.error : addItemMutation.error}
        />
      )}

      {perms.canCancel && (
        <CancelDocumentRequestDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          documentRequest={req}
          isAdminExceptional={Boolean(isAdmin && perms.exceptionalAdminCancelEligible)}
          onSubmit={(payload) => cancelMutation.mutateAsync(payload)}
          onRefreshLatest={() => detailQuery.refetch()}
          isSubmitting={cancelMutation.isPending}
          serverError={cancelMutation.error}
        />
      )}

      {isAdmin && perms.canReassign && (
        <ReassignDocumentRequestDialog
          open={reassignOpen}
          onOpenChange={setReassignOpen}
          documentRequest={req}
          onSubmit={(payload) => reassignMutation.mutateAsync(payload)}
          onRefreshLatest={() => detailQuery.refetch()}
          isSubmitting={reassignMutation.isPending}
          serverError={reassignMutation.error}
        />
      )}

      <ItemUploadDialog
        open={Boolean(uploadTargetItem)}
        onOpenChange={(open) => !open && setUploadTargetItem(null)}
        item={uploadTargetItem}
        isStaffOffline
        onUpload={(itemId, formData) => uploadMutation.mutateAsync({ itemId, formData })}
        isSubmitting={uploadMutation.isPending}
        uploadProgress={uploadProgress}
        serverError={uploadMutation.error}
      />

      <DocumentReviewDialog
        open={Boolean(reviewTargetItem)}
        onOpenChange={(open) => !open && setReviewTargetItem(null)}
        item={reviewTargetItem}
        onSubmitReview={(itemId, payload) => reviewMutation.mutateAsync({ itemId, payload })}
        onRefreshLatest={() => detailQuery.refetch()}
        isSubmitting={reviewMutation.isPending}
        serverError={reviewMutation.error}
      />

      <DocumentVersionHistoryDialog
        open={Boolean(historyDocument)}
        onOpenChange={(open) => !open && setHistoryDocument(null)}
        document={historyDocument}
        role={role}
      />

      <CompleteCollectionDialog
        open={completeOpen}
        onOpenChange={setCompleteOpen}
        documentRequest={req}
        onComplete={(payload) => completeMutation.mutateAsync(payload)}
        onRefreshLatest={() => detailQuery.refetch()}
        isSubmitting={completeMutation.isPending}
        serverError={completeMutation.error}
      />
    </div>
  );
}
