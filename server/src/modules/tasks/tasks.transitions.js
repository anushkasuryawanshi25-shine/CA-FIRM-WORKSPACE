import { AppError } from '../../utils/AppError.js';

export const OPEN_TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'BLOCKED'];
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

/**
 * Standard task lifecycle transition rules during operational states.
 * Closed/inactive parent cleanup exceptions are resolved separately in
 * getCandidateTaskRules() so ordinary BLOCKED -> DONE remains strictly disallowed.
 */
export const STANDARD_TASK_TRANSITIONS = {
  TODO: {
    IN_PROGRESS: {
      actionType: 'START_TASK',
      label: 'Start Task',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      setsCompletedAt: false,
    },
    BLOCKED: {
      actionType: 'BLOCK_TASK',
      label: 'Mark Blocked',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      setsCompletedAt: false,
    },
    DONE: {
      actionType: 'COMPLETE_TASK',
      label: 'Mark Completed',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      setsCompletedAt: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_TASK',
      label: 'Cancel Task',
      allowedRoles: ['ADMIN', 'STAFF'],
      staffRequiresCreatorAndAssignee: true,
      reasonRequired: true,
      setsCompletedAt: false,
    },
  },
  IN_PROGRESS: {
    TODO: {
      actionType: 'MOVE_TO_TODO',
      label: 'Move Back to To Do',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      setsCompletedAt: false,
    },
    BLOCKED: {
      actionType: 'BLOCK_TASK',
      label: 'Mark Blocked',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      setsCompletedAt: false,
    },
    DONE: {
      actionType: 'COMPLETE_TASK',
      label: 'Mark Completed',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: false,
      setsCompletedAt: true,
    },
    CANCELLED: {
      actionType: 'CANCEL_TASK',
      label: 'Cancel Task',
      allowedRoles: ['ADMIN', 'STAFF'],
      staffRequiresCreatorAndAssignee: true,
      reasonRequired: true,
      setsCompletedAt: false,
    },
  },
  BLOCKED: {
    IN_PROGRESS: {
      actionType: 'UNBLOCK_TO_IN_PROGRESS',
      label: 'Unblock & Resume Work',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      setsCompletedAt: false,
    },
    TODO: {
      actionType: 'UNBLOCK_TO_TODO',
      label: 'Unblock to To Do',
      allowedRoles: ['ADMIN', 'STAFF'],
      reasonRequired: true,
      setsCompletedAt: false,
    },
    CANCELLED: {
      actionType: 'CANCEL_TASK',
      label: 'Cancel Task',
      allowedRoles: ['ADMIN', 'STAFF'],
      staffRequiresCreatorAndAssignee: true,
      reasonRequired: true,
      setsCompletedAt: false,
    },
  },
  CANCELLED: {
    TODO: {
      actionType: 'REOPEN_TASK',
      label: 'Reopen Task',
      allowedRoles: ['ADMIN'],
      reasonRequired: true,
      setsCompletedAt: false,
      isReopen: true,
    },
  },
  DONE: {},
};

const CLEANUP_CANCEL_RULE = {
  actionType: 'CLEANUP_CANCEL_TASK',
  label: 'Cancel Leftover Task',
  allowedRoles: ['ADMIN'],
  reasonRequired: true,
  setsCompletedAt: false,
  isCleanup: true,
};

const CLEANUP_COMPLETE_RULE = {
  actionType: 'CLEANUP_COMPLETE_TASK',
  label: 'Complete Leftover Task',
  allowedRoles: ['ADMIN'],
  reasonRequired: true,
  setsCompletedAt: true,
  isCleanup: true,
};

/**
 * Resolves the exact candidate transition map taking into account:
 * - Client INACTIVE restriction (ADMIN cleanup cancel only)
 * - Cancelled parent filing (ADMIN cleanup cancel only)
 * - Completed parent filing (ADMIN cleanup complete OR cleanup cancel only)
 */
export function getCandidateTaskRules({ taskStatus, clientStatus, filingStatus = null }) {
  if (!taskStatus || taskStatus === 'DONE') {
    return {};
  }

  const isOpen = OPEN_TASK_STATUSES.includes(taskStatus);

  if (clientStatus === 'INACTIVE') {
    if (!isOpen) return {};
    return {
      CANCELLED: { ...CLEANUP_CANCEL_RULE, actionType: 'CANCEL_TASK', label: 'Cancel Task (Inactive Client)' },
    };
  }

  if (filingStatus === 'CANCELLED') {
    if (!isOpen) return {};
    return {
      CANCELLED: CLEANUP_CANCEL_RULE,
    };
  }

  if (filingStatus === 'COMPLETED') {
    if (!isOpen) return {};
    return {
      DONE: CLEANUP_COMPLETE_RULE,
      CANCELLED: CLEANUP_CANCEL_RULE,
    };
  }

  return STANDARD_TASK_TRANSITIONS[taskStatus] || {};
}

