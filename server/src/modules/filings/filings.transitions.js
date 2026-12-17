import { AppError } from '../../utils/AppError.js';
import { getTodayUtcMidnight } from './filings.period.js';

export const ACTIVE_ASSIGNMENT_REQUIRED_STATES = new Set([
  'IN_PREPARATION',
  'UNDER_CA_REVIEW',
  'READY_TO_FILE',
]);

export const STAFF_RESUMABLE_HOLD_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

export const ADMIN_ONLY_RESUMABLE_HOLD_STATES = new Set([
  'UNDER_CA_REVIEW',
  'READY_TO_FILE',
]);

export const RESUMABLE_HOLD_STATES = new Set([
  ...STAFF_RESUMABLE_HOLD_STATES,
  ...ADMIN_ONLY_RESUMABLE_HOLD_STATES,
]);

export const CONFIRMATION_FIELDS = [
  'confirmDocumentReadiness',
  'confirmPreparationComplete',
  'confirmExternalSubmission',
  'confirmFilingWorkComplete',
];

const RESUME_ACTION_LABELS = {
  CREATED: 'Resume to Created',
  AWAITING_DOCUMENTS: 'Resume to Awaiting Documents',
  READY_FOR_PREPARATION: 'Resume to Ready for Preparation',
  IN_PREPARATION: 'Resume to In Preparation',
  CORRECTION_REQUIRED: 'Resume to Correction Required',
  UNDER_CA_REVIEW: 'Resume to Under CA Review',
  READY_TO_FILE: 'Resume to Ready to File',
};

/**
 * Declarative authoritative filing transition matrix for all fixed transitions.
 * ON_HOLD resume transitions are resolved dynamically from previousActiveStatus via
 * resolveTransitionRule().
 */
