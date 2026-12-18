import { getTodayUtcMidnight } from '../filings/filings.period.js';
import { computeCollectionProgress } from './documentRequests.status.js';
import { formatDocumentForActor } from '../documents/documents.dto.js';

export const NON_TERMINAL_DOCUMENT_REQUEST_STATUSES = ['OPEN', 'PARTIALLY_SUBMITTED', 'UNDER_REVIEW'];
export const TERMINAL_DOCUMENT_REQUEST_STATUSES = ['COMPLETED', 'CANCELLED'];
export const STAFF_EDITABLE_FILING_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
  'ON_HOLD',
]);
export const STAFF_CREATABLE_FILING_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

export const DOCUMENT_REQUEST_HISTORY_AUDIT_ACTIONS = [
  'DOCUMENT_REQUEST_CREATED',
  'DOCUMENT_REQUEST_UPDATED',
  'DOCUMENT_REQUEST_CANCELLED',
  'DOCUMENT_REQUEST_REASSIGNED',
  'DOCUMENT_REQUEST_COMPLETED',
  'REQUEST_ITEM_ADDED',
  'REQUEST_ITEM_UPDATED',
  'REQUEST_ITEM_REMOVED',
  'REQUEST_ITEMS_REORDERED',
  'DOCUMENT_UPLOADED',
  'DOCUMENT_RESUBMITTED',
  'DOCUMENT_UNDER_REVIEW',
  'DOCUMENT_ACCEPTED',
  'DOCUMENT_REJECTED',
];