export function resolveParentRestrictionError({ clientStatus, filingStatus = null, actorRole }) {
  if (clientStatus === 'INACTIVE') {
    return new AppError(
      actorRole === 'STAFF' ? 403 : 409,
      'CLIENT_INACTIVE',
      actorRole === 'STAFF'
        ? 'You cannot modify tasks for an inactive client'
        : 'Normal task operations are disabled because the client is INACTIVE (only cleanup cancellation of open tasks is allowed)'
    );
  }
  if (filingStatus === 'CANCELLED') {
    return new AppError(
      409,
      'PARENT_FILING_CANCELLED',
      'Parent filing is CANCELLED. Only Admin cleanup cancellation of leftover open tasks is permitted.'
    );
  }
  if (filingStatus === 'COMPLETED') {
    return new AppError(
      409,
      'PARENT_FILING_COMPLETED',
      'Parent filing is COMPLETED. Only Admin cleanup completion or cancellation of leftover open tasks is permitted.'
    );
  }
  return null;
}

export function resolveTaskTransitionRule({
  fromStatus,
  toStatus,
  clientStatus,
  filingStatus = null,
  actorRole = 'ADMIN',
}) {
  if (fromStatus === 'DONE') {
    return {
      error: new AppError(409, 'TASK_TERMINAL', 'Completed (DONE) tasks are terminal and have no outgoing transitions'),
    };
  }

  if (fromStatus === toStatus) {
    return {
      error: new AppError(409, 'SAME_STATUS_TRANSITION', `Task is already in ${fromStatus} status`),
    };
  }

  if (actorRole === 'STAFF' && clientStatus === 'INACTIVE') {
    return {
      error: new AppError(403, 'CLIENT_INACTIVE', 'Staff cannot transition tasks for an inactive client'),
    };
  }

  if (actorRole === 'STAFF' && filingStatus === 'CANCELLED') {
    return {
      error: new AppError(409, 'PARENT_FILING_CANCELLED', 'Cannot transition tasks under a CANCELLED filing'),
    };
  }

  if (actorRole === 'STAFF' && filingStatus === 'COMPLETED') {
    return {
      error: new AppError(409, 'PARENT_FILING_COMPLETED', 'Cannot transition tasks under a COMPLETED filing'),
    };
  }

  if (actorRole === 'STAFF' && filingStatus && !STAFF_EDITABLE_FILING_STATES.has(filingStatus)) {
    return {
      error: new AppError(
        403,
        'FILING_LOCKED_FOR_STAFF_EDIT',
        `Staff cannot transition tasks while parent filing is ${filingStatus}`
      ),
    };
  }

  const candidateRules = getCandidateTaskRules({
    taskStatus: fromStatus,
    clientStatus,
    filingStatus,
  });

  const rule = candidateRules[toStatus] || null;
  if (!rule) {
    const parentError = resolveParentRestrictionError({ clientStatus, filingStatus, actorRole });
    if (parentError && !(fromStatus === 'CANCELLED' && toStatus === 'TODO')) {
      return { error: parentError };
    }
    if (fromStatus === 'CANCELLED' && toStatus === 'TODO' && (clientStatus === 'INACTIVE' || filingStatus === 'COMPLETED' || filingStatus === 'CANCELLED')) {
      return {
        error: parentError || new AppError(409, 'INVALID_TASK_TRANSITION', 'Task cannot be reopened in the current client/filing state'),
      };
    }
    return {
      error: new AppError(
        409,
        'INVALID_TASK_TRANSITION',
        `Transition from ${fromStatus} to ${toStatus} is not permitted`
      ),
    };
  }

  return { rule, toStatus };
}

export function canStaffMutateTaskMetadata({
  task,
  actorStaffProfileId,
  actorHasActiveAssignment,
  clientStatus,
  filingStatus = null,
}) {
  if (!task || clientStatus === 'INACTIVE' || !actorHasActiveAssignment || !actorStaffProfileId) {
    return false;
  }
  if (task.status === 'DONE' || task.status === 'CANCELLED') {
    return false;
  }
  if (!task.assignedToId || task.assignedToId !== actorStaffProfileId) {
    return false;
  }
  if (filingStatus && !STAFF_EDITABLE_FILING_STATES.has(filingStatus)) {
    return false;
  }
  return true;
}

export function canAdminMutateTaskMetadata({ task, clientStatus, filingStatus = null }) {
  if (!task || clientStatus === 'INACTIVE') {
    return false;
  }
  if (task.status === 'DONE' || task.status === 'CANCELLED') {
    return false;
  }
  if (filingStatus === 'COMPLETED' || filingStatus === 'CANCELLED') {
    return false;
  }
  return true;
}