export const STATIC_TRANSITION_MATRIX = {
  CREATED: {
    AWAITING_DOCUMENTS: {
      actionType: 'REQUEST_DOCUMENTS_PHASE',
      label: 'Move to Awaiting Documents',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      requiredConfirmationField: null,
      allowsFiledAt: false,
    },
    READY_FOR_PREPARATION: {
      actionType: 'BYPASS_DOCUMENTS_FOR_PREPARATION',
      label: 'Move to Ready for Preparation (No Docs Needed)',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      manualBypassDocumentCollection: true,
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  AWAITING_DOCUMENTS: {
    READY_FOR_PREPARATION: {
      actionType: 'CONFIRM_DOCUMENTS_READY',
      label: 'Confirm Documents Ready',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: 'confirmDocumentReadiness',
      confirmationType: 'MANUAL_DOCUMENT_READINESS',
      allowsFiledAt: false,
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  READY_FOR_PREPARATION: {
    IN_PREPARATION: {
      actionType: 'START_PREPARATION',
      label: 'Start Preparation',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      requiresActiveStaffInvariant: true,
    },
    AWAITING_DOCUMENTS: {
      actionType: 'RETURN_TO_AWAITING_DOCUMENTS',
      label: 'Return to Awaiting Documents',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  IN_PREPARATION: {
    UNDER_CA_REVIEW: {
      actionType: 'SUBMIT_FOR_CA_REVIEW',
      label: 'Submit for CA Review',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: 'confirmPreparationComplete',
      confirmationType: 'MANUAL_PREPARATION_COMPLETE',
      allowsFiledAt: false,
      requiresActiveStaffInvariant: true,
    },
    AWAITING_DOCUMENTS: {
      actionType: 'RETURN_TO_AWAITING_DOCUMENTS',
      label: 'Return to Awaiting Documents',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  UNDER_CA_REVIEW: {
    READY_TO_FILE: {
      actionType: 'CA_APPROVE',
      label: 'Approve (Ready to File)',
      allowedRoles: ['ADMIN'],
      reasonRequired: false,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      requiresActiveStaffInvariant: true,
      reviewOutcome: 'APPROVED',
    },
    CORRECTION_REQUIRED: {
      actionType: 'CA_REQUEST_CORRECTION',
      label: 'Request Corrections',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      reviewOutcome: 'CORRECTION_REQUIRED',
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  CORRECTION_REQUIRED: {
    IN_PREPARATION: {
      actionType: 'RESUME_PREPARATION_FROM_CORRECTION',
      label: 'Rework in Preparation',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      requiresActiveStaffInvariant: true,
    },
    AWAITING_DOCUMENTS: {
      actionType: 'RETURN_TO_AWAITING_DOCUMENTS',
      label: 'Return to Awaiting Documents',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  READY_TO_FILE: {
    FILED: {
      actionType: 'RECORD_EXTERNAL_FILING',
      label: 'Mark as Filed',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: 'confirmExternalSubmission',
      confirmationType: 'MANUAL_EXTERNAL_SUBMISSION',
      allowsFiledAt: true,
      setsFiledAt: true,
    },
    CORRECTION_REQUIRED: {
      actionType: 'CA_REQUEST_CORRECTION',
      label: 'Return for Corrections',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      reviewOutcome: 'CORRECTION_REQUIRED',
    },
    ON_HOLD: {
      actionType: 'HOLD_FILING',
      label: 'Put On Hold',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsHold: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
    },
  },
  FILED: {
    COMPLETED: {
      actionType: 'MARK_COMPLETED',
      label: 'Mark as Completed',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: 'confirmFilingWorkComplete',
      confirmationType: 'MANUAL_FILING_WORK_COMPLETE',
      allowsFiledAt: false,
      requiresExistingFiledAt: true,
      setsCompletedAt: true,
    },
  },
  CANCELLED: {
    CREATED: {
      actionType: 'REOPEN_FILING',
      label: 'Reopen Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      requiresReopenEligibility: true,
    },
  },
  COMPLETED: {},
};

/**
 * Resolves candidate transition rules for a given current status and stored previousActiveStatus.
 * Used both when computing availableTransitions and validating execution so they never drift.
 */
export function getCandidateRulesForState({ currentStatus, previousActiveStatus }) {
  if (currentStatus === 'ON_HOLD') {
    const rules = {};
    if (previousActiveStatus && RESUMABLE_HOLD_STATES.has(previousActiveStatus)) {
      const allowedRoles = ADMIN_ONLY_RESUMABLE_HOLD_STATES.has(previousActiveStatus)
        ? ['ADMIN']
        : ['ADMIN', 'STAFF'];
      rules[previousActiveStatus] = {
        actionType: 'RESUME_FROM_HOLD',
        label: RESUME_ACTION_LABELS[previousActiveStatus] || `Resume to ${previousActiveStatus}`,
        allowedRoles,
        reasonRequired: true,
        requiredConfirmationField: null,
        allowsFiledAt: false,
        isResume: true,
        clearsHold: true,
        requiresActiveStaffInvariant: ACTIVE_ASSIGNMENT_REQUIRED_STATES.has(previousActiveStatus),
      };
    }

    rules.CANCELLED = {
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      requiredConfirmationField: null,
      allowsFiledAt: false,
      setsCancelled: true,
      clearsHold: true,
    };

    return rules;
  }

  return STATIC_TRANSITION_MATRIX[currentStatus] || {};
}

export function resolveTransitionRule({ fromStatus, toStatus, previousActiveStatus }) {
  if (fromStatus === 'COMPLETED') {
    return {
      error: new AppError(409, 'FILING_TERMINAL', 'Completed filings are terminal and have no outgoing transitions'),
    };
  }

  if (fromStatus === toStatus) {
    return {
      error: new AppError(409, 'SAME_STATUS_TRANSITION', `Filing is already in ${fromStatus} status`),
    };
  }

  if (fromStatus === 'ON_HOLD' && toStatus !== 'CANCELLED') {
    if (!previousActiveStatus || !RESUMABLE_HOLD_STATES.has(previousActiveStatus)) {
      return {
        error: new AppError(
          409,
          'INVALID_HOLD_RESUME_STATE',
          'Cannot resume ON_HOLD filing because stored previousActiveStatus is missing or invalid'
        ),
      };
    }
    if (toStatus !== previousActiveStatus) {
      return {
        error: new AppError(
          409,
          'INVALID_HOLD_RESUME_STATE',
          `An ON_HOLD filing can only resume to its previous active status (${previousActiveStatus}) or be cancelled`
        ),
      };
    }
  }

  const candidateRules = getCandidateRulesForState({ currentStatus: fromStatus, previousActiveStatus });
  const rule = candidateRules[toStatus] || null;
  if (!rule) {
    return {
      error: new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Transition from ${fromStatus} to ${toStatus} is not permitted`
      ),
    };
  }

  return { rule, toStatus };
}

/**
 * Evaluates runtime prerequisites for an authorized transition without mutating data.
 * Returns { canExecuteNow: true } or { canExecuteNow: false, status, code, message }.
 */
export function evaluateTransitionPrerequisites({
  rule,
  filing,
  toStatus,
  assignedStaffCheck = null,
  reopenCheck = null,
}) {
  if (rule.requiresActiveStaffInvariant || ACTIVE_ASSIGNMENT_REQUIRED_STATES.has(toStatus)) {
    if (!filing.assignedStaffId) {
      return {
        canExecuteNow: false,
        status: 409,
        code: 'ASSIGNED_STAFF_REQUIRED',
        message: `Assign an active staff member before transitioning filing to ${toStatus}`,
      };
    }
    if (assignedStaffCheck && !assignedStaffCheck.valid) {
      return {
        canExecuteNow: false,
        status: assignedStaffCheck.status || 409,
        code: assignedStaffCheck.code,
        message: assignedStaffCheck.message,
      };
    }
  }

  if (rule.requiresExistingFiledAt) {
    const filedTime = filing.filedAt ? new Date(filing.filedAt).getTime() : NaN;
    if (!filing.filedAt || Number.isNaN(filedTime)) {
      return {
        canExecuteNow: false,
        status: 409,
        code: 'MISSING_EXTERNAL_FILING_DATE',
        message: 'Filing cannot be marked COMPLETED without a valid external filing date (filedAt)',
      };
    }
  }

  if (rule.requiresReopenEligibility && reopenCheck && !reopenCheck.valid) {
    return {
      canExecuteNow: false,
      status: reopenCheck.status || 409,
      code: reopenCheck.code,
      message: reopenCheck.message,
    };
  }

  return {
    canExecuteNow: true,
    status: null,
    code: null,
    message: null,
  };
}

/**
 * Computes role-safe available transition actions for ADMIN and STAFF (never exposed to CLIENT).
 * Reuses the exact same rule matrix & prerequisite evaluators as transition execution.
 */
export function computeAvailableTransitions({
  filing,
  actorRole,
  actorStaffProfileId = null,
  actorHasActiveAssignment = true,
  assignedStaffCheck = null,
  reopenCheck = null,
}) {
  if (actorRole === 'CLIENT') {
    return undefined;
  }

  if (!filing || filing.status === 'COMPLETED') {
    return [];
  }

  if (actorRole === 'STAFF') {
    if (
      filing.client?.status === 'INACTIVE' ||
      !actorHasActiveAssignment ||
      !actorStaffProfileId ||
      filing.assignedStaffId !== actorStaffProfileId
    ) {
      return [];
    }
  }

  const candidateRules = getCandidateRulesForState({
    currentStatus: filing.status,
    previousActiveStatus: filing.previousActiveStatus || null,
  });

  const actions = [];
  for (const [toStatus, rule] of Object.entries(candidateRules)) {
    if (!rule.allowedRoles.includes(actorRole)) {
      continue;
    }

    const prereq = evaluateTransitionPrerequisites({
      rule,
      filing,
      toStatus,
      assignedStaffCheck,
      reopenCheck,
    });

    actions.push({
      toStatus,
      actionType: rule.actionType,
      label: rule.label,
      isResume: Boolean(rule.isResume),
      reasonRequired: Boolean(rule.reasonRequired),
      requiredConfirmationField: rule.requiredConfirmationField || null,
      requiresFiledAt: Boolean(rule.allowsFiledAt),
      canExecuteNow: prereq.canExecuteNow,
      blockedCode: prereq.code,
      blockedReason: prereq.message,
    });
  }

  return actions;
}

/**
 * Authoritatively validates a state transition inside the database transaction and constructs
 * the exact Filing update fields, FilingStatusHistory entry details, and AuditLog metadata.
 */
export function validateAndPrepareTransition({
  existing,
  actor,
  actorStaffProfile = null,
  payload,
  assignedStaffCheck = null,
  reopenCheck = null,
}) {
  const fromStatus = existing.status;
  const toStatus = payload.toStatus;

  // Filing-level responsibility check for STAFF (must own assignment on this specific filing)
  if (actor.role === 'STAFF') {
    if (!existing.assignedStaffId || !actorStaffProfile || existing.assignedStaffId !== actorStaffProfile.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the currently responsible assigned staff member can execute transitions on this filing'
      );
    }
  }

  // Matrix lookup and hold/resume invariants
  const resolution = resolveTransitionRule({
    fromStatus,
    toStatus,
    previousActiveStatus: existing.previousActiveStatus || null,
  });
  if (resolution.error) {
    throw resolution.error;
  }

  const rule = resolution.rule;

  // Role authorization check
  if (!rule.allowedRoles.includes(actor.role)) {
    const resumeMsg =
      rule.isResume && ADMIN_ONLY_RESUMABLE_HOLD_STATES.has(toStatus)
        ? `Only ADMIN users can resume a held filing back to ${toStatus}`
        : `Only ADMIN users are permitted to transition filing from ${fromStatus} to ${toStatus}`;
    throw new AppError(403, 'FORBIDDEN', resumeMsg);
  }

  // Reject transition-specific confirmation fields & filedAt when they do NOT apply to this transition
  for (const field of CONFIRMATION_FIELDS) {
    if (field !== rule.requiredConfirmationField && payload[field] !== undefined) {
      throw new AppError(
        400,
        'INVALID_TRANSITION_CONFIRMATION',
        `Field "${field}" is not applicable to transition ${fromStatus} -> ${toStatus}`
      );
    }
  }

  if (!rule.allowsFiledAt && payload.filedAt !== undefined) {
    throw new AppError(
      400,
      'INVALID_TRANSITION_CONFIRMATION',
      `Field "filedAt" is only accepted when transitioning READY_TO_FILE -> FILED`
    );
  }

  // Enforce required explicit confirmation boolean === true
  if (rule.requiredConfirmationField) {
    if (payload[rule.requiredConfirmationField] !== true) {
      throw new AppError(
        400,
        'CONFIRMATION_REQUIRED',
        `${rule.requiredConfirmationField} must be explicitly confirmed as true for ${fromStatus} -> ${toStatus}`
      );
    }
  }

  // Enforce required meaningful reason (already trimmed; reject null/undefined/empty)
  const normalizedReason = typeof payload.reason === 'string' && payload.reason.length > 0 ? payload.reason : null;
  if (rule.reasonRequired && !normalizedReason) {
    throw new AppError(
      400,
      'TRANSITION_REASON_REQUIRED',
      `A meaningful reason is required to transition filing from ${fromStatus} to ${toStatus}`
    );
  }

  // Validate external filing date (explicit YYYY-MM-DD or default UTC today; no future dates)
  let resolvedFiledAt = null;
  if (rule.setsFiledAt) {
    const todayUtc = getTodayUtcMidnight();
    resolvedFiledAt = payload.filedAt || todayUtc;
    if (resolvedFiledAt.getTime() > todayUtc.getTime()) {
      throw new AppError(400, 'FUTURE_FILING_DATE', 'External filing date (filedAt) cannot be in the future');
    }
  }

  // Validate runtime prerequisites (active staff invariant, existing filedAt, reopen eligibility/overlap)
  const prereq = evaluateTransitionPrerequisites({
    rule,
    filing: existing,
    toStatus,
    assignedStaffCheck,
    reopenCheck,
  });
  if (!prereq.canExecuteNow) {
    throw new AppError(prereq.status || 409, prereq.code, prereq.message);
  }

  const now = new Date();
  const updateData = {
    status: toStatus,
  };

  if (rule.setsHold) {
    updateData.previousActiveStatus = fromStatus;
  } else if (rule.clearsHold || rule.requiresReopenEligibility) {
    updateData.previousActiveStatus = null;
  }

  if (rule.setsCancelled) {
    updateData.cancelledAt = now;
  } else if (rule.requiresReopenEligibility) {
    updateData.cancelledAt = null;
    if (reopenCheck?.willClearAssignedStaffId) {
      updateData.assignedStaffId = null;
    }
    if (reopenCheck?.willClearReviewerAdminId) {
      updateData.reviewerAdminId = null;
    }
  }

  if (rule.setsFiledAt) {
    updateData.filedAt = resolvedFiledAt;
  }

  if (rule.setsCompletedAt) {
    updateData.completedAt = now;
  }

  // CA review / correction accountability: preserve existing designated reviewer, or auto-assign acting ADMIN if none
  let reviewerAutoAssigned = false;
  if (rule.reviewOutcome && !existing.reviewerAdminId) {
    updateData.reviewerAdminId = actor.id;
    reviewerAutoAssigned = true;
  }

  const designatedReviewerAdminId = updateData.reviewerAdminId || existing.reviewerAdminId || null;

  const historyMetadata = {
    actionType: rule.actionType,
    fromStatus,
    toStatus,
    ...(rule.manualBypassDocumentCollection ? { manualBypassDocumentCollection: true } : {}),
    ...(rule.confirmationType
      ? {
          confirmationType: rule.confirmationType,
          [rule.requiredConfirmationField]: true,
        }
      : {}),
    ...(rule.setsHold ? { heldFromStatus: fromStatus } : {}),
    ...(rule.isResume ? { resumedFromHoldTo: toStatus } : {}),
    ...(rule.reviewOutcome
      ? {
          reviewOutcome: rule.reviewOutcome,
          actingReviewerUserId: actor.id,
          designatedReviewerAdminId,
          reviewerAutoAssigned,
        }
      : {}),
    ...(rule.setsFiledAt
      ? {
          filedAt: resolvedFiledAt.toISOString(),
          filedAtSource: payload.filedAt ? 'EXPLICIT_DATE' : 'DEFAULT_TODAY_UTC',
          systemRecordedAt: now.toISOString(),
        }
      : {}),
    ...(rule.setsCompletedAt
      ? {
          preservedFiledAt: existing.filedAt ? new Date(existing.filedAt).toISOString() : null,
          completedAt: now.toISOString(),
        }
      : {}),
    ...(rule.setsCancelled ? { cancelledAt: now.toISOString() } : {}),
    ...(rule.requiresReopenEligibility
      ? {
          reopenedFromStatus: 'CANCELLED',
          preservedFilingPeriodKey: existing.filingPeriodKey,
          reopenedAt: now.toISOString(),
          ...(reopenCheck?.willClearAssignedStaffId
            ? {
                clearedAssignedStaffId: reopenCheck.willClearAssignedStaffId,
                staffClearReason: reopenCheck.staffClearReason || null,
              }
            : {}),
          ...(reopenCheck?.willClearReviewerAdminId
            ? {
                clearedReviewerAdminId: reopenCheck.willClearReviewerAdminId,
                reviewerClearReason: reopenCheck.reviewerClearReason || null,
              }
            : {}),
        }
      : {}),
  };

  const auditMetadata = {
    actionType: rule.actionType,
    fromStatus,
    toStatus,
    reason: normalizedReason,
    ...(rule.confirmationType ? { confirmationType: rule.confirmationType } : {}),
    ...(rule.setsHold ? { previousActiveStatus: fromStatus } : {}),
    ...(rule.isResume ? { resumedFromHoldTo: toStatus } : {}),
    ...(rule.reviewOutcome
      ? {
          reviewOutcome: rule.reviewOutcome,
          actingReviewerUserId: actor.id,
          designatedReviewerAdminId,
          reviewerAutoAssigned,
        }
      : {}),
    ...(rule.setsFiledAt ? { filedAt: resolvedFiledAt.toISOString() } : {}),
    ...(rule.setsCompletedAt ? { completedAt: now.toISOString() } : {}),
    ...(rule.setsCancelled ? { cancelledAt: now.toISOString() } : {}),
    ...(rule.requiresReopenEligibility
      ? {
          reopened: true,
          filingPeriodKey: existing.filingPeriodKey,
          ...(reopenCheck?.willClearAssignedStaffId
            ? {
                clearedAssignedStaffId: reopenCheck.willClearAssignedStaffId,
                staffClearReason: reopenCheck.staffClearReason || null,
              }
            : {}),
          ...(reopenCheck?.willClearReviewerAdminId
            ? {
                clearedReviewerAdminId: reopenCheck.willClearReviewerAdminId,
                reviewerClearReason: reopenCheck.reviewerClearReason || null,
              }
            : {}),
        }
      : {}),
  };

  return {
    rule,
    updateData,
    historyReason: normalizedReason,
    historyMetadata,
    auditMetadata,
  };
}
