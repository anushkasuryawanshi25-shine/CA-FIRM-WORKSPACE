import {
  canAdminMutateTaskMetadata,
  canStaffMutateTaskMetadata,
} from './tasks.transitions.js';

export const TASK_INTERNAL_INCLUDE = {
  client: {
    select: {
      id: true,
      clientCode: true,
      legalName: true,
      entityType: true,
      status: true,
    },
  },
  filing: {
    select: {
      id: true,
      clientId: true,
      filingPeriodKey: true,
      periodLabel: true,
      financialYear: true,
      status: true,
      statutoryDueDate: true,
      internalDueDate: true,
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
  assignedTo: {
    select: {
      id: true,
      userId: true,
      employeeCode: true,
      designation: true,
      department: true,
      isAvailable: true,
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
  createdBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
};

export const TASK_HISTORY_AUDIT_ACTIONS = [
  'TASK_CREATED',
  'TASK_UPDATED',
  'TASK_ASSIGNED',
  'TASK_STATUS_CHANGED',
];

function summarizeTaskAuditAction(log) {
  const meta = log.metadata && typeof log.metadata === 'object' ? log.metadata : {};
  switch (log.action) {
    case 'TASK_CREATED':
      return meta.filingId
        ? 'Created task linked to compliance filing'
        : 'Created standalone client task';
    case 'TASK_ASSIGNED':
      if (!meta.newAssignedToId) {
        return 'Unassigned staff member from task';
      }
      return meta.previousAssignedToId ? 'Reassigned task staff owner' : 'Assigned staff member to task';
    case 'TASK_UPDATED': {
      const fields = Array.isArray(meta.updatedFields) ? meta.updatedFields.join(', ') : 'details';
      return `Updated task ${fields}`;
    }
    case 'TASK_STATUS_CHANGED': {
      const from = meta.fromStatus || '—';
      const to = meta.toStatus || '—';
      if (meta.cleanupMode) {
        return `Closed leftover task (${from} -> ${to})`;
      }
      if (meta.reopened && meta.clearedIneligibleAssigneeId) {
        return `Reopened task (${from} -> ${to}) and cleared ineligible assignee`;
      }
      return `Changed status from ${from} to ${to}`;
    }
    default:
      return log.action;
  }
}

export function formatTaskHistoryEntry(log) {
  const raw = log.metadata && typeof log.metadata === 'object' ? log.metadata : {};
  const safeDetails = {
    ...(raw.actionType ? { actionType: raw.actionType } : {}),
    ...(raw.fromStatus !== undefined ? { fromStatus: raw.fromStatus } : {}),
    ...(raw.toStatus !== undefined ? { toStatus: raw.toStatus } : {}),
    ...(raw.reason ? { reason: raw.reason } : {}),
    ...(Array.isArray(raw.updatedFields) ? { updatedFields: raw.updatedFields } : {}),
    ...(raw.previousAssignedToId !== undefined ? { previousAssignedToId: raw.previousAssignedToId } : {}),
    ...(raw.newAssignedToId !== undefined ? { newAssignedToId: raw.newAssignedToId } : {}),
    ...(raw.previousPriority ? { previousPriority: raw.previousPriority } : {}),
    ...(raw.newPriority ? { newPriority: raw.newPriority } : {}),
    ...(raw.cleanupMode ? { cleanupMode: true } : {}),
    ...(raw.reopened ? { reopened: true } : {}),
    ...(raw.clearedIneligibleAssigneeId ? { clearedIneligibleAssigneeId: raw.clearedIneligibleAssigneeId } : {}),
    ...(raw.parentFilingStatus ? { parentFilingStatus: raw.parentFilingStatus } : {}),
  };

  return {
    id: log.id,
    action: log.action,
    entityId: log.entityId,
    summary: summarizeTaskAuditAction(log),
    createdAt: log.createdAt,
    actor: log.actor
      ? {
          id: log.actor.id,
          fullName: log.actor.fullName,
          email: log.actor.email,
          role: log.actor.role,
        }
      : null,
    details: safeDetails,
  };
}

export function formatTaskForActor(
  row,
  actor,
  {
    actorStaffProfileId = null,
    actorHasActiveAssignment = true,
    availableTransitions = undefined,
    activityHistory = undefined,
  } = {}
) {
  const clientStatus = row.client?.status || null;
  const filingStatus = row.filing?.status || null;
  const isAssignedToMe = Boolean(actorStaffProfileId && row.assignedToId === actorStaffProfileId);
  const isCreator = Boolean(actor?.id && row.createdById === actor.id);

  const canEditMetadata =
    actor?.role === 'ADMIN'
      ? canAdminMutateTaskMetadata({ task: row, clientStatus, filingStatus })
      : actor?.role === 'STAFF'
        ? canStaffMutateTaskMetadata({
            task: row,
            actorStaffProfileId,
            actorHasActiveAssignment,
            clientStatus,
            filingStatus,
          })
        : false;

  const canAssignStaff =
    actor?.role === 'ADMIN' && canAdminMutateTaskMetadata({ task: row, clientStatus, filingStatus });

  const dto = {
    id: row.id,
    clientId: row.clientId,
    filingId: row.filingId || null,
    taskType: row.filingId ? 'FILING_LINKED' : 'STANDALONE',
    title: row.title,
    description: row.description || null,
    status: row.status,
    priority: row.priority,
    assignedToId: row.assignedToId || null,
    createdById: row.createdById,
    dueDate: row.dueDate || null,
    completedAt: row.completedAt || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isAssignedToMe,
    isCreator,
    permissions: {
      canEditMetadata,
      canAssignStaff,
      canTransition: Array.isArray(availableTransitions) ? availableTransitions.length > 0 : false,
    },
    client: row.client
      ? {
          id: row.client.id,
          clientCode: row.client.clientCode,
          legalName: row.client.legalName,
          entityType: row.client.entityType,
          status: row.client.status,
        }
      : null,
    filing: row.filing
      ? {
          id: row.filing.id,
          filingPeriodKey: row.filing.filingPeriodKey,
          periodLabel: row.filing.periodLabel,
          financialYear: row.filing.financialYear,
          status: row.filing.status,
          statutoryDueDate: row.filing.statutoryDueDate,
          internalDueDate: row.filing.internalDueDate,
          service: row.filing.service
            ? {
                id: row.filing.service.id,
                code: row.filing.service.code,
                name: row.filing.service.name,
                category: row.filing.service.category,
              }
            : null,
        }
      : null,
    assignedTo: row.assignedTo
      ? {
          id: row.assignedTo.id,
          userId: row.assignedTo.userId,
          employeeCode: row.assignedTo.employeeCode || null,
          designation: row.assignedTo.designation,
          department: row.assignedTo.department || null,
          isAvailable: Boolean(row.assignedTo.isAvailable),
          fullName: row.assignedTo.user?.fullName || null,
          email: row.assignedTo.user?.email || null,
          status: row.assignedTo.user?.status || null,
        }
      : null,
    createdBy: row.createdBy
      ? {
          id: row.createdBy.id,
          fullName: row.createdBy.fullName,
          email: row.createdBy.email,
          role: row.createdBy.role,
        }
      : null,
  };

  if (Array.isArray(availableTransitions)) {
    dto.availableTransitions = availableTransitions;
  }
  if (Array.isArray(activityHistory)) {
    dto.activityHistory = activityHistory.map(formatTaskHistoryEntry);
  }

  return dto;
}