/**
 * Computes server-authoritative available transitions for ADMIN and STAFF (never exposed to CLIENT).
 */
export function computeAvailableTaskTransitions({
  task,
  actorUserId,
  actorRole,
  actorStaffProfileId = null,
  actorHasActiveAssignment = true,
  clientStatus,
  filingStatus = null,
  reopenAssigneeCheck = null,
}) {
  if (actorRole === 'CLIENT' || !task || task.status === 'DONE') {
    return [];
  }

  if (actorRole === 'STAFF') {
    if (
      clientStatus === 'INACTIVE' ||
      !actorHasActiveAssignment ||
      !actorStaffProfileId ||
      !task.assignedToId ||
      task.assignedToId !== actorStaffProfileId
    ) {
      return [];
    }
    if (filingStatus && !STAFF_EDITABLE_FILING_STATES.has(filingStatus)) {
      return [];
    }
  }

  const candidateRules = getCandidateTaskRules({
    taskStatus: task.status,
    clientStatus,
    filingStatus,
  });

  const actions = [];
  for (const [toStatus, rule] of Object.entries(candidateRules)) {
    if (!rule.allowedRoles.includes(actorRole)) {
      continue;
    }

    if (actorRole === 'STAFF' && rule.staffRequiresCreatorAndAssignee) {
      if (task.createdById !== actorUserId || task.assignedToId !== actorStaffProfileId) {
        continue;
      }
    }

    let canExecuteNow = true;
    let blockedCode = null;
    let blockedReason = null;

    if (rule.isReopen && reopenAssigneeCheck && !reopenAssigneeCheck.valid) {
      canExecuteNow = false;
      blockedCode = reopenAssigneeCheck.code;
      blockedReason = reopenAssigneeCheck.message;
    }

    actions.push({
      toStatus,
      actionType: rule.actionType,
      label: rule.label,
      isCleanup: Boolean(rule.isCleanup),
      isReopen: Boolean(rule.isReopen),
      reasonRequired: Boolean(rule.reasonRequired),
      canExecuteNow,
      blockedCode,
      blockedReason,
    });
  }

  return actions;
}

export function validateAndPrepareTaskTransition({
  existing,
  client,
  filing = null,
  actor,
  actorStaffProfile = null,
  payload,
  reopenAssigneeCheck = null,
}) {
  const clientStatus = client?.status;
  const filingStatus = filing?.status || null;
  const fromStatus = existing.status;
  const toStatus = payload.toStatus;

  if (actor.role === 'STAFF') {
    if (!existing.assignedToId || !actorStaffProfile || existing.assignedToId !== actorStaffProfile.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the currently responsible assigned staff member can transition this task'
      );
    }
  }

  const resolution = resolveTaskTransitionRule({
    fromStatus,
    toStatus,
    clientStatus,
    filingStatus,
    actorRole: actor.role,
  });
  if (resolution.error) {
    throw resolution.error;
  }

  const { rule } = resolution;

  if (!rule.allowedRoles.includes(actor.role)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Only ADMIN users can execute transition ${fromStatus} -> ${toStatus}`
    );
  }

  if (actor.role === 'STAFF' && rule.staffRequiresCreatorAndAssignee) {
    if (existing.createdById !== actor.id || !actorStaffProfile || existing.assignedToId !== actorStaffProfile.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Staff can cancel a task only when they are both its creator and current responsible assignee'
      );
    }
  }

  const normalizedReason = typeof payload.reason === 'string' && payload.reason.length > 0 ? payload.reason : null;
  if (rule.reasonRequired && !normalizedReason) {
    throw new AppError(
      400,
      'TRANSITION_REASON_REQUIRED',
      `A meaningful reason is required to transition task from ${fromStatus} to ${toStatus}`
    );
  }

  if (rule.isReopen && reopenAssigneeCheck && !reopenAssigneeCheck.valid) {
    throw new AppError(reopenAssigneeCheck.status || 409, reopenAssigneeCheck.code, reopenAssigneeCheck.message);
  }

  const now = new Date();
  const updateData = {
    status: toStatus,
  };

  if (rule.setsCompletedAt) {
    updateData.completedAt = now;
  } else if (rule.isReopen) {
    updateData.completedAt = null;
  }

  const auditMetadata = {
    actionType: rule.actionType,
    fromStatus,
    toStatus,
    reason: normalizedReason,
    ...(rule.isCleanup ? { cleanupMode: true, parentFilingStatus: filingStatus } : {}),
    ...(rule.isReopen ? { reopened: true } : {}),
    ...(rule.setsCompletedAt ? { completedAt: now.toISOString() } : {}),
  };

  return {
    rule,
    updateData,
    auditMetadata,
  };
}
