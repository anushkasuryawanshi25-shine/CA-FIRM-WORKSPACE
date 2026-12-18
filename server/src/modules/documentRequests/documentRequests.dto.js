import { getTodayUtcMidnight } from '../filings/filings.period.js';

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
  'REQUEST_ITEM_ADDED',
  'REQUEST_ITEM_UPDATED',
  'REQUEST_ITEM_REMOVED',
  'REQUEST_ITEMS_REORDERED',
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
  if (req.status !== 'OPEN') {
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
  { actorRole, actorStaffProfileId = null }
) {
  const responsibilityState = resolveRequestResponsibilityState(req);
  const exceptional = computeExceptionalCancelInfo(req, responsibilityState);
  const isOpen = req.status === 'OPEN';
  const clientStatus = req.client?.status;
  const filingStatus = req.filing?.status || null;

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
    const canReassign = Boolean(isOpen && isGeneral && isClientActive && responsibilityState.hasAnyEligibleClientStaff);
    const canSyncToFilingAssignee = Boolean(
      isOpen &&
        !isGeneral &&
        isClientActive &&
        req.filing?.assignedStaffId &&
        (req.assignedStaffId || null) !== req.filing.assignedStaffId &&
        responsibilityState.filingAssigneeIsEligible
    );

    return {
      canEditMetadata: false,
      canManageItems: false,
      canCancel: exceptional.eligible,
      canReassign,
      canSyncToFilingAssignee,
      reassignGuidance: !isOpen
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
        'Administrators monitor firm-wide requests and reassign responsibility without performing routine request edits or verifications.',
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

    const canMutate = Boolean(isOpen && isResponsible && parentAllowsStaffEdit);
    let readOnlyReason = null;
    if (!isOpen) {
      readOnlyReason = `This request is ${req.status.toLowerCase()} and can no longer be edited.`;
    } else if (clientStatus === 'INACTIVE') {
      readOnlyReason = 'Client profile is inactive.';
    } else if (req.filingId && filingStatus && !STAFF_EDITABLE_FILING_STATES.has(filingStatus)) {
      readOnlyReason = `Parent filing is in ${filingStatus.replace(/_/g, ' ')} state.`;
    } else if (req.filingId && !req.filing?.assignedStaffId) {
      readOnlyReason = 'Parent filing currently has no assigned staff member.';
    } else if (!isResponsible) {
      readOnlyReason = 'Only the currently assigned responsible staff member can modify this request.';
    }

    return {
      canEditMetadata: canMutate,
      canManageItems: canMutate,
      canCancel: canMutate,
      canReassign: false,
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

export function formatRequestItemForActor(item, actorRole, requestDueDate = null, requestStatus = 'OPEN', todayUtc = getTodayUtcMidnight()) {
  const effectiveDue = item.dueDate || requestDueDate || null;
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(requestStatus);
  const isOverdue = Boolean(
    isNonTerminal && item.status !== 'ACCEPTED' && effectiveDue && new Date(effectiveDue).getTime() < todayUtc.getTime()
  );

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
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };

  if (actorRole === 'CLIENT') {
    return base;
  }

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
  };
}

export function formatDocumentRequestForActor(req, { actorRole, actorStaffProfileId = null, todayUtc = getTodayUtcMidnight() }) {
  const items = Array.isArray(req.items) ? req.items : [];
  const itemsSummary = computeItemsSummary(items, req.status, req.dueDate, todayUtc);
  const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(req.status);
  const isOverdue = Boolean(
    isNonTerminal && req.dueDate && new Date(req.dueDate).getTime() < todayUtc.getTime()
  );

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
    items: items.map((item) => formatRequestItemForActor(item, actorRole, req.dueDate, req.status, todayUtc)),
  };

  if (actorRole === 'CLIENT') {
    return base;
  }

  const responsibilityState = resolveRequestResponsibilityState(req);
  const permissions = computeDocumentRequestPermissions(req, { actorRole, actorStaffProfileId });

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