export const DOCUMENT_REQUEST_INTERNAL_INCLUDE = {
  client: {
    select: {
      id: true,
      clientCode: true,
      legalName: true,
      status: true,
      assignments: {
        where: { isActive: true },
        select: {
          staffProfileId: true,
          assignmentRole: true,
          staffProfile: {
            select: {
              id: true,
              userId: true,
              user: {
                select: {
                  id: true,
                  status: true,
                },
              },
            },
          },
        },
      },
    },
  },
  filing: {
    select: {
      id: true,
      filingPeriodKey: true,
      periodLabel: true,
      financialYear: true,
      status: true,
      assignedStaffId: true,
      statutoryDueDate: true,
      service: {
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
        },
      },
    },
  },
  assignedStaff: {
    select: {
      id: true,
      employeeCode: true,
      designation: true,
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          status: true,
        },
      },
    },
  },
  checklistTemplate: {
    select: {
      id: true,
      name: true,
      serviceId: true,
      isActive: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
  completedBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
  items: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: {
      checklistItem: {
        select: {
          id: true,
          templateId: true,
          title: true,
        },
      },
      documents: {
        include: {
          createdBy: {
            select: { id: true, fullName: true, email: true, role: true },
          },
          versions: {
            orderBy: [{ versionNumber: 'desc' }],
            include: {
              uploadedBy: {
                select: { id: true, fullName: true, email: true, role: true },
              },
              reviews: {
                orderBy: [{ reviewedAt: 'desc' }, { id: 'desc' }],
                include: {
                  reviewer: {
                    select: { id: true, fullName: true, email: true, role: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

export function resolveRequestResponsibilityState(req) {
  const activeAssignments = Array.isArray(req.client?.assignments) ? req.client.assignments : [];
  const activeEligibleAssignments = activeAssignments.filter(
    (a) => a.staffProfile?.user?.status === 'ACTIVE'
  );
  const hasAnyEligibleClientStaff = activeEligibleAssignments.length > 0;
  const activeAssignedIds = new Set(activeEligibleAssignments.map((a) => a.staffProfileId));

  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(req.status);
  const assignedStaffId = req.assignedStaffId || null;
  const assignedUserStatus = req.assignedStaff?.user?.status || null;
  const assignedStillValidOnClient = Boolean(
    assignedStaffId && assignedUserStatus === 'ACTIVE' && activeAssignedIds.has(assignedStaffId)
  );

  let assignmentRecoveryReason = null;
  if (isNonTerminal) {
    if (!assignedStaffId) {
      assignmentRecoveryReason = 'UNASSIGNED';
    } else if (assignedUserStatus !== 'ACTIVE') {
      assignmentRecoveryReason = 'STAFF_INACTIVE';
    } else if (!activeAssignedIds.has(assignedStaffId)) {
      assignmentRecoveryReason = 'STAFF_UNASSIGNED_FROM_CLIENT';
    } else if (req.filingId && (req.filing?.assignedStaffId || null) !== assignedStaffId) {
      assignmentRecoveryReason = 'FILING_STAFF_MISMATCH';
    }
  }

  const filingAssigneeIsEligible = Boolean(
    req.filingId && req.filing?.assignedStaffId && activeAssignedIds.has(req.filing.assignedStaffId)
  );

  return {
    isNonTerminal,
    hasAnyEligibleClientStaff,
    assignedStillValidOnClient,
    filingAssigneeIsEligible,
    needsAssignmentRecovery: Boolean(assignmentRecoveryReason),
    assignmentRecoveryReason,
  };
}

export function computeExceptionalCancelInfo(req, responsibilityState = resolveRequestResponsibilityState(req)) {
  if (!NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(req.status)) {
    return { eligible: false, reasons: [] };
  }

  const reasons = [];
  if (req.client?.status === 'INACTIVE') {
    reasons.push('CLIENT_INACTIVE');
  }
  if (req.filing?.status === 'COMPLETED') {
    reasons.push('PARENT_FILING_COMPLETED');
  }
  if (req.filing?.status === 'CANCELLED') {
    reasons.push('PARENT_FILING_CANCELLED');
  }
  if (
    !responsibilityState.assignedStillValidOnClient &&
    !responsibilityState.hasAnyEligibleClientStaff
  ) {
    reasons.push('NO_ELIGIBLE_RESPONSIBLE_STAFF');
  }

  return {
    eligible: reasons.length > 0,
    reasons,
  };
}

export function computeDocumentRequestPermissions(
  req,
  { actorRole, actorStaffProfileId = null, collectionProgress = null }
) {
  const responsibilityState = resolveRequestResponsibilityState(req);
  const exceptional = computeExceptionalCancelInfo(req, responsibilityState);
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(req.status);
  const isPreReviewEditState = req.status === 'OPEN' || req.status === 'PARTIALLY_SUBMITTED';
  const clientStatus = req.client?.status;
  const filingStatus = req.filing?.status || null;
  const progress = collectionProgress || computeCollectionProgress(req.items || [], req);

  let parentBlockedState = null;
  if (clientStatus === 'INACTIVE') {
    parentBlockedState = 'CLIENT_INACTIVE';
  } else if (filingStatus === 'COMPLETED') {
    parentBlockedState = 'FILING_COMPLETED';
  } else if (filingStatus === 'CANCELLED') {
    parentBlockedState = 'FILING_CANCELLED';
  } else if (filingStatus === 'FILED' || filingStatus === 'UNDER_CA_REVIEW' || filingStatus === 'READY_TO_FILE') {
    parentBlockedState = 'FILING_LOCKED';
  } else if (req.filingId && !req.filing?.assignedStaffId) {
    parentBlockedState = 'FILING_STAFF_UNASSIGNED';
  } else if (filingStatus === 'ON_HOLD') {
    parentBlockedState = 'FILING_ON_HOLD';
  }

  if (actorRole === 'ADMIN') {
    const isGeneral = !req.filingId;
    const isClientActive = clientStatus !== 'INACTIVE';
    const canReassign = Boolean(isNonTerminal && isGeneral && isClientActive && responsibilityState.hasAnyEligibleClientStaff);
    const canSyncToFilingAssignee = Boolean(
      isNonTerminal &&
        !isGeneral &&
        isClientActive &&
        req.filing?.assignedStaffId &&
        (req.assignedStaffId || null) !== req.filing.assignedStaffId &&
        responsibilityState.filingAssigneeIsEligible
    );

    return {
      canEditMetadata: false,
      canManageItems: false,
      canUploadOffline: false,
      canVerifyDocuments: false,
      canCompleteCollection: false,
      canCancel: exceptional.eligible,
      canReassign,
      canSyncToFilingAssignee,
      reassignGuidance: !isNonTerminal
        ? 'REQUEST_TERMINAL'
        : req.filingId
          ? 'REASSIGN_PARENT_FILING'
          : !isClientActive
            ? 'CLIENT_INACTIVE'
            : !responsibilityState.hasAnyEligibleClientStaff
              ? 'NO_ELIGIBLE_CLIENT_STAFF'
              : null,
      exceptionalAdminCancelEligible: exceptional.eligible,
      exceptionalCancelReasons: exceptional.reasons,
      parentBlockedState,
      readOnlyReason:
        'Administrators monitor firm-wide requests and reassign responsibility without performing routine uploads, verifications, or edits.',
    };
  }

  if (actorRole === 'STAFF') {
    const isResponsible = Boolean(
      actorStaffProfileId &&
        req.assignedStaffId === actorStaffProfileId &&
        responsibilityState.assignedStillValidOnClient
    );
    const parentAllowsStaffEdit =
      clientStatus !== 'INACTIVE' &&
      (!req.filingId ||
        (STAFF_EDITABLE_FILING_STATES.has(filingStatus) &&
          req.filing?.assignedStaffId === actorStaffProfileId));
    const parentAllowsDocumentOps =
      clientStatus !== 'INACTIVE' &&
      (!req.filingId ||
        (STAFF_CREATABLE_FILING_STATES.has(filingStatus) &&
          req.filing?.assignedStaffId === actorStaffProfileId));

    const canMutatePreReview = Boolean(isPreReviewEditState && isResponsible && parentAllowsStaffEdit);
    const canCancel = Boolean(isNonTerminal && isResponsible && parentAllowsStaffEdit);
    const canDocumentOps = Boolean(isNonTerminal && isResponsible && parentAllowsDocumentOps);

    let readOnlyReason = null;
    if (!isNonTerminal) {
      readOnlyReason = `This request is ${req.status.toLowerCase()} and can no longer be modified.`;
    } else if (clientStatus === 'INACTIVE') {
      readOnlyReason = 'Client profile is inactive.';
    } else if (req.filingId && filingStatus && !STAFF_EDITABLE_FILING_STATES.has(filingStatus)) {
      readOnlyReason = `Parent filing is in ${filingStatus.replace(/_/g, ' ')} state.`;
    } else if (req.filingId && !req.filing?.assignedStaffId) {
      readOnlyReason = 'Parent filing currently has no assigned staff member.';
    } else if (!isResponsible) {
      readOnlyReason = 'Only the currently assigned responsible staff member can verify or manage this request.';
    } else if (filingStatus === 'ON_HOLD') {
      readOnlyReason = 'Parent filing is ON HOLD; uploads, reviews, and completion are paused.';
    }

    return {
      canEditMetadata: canMutatePreReview,
      canManageItems: canMutatePreReview,
      canUploadOffline: canDocumentOps,
      canVerifyDocuments: canDocumentOps,
      canCompleteCollection: Boolean(canDocumentOps && progress.canExplicitlyComplete),
      canCancel,
      canReassign: false,
      canSyncToFilingAssignee: false,
      reassignGuidance: null,
      exceptionalAdminCancelEligible: false,
      exceptionalCancelReasons: [],
      parentBlockedState,
      readOnlyReason,
    };
  }

  return undefined;
}

export function computeItemsSummary(items = [], requestStatus, requestDueDate, todayUtc = getTodayUtcMidnight()) {
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(requestStatus);
  const summary = {
    total: items.length,
    mandatory: 0,
    optional: 0,
    requested: 0,
    submitted: 0,
    underReview: 0,
    accepted: 0,
    correctionRequired: 0,
    resubmitted: 0,
    overdue: 0,
  };

  for (const item of items) {
    if (item.isMandatory) summary.mandatory += 1;
    else summary.optional += 1;

    switch (item.status) {
      case 'REQUESTED':
        summary.requested += 1;
        break;
      case 'SUBMITTED':
        summary.submitted += 1;
        break;
      case 'UNDER_REVIEW':
        summary.underReview += 1;
        break;
      case 'ACCEPTED':
        summary.accepted += 1;
        break;
      case 'CORRECTION_REQUIRED':
        summary.correctionRequired += 1;
        break;
      case 'RESUBMITTED':
        summary.resubmitted += 1;
        break;
      default:
        break;
    }

    const effectiveDue = item.dueDate || requestDueDate || null;
    if (isNonTerminal && item.status !== 'ACCEPTED' && effectiveDue && new Date(effectiveDue).getTime() < todayUtc.getTime()) {
      summary.overdue += 1;
    }
  }

  return summary;
}

export function formatRequestItemForActor(
  item,
  actorRole,
  requestDueDate = null,
  requestStatus = 'OPEN',
  todayUtc = getTodayUtcMidnight(),
  permissions = null
) {
  const effectiveDue = item.dueDate || requestDueDate || null;
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(requestStatus);
  const isOverdue = Boolean(
    isNonTerminal && item.status !== 'ACCEPTED' && effectiveDue && new Date(effectiveDue).getTime() < todayUtc.getTime()
  );

  const rawDoc = Array.isArray(item.documents) ? item.documents[0] || null : null;
  const formattedDocument = rawDoc
    ? formatDocumentForActor(
        {
          ...rawDoc,
          requestItem: {
            id: item.id,
            documentRequestId: item.documentRequestId,
            title: item.title,
            isMandatory: item.isMandatory,
            status: item.status,
            latestRejectionReason: item.latestRejectionReason,
          },
        },
        { actorRole }
      )
    : null;
  const hasDocuments = Boolean(formattedDocument && (formattedDocument.versionsCount || 0) > 0);
  const isUploadableStatus = item.status === 'REQUESTED' || item.status === 'CORRECTION_REQUIRED';
  const isReviewableStatus =
    item.status === 'SUBMITTED' || item.status === 'RESUBMITTED' || item.status === 'UNDER_REVIEW';

  const base = {
    id: item.id,
    documentRequestId: item.documentRequestId,
    title: item.title,
    description: item.description || null,
    acceptedFormats: item.acceptedFormats,
    maxFileSizeMb: item.maxFileSizeMb,
    dueDate: item.dueDate || null,
    effectiveDueDate: effectiveDue,
    isOverdue,
    isMandatory: Boolean(item.isMandatory),
    sortOrder: item.sortOrder,
    status: item.status,
    latestRejectionReason: item.latestRejectionReason || null,
    hasDocuments,
    document: formattedDocument,
    currentVersion: formattedDocument?.currentVersion || null,
    versionsCount: formattedDocument?.versionsCount || 0,
    canClientUpload: Boolean(actorRole === 'CLIENT' && isNonTerminal && isUploadableStatus),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };

  if (actorRole === 'CLIENT') {
    return base;
  }

  const canManageItems = Boolean(permissions?.canManageItems);
  const canDocumentOps = Boolean(permissions?.canVerifyDocuments);

  return {
    ...base,
    checklistItemId: item.checklistItemId || null,
    checklistItem: item.checklistItem
      ? {
          id: item.checklistItem.id,
          templateId: item.checklistItem.templateId,
          title: item.checklistItem.title,
        }
      : null,
    acceptedAt: item.acceptedAt || null,
    acceptedById: item.acceptedById || null,
    canEditSpecs: Boolean(canManageItems && item.status === 'REQUESTED' && !hasDocuments),
    canEditDueDate: Boolean(canManageItems && item.status !== 'ACCEPTED'),
    canRemove: Boolean(canManageItems && item.status === 'REQUESTED' && !hasDocuments),
    canStaffUploadOffline: Boolean(canDocumentOps && isUploadableStatus),
    canStaffReview: Boolean(canDocumentOps && isReviewableStatus),
  };
}

function formatClosureSummaryForActor(req, actorRole) {
  if (req.status !== 'COMPLETED' || !req.waiverDetails) {
    return null;
  }
  const details = typeof req.waiverDetails === 'object' ? req.waiverDetails : {};
  const waivedItems = Array.isArray(details.waivedItems)
    ? details.waivedItems.map((w) => ({
        requestItemId: w.requestItemId,
        title: w.title,
        statusAtWaiver: w.statusAtWaiver,
        ...(actorRole === 'CLIENT' ? {} : { reason: w.reason || null }),
      }))
    : [];

  const base = {
    completionMode: details.completionMode || 'AUTO',
    completedAt: req.completedAt || details.completedAt || null,
    waivedCount: waivedItems.length,
    waivedItems,
  };

  if (actorRole === 'CLIENT') {
    return {
      ...base,
      closedByLabel: details.completionMode === 'AUTO' ? 'All Requirements Accepted' : 'Firm Compliance Team',
    };
  }

  return {
    ...base,
    note: details.note || null,
    completedById: req.completedById || details.completedById || null,
    completedBy: req.completedBy
      ? {
          id: req.completedBy.id,
          fullName: req.completedBy.fullName,
          email: req.completedBy.email,
          role: req.completedBy.role,
        }
      : null,
  };
}

export function formatDocumentRequestForActor(req, { actorRole, actorStaffProfileId = null, todayUtc = getTodayUtcMidnight() }) {
  const items = Array.isArray(req.items) ? req.items : [];
  const itemsSummary = computeItemsSummary(items, req.status, req.dueDate, todayUtc);
  const collectionProgress = computeCollectionProgress(items, req);
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(req.status);
  const isOverdue = Boolean(
    isNonTerminal && req.dueDate && new Date(req.dueDate).getTime() < todayUtc.getTime()
  );

  const permissions =
    actorRole === 'CLIENT'
      ? undefined
      : computeDocumentRequestPermissions(req, { actorRole, actorStaffProfileId, collectionProgress });
  const closureSummary = formatClosureSummaryForActor(req, actorRole);

  const base = {
    id: req.id,
    clientId: req.clientId,
    filingId: req.filingId || null,
    requestType: req.filingId ? 'FILING_SPECIFIC' : 'CLIENT_GENERAL',
    title: req.title,
    instructions: req.instructions || null,
    dueDate: req.dueDate || null,
    isOverdue,
    status: req.status,
    cancelledAt: req.cancelledAt || null,
    completedAt: req.completedAt || null,
    closureSummary,
    createdAt: req.createdAt,
    updatedAt: req.updatedAt,
    client: req.client
      ? {
          id: req.client.id,
          clientCode: req.client.clientCode,
          legalName: req.client.legalName,
          ...(actorRole === 'CLIENT' ? {} : { status: req.client.status }),
        }
      : null,
    filing: req.filing
      ? {
          id: req.filing.id,
          filingPeriodKey: req.filing.filingPeriodKey,
          periodLabel: req.filing.periodLabel,
          financialYear: req.filing.financialYear,
          status: req.filing.status,
          statutoryDueDate: req.filing.statutoryDueDate,
          service: req.filing.service || null,
        }
      : null,
    itemsSummary,
    collectionProgress,
    items: items.map((item) =>
      formatRequestItemForActor(item, actorRole, req.dueDate, req.status, todayUtc, permissions)
    ),
  };

  if (actorRole === 'CLIENT') {
    return base;
  }

  const responsibilityState = resolveRequestResponsibilityState(req);

  return {
    ...base,
    assignedStaffId: req.assignedStaffId || null,
    assignedStaff: req.assignedStaff
      ? {
          id: req.assignedStaff.id,
          employeeCode: req.assignedStaff.employeeCode || null,
          designation: req.assignedStaff.designation,
          fullName: req.assignedStaff.user?.fullName || null,
          email: req.assignedStaff.user?.email || null,
          userStatus: req.assignedStaff.user?.status || null,
        }
      : null,
    checklistTemplateId: req.checklistTemplateId || null,
    checklistTemplate: req.checklistTemplate || null,
    createdById: req.createdById,
    createdBy: req.createdBy
      ? {
          id: req.createdBy.id,
          fullName: req.createdBy.fullName,
          email: req.createdBy.email,
          role: req.createdBy.role,
        }
      : null,
    completedById: req.completedById || null,
    completedBy: req.completedBy
      ? {
          id: req.completedBy.id,
          fullName: req.completedBy.fullName,
          email: req.completedBy.email,
          role: req.completedBy.role,
        }
      : null,
    needsAssignmentRecovery: responsibilityState.needsAssignmentRecovery,
    assignmentRecoveryReason: responsibilityState.assignmentRecoveryReason,
    permissions,
  };
}

export function formatDocumentRequestHistoryEntry(audit) {
  const details = audit.metadata && typeof audit.metadata === 'object' ? { ...audit.metadata } : {};
  let summary = audit.action.replace(/_/g, ' ');

  switch (audit.action) {
    case 'DOCUMENT_REQUEST_CREATED':
      summary = `Created document request (${details.itemsCount || 0} requirements)`;
      break;
    case 'DOCUMENT_REQUEST_UPDATED':
      summary = `Updated request metadata (${Array.isArray(details.updatedFields) ? details.updatedFields.join(', ') : 'fields'})`;
      break;
    case 'DOCUMENT_REQUEST_CANCELLED':
      summary = `Cancelled document request${details.isExceptionalAdminCancel ? ' (Admin Governance Recovery)' : ''}`;
      break;
    case 'DOCUMENT_REQUEST_REASSIGNED':
      summary = details.transferSource === 'ADMIN_MANUAL_REASSIGNMENT'
        ? 'Reassigned request responsibility'
        : `Automatically transferred responsibility (${details.transferSource || 'FILING_SYNC'})`;
      break;
    case 'REQUEST_ITEM_ADDED':
      summary = `Added requirement "${details.title || 'item'}"`;
      break;
    case 'REQUEST_ITEM_UPDATED':
      summary = `Updated requirement "${details.title || 'item'}"`;
      break;
    case 'REQUEST_ITEM_REMOVED':
      summary = `Removed requirement "${details.removedTitle || details.title || 'item'}"`;
      break;
    case 'REQUEST_ITEMS_REORDERED':
      summary = 'Reordered document requirements';
      break;
    case 'DOCUMENT_REQUEST_COMPLETED':
      summary =
        details.completionMode === 'AUTO'
          ? 'Collection auto-completed (all requirements accepted)'
          : `Completed document collection${Array.isArray(details.waivedItems) && details.waivedItems.length > 0 ? ` (${details.waivedItems.length} optional waived)` : ''}`;
      break;
    case 'DOCUMENT_UPLOADED':
      summary = `Uploaded "${details.originalFileName || 'document'}" (v${details.versionNumber || 1})`;
      break;
    case 'DOCUMENT_RESUBMITTED':
      summary = `Resubmitted corrected "${details.originalFileName || 'document'}" (v${details.versionNumber || 2})`;
      break;
    case 'DOCUMENT_UNDER_REVIEW':
      summary = `Started review of v${details.versionNumber || 1}`;
      break;
    case 'DOCUMENT_ACCEPTED':
      summary = `Accepted document submission (v${details.versionNumber || 1})`;
      break;
    case 'DOCUMENT_REJECTED':
      summary = `Requested corrections for v${details.versionNumber || 1}`;
      break;
    default:
      break;
  }

  return {
    id: audit.id,
    action: audit.action,
    entityType: audit.entityType,
    entityId: audit.entityId,
    summary,
    createdAt: audit.createdAt,
    actor: audit.actor
      ? {
          id: audit.actor.id,
          fullName: audit.actor.fullName,
          email: audit.actor.email,
          role: audit.actor.role,
        }
      : null,
    details,
  };
}
