import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { assertClientAccess } from '../clients/clients.access.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { getTodayUtcMidnight } from '../filings/filings.period.js';
import {
  formatTaskForActor,
  formatTaskHistoryEntry,
  TASK_HISTORY_AUDIT_ACTIONS,
  TASK_INTERNAL_INCLUDE,
} from './tasks.dto.js';
import {
  computeAvailableTaskTransitions,
  OPEN_TASK_STATUSES,
  resolveParentRestrictionError,
  STAFF_CREATABLE_FILING_STATES,
  STAFF_EDITABLE_FILING_STATES,
  validateAndPrepareTaskTransition,
} from './tasks.transitions.js';

function addUtcDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function handleTaskMutationErrors(error) {
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_TASK_CONFLICT',
      'Concurrent task modification detected. Please retry your request.'
    );
  }
  if (error?.code === 'P2025') {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }
  throw error;
}

// Strict top-down lock hierarchy aligned with Batch 3 filings.service.js and Batch 2 clients.service.js:
// Client (L1, FOR SHARE) -> Users (sorted L5a, FOR SHARE) -> StaffProfiles (sorted L5b, FOR SHARE) -> ClientAssignments (sorted L5c, FOR SHARE) -> Filing (L6, FOR SHARE) -> Task (L7, FOR UPDATE)

async function lockClientRow(tx, clientId, { forbiddenOnMissing = false } = {}) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, status, clientCode, legalName FROM clients WHERE id = ${clientId} FOR SHARE`;
  } else {
    const found = await tx.client.findUnique({
      where: { id: clientId },
      select: { id: true, status: true, clientCode: true, legalName: true },
    });
    rows = found ? [found] : [];
  }
  const client = Array.isArray(rows) ? rows[0] : null;
  if (!client) {
    if (forbiddenOnMissing) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this client');
    }
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }
  return client;
}

async function lockFilingRow(tx, filingId) {
  if (!filingId) return null;
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, clientId, serviceId, status, filingPeriodKey FROM filings WHERE id = ${filingId} FOR SHARE`;
  } else {
    const found = await tx.filing.findUnique({
      where: { id: filingId },
      select: { id: true, clientId: true, serviceId: true, status: true, filingPeriodKey: true },
    });
    rows = found ? [found] : [];
  }
  const filing = Array.isArray(rows) ? rows[0] : null;
  if (!filing) {
    throw new AppError(404, 'FILING_NOT_FOUND', 'Parent compliance filing was not found');
  }
  return filing;
}

async function lockStaffProfileById(tx, staffProfileId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE id = ${staffProfileId} FOR SHARE`;
  } else {
    const found = await tx.staffProfile.findUnique({
      where: { id: staffProfileId },
      select: { id: true, userId: true },
    });
    rows = found ? [found] : [];
  }
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function lockStaffProfileByUserId(tx, userId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE userId = ${userId} FOR SHARE`;
  } else {
    const found = await tx.staffProfile.findUnique({
      where: { userId },
      select: { id: true, userId: true },
    });
    rows = found ? [found] : [];
  }
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function lockUserStatusRow(tx, userId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, role, status, email, fullName FROM users WHERE id = ${userId} FOR SHARE`;
  } else {
    const found = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true, email: true, fullName: true },
    });
    rows = found ? [found] : [];
  }
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function lockActiveClientAssignment(tx, { clientId, staffProfileId }) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, assignmentRole, isActive
      FROM client_assignments
      WHERE clientId = ${clientId} AND staffProfileId = ${staffProfileId} AND isActive = true
      FOR SHARE`;
  } else {
    const found = await tx.clientAssignment.findFirst({
      where: { clientId, staffProfileId, isActive: true },
      select: { id: true, assignmentRole: true, isActive: true },
    });
    rows = found ? [found] : [];
  }
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function lockTaskRow(tx, taskId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, clientId, filingId, title, description, status, priority,
             assignedToId, createdById, dueDate, completedAt, createdAt, updatedAt
      FROM tasks WHERE id = ${taskId} FOR UPDATE`;
  } else {
    const found = await tx.task.findUnique({ where: { id: taskId } });
    rows = found ? [found] : [];
  }
  const task = Array.isArray(rows) ? rows[0] : null;
  if (!task) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }
  return task;
}

async function verifyActiveStaffActorInTx(tx, { actorId, clientId }) {
  const actorUser = await lockUserStatusRow(tx, actorId);
  if (!actorUser || actorUser.status !== 'ACTIVE' || actorUser.role !== 'STAFF') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  const staffProfile = await lockStaffProfileByUserId(tx, actorId);
  if (!staffProfile) {
    throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for task operations');
  }
  const assignment = await lockActiveClientAssignment(tx, {
    clientId,
    staffProfileId: staffProfile.id,
  });
  if (!assignment) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
  }
  return { actorUser, staffProfile, assignment };
}

async function lockUsersOrdered(tx, userIds) {
  const uniqueSortedIds = [...new Set((userIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSortedIds) {
    map.set(id, await lockUserStatusRow(tx, id));
  }
  return map;
}

async function lockStaffProfilesOrdered(tx, staffProfileIds) {
  const uniqueSortedIds = [...new Set((staffProfileIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSortedIds) {
    map.set(id, await lockStaffProfileById(tx, id));
  }
  return map;
}

async function validateAndLockTargetAssignee(
  tx,
  { clientId, staffProfileId, lockedUsers = null, lockedStaffProfiles = null, preExpectedUserId = undefined }
) {
  const staff =
    lockedStaffProfiles !== null
      ? lockedStaffProfiles.get(staffProfileId) || null
      : await lockStaffProfileById(tx, staffProfileId);
  if (!staff) {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'Selected staff profile was not found');
  }
  if (preExpectedUserId && staff.userId !== preExpectedUserId) {
    throw new AppError(
      409,
      'CONCURRENT_TASK_CONFLICT',
      'Selected staff profile changed concurrently. Please retry.'
    );
  }

  const staffUser =
    lockedUsers !== null ? lockedUsers.get(staff.userId) || null : await lockUserStatusRow(tx, staff.userId);
  if (!staffUser || staffUser.role !== 'STAFF' || staffUser.status !== 'ACTIVE') {
    throw new AppError(
      409,
      'STAFF_ACCOUNT_NOT_ACTIVE',
      'Only ACTIVE staff accounts can be assigned to a task'
    );
  }

  const assignment = await lockActiveClientAssignment(tx, {
    clientId,
    staffProfileId: staff.id,
  });
  if (!assignment) {
    throw new AppError(
      409,
      'INVALID_STAFF_ASSIGNMENT',
      'Selected staff member does not hold an active assignment on this client'
    );
  }

  return { staff, staffUser, assignment };
}

async function checkRetainedAssigneeInTx(
  tx,
  { clientId, assignedToId, lockedUsers = null, lockedStaffProfiles = null }
) {
  if (!assignedToId) return { valid: true };
  const staff =
    lockedStaffProfiles !== null
      ? lockedStaffProfiles.get(assignedToId) || null
      : await lockStaffProfileById(tx, assignedToId);
  if (!staff) {
    return { valid: false, code: 'STAFF_NOT_FOUND' };
  }
  const staffUser =
    lockedUsers !== null ? lockedUsers.get(staff.userId) || null : await lockUserStatusRow(tx, staff.userId);
  if (!staffUser || staffUser.role !== 'STAFF' || staffUser.status !== 'ACTIVE') {
    return { valid: false, code: 'STAFF_ACCOUNT_NOT_ACTIVE' };
  }
  const assignment = await lockActiveClientAssignment(tx, {
    clientId,
    staffProfileId: staff.id,
  });
  if (!assignment) {
    return { valid: false, code: 'INVALID_STAFF_ASSIGNMENT' };
  }
  return { valid: true };
}

function combineAndWhere(clauses) {
  const valid = clauses.filter((c) => c && Object.keys(c).length > 0);
  if (valid.length === 0) return {};
  if (valid.length === 1) return valid[0];
  return { AND: valid };
}

function buildTaskOrderBy(sortBy, sortOrder) {
  const dir = sortOrder === 'desc' ? 'desc' : 'asc';
  switch (sortBy) {
    case 'priority':
      return [{ priority: dir }, { dueDate: 'asc' }, { id: 'asc' }];
    case 'status':
      return [{ status: dir }, { dueDate: 'asc' }, { id: 'asc' }];
    case 'createdAt':
      return [{ createdAt: dir }, { id: 'asc' }];
    case 'updatedAt':
      return [{ updatedAt: dir }, { id: 'asc' }];
    case 'dueDate':
    default:
      return [{ dueDate: dir }, { createdAt: 'desc' }, { id: 'asc' }];
  }
}

function buildDueBucketWhere(dueBucket) {
  if (!dueBucket || dueBucket === 'ALL') return {};
  const todayMidnight = getTodayUtcMidnight();
  if (dueBucket === 'OVERDUE') {
    return {
      status: { in: OPEN_TASK_STATUSES },
      dueDate: { not: null, lt: todayMidnight },
    };
  }
  if (dueBucket === 'DUE_7_DAYS') {
    const exclusiveUpperBound = addUtcDays(todayMidnight, 8);
    return {
      status: { in: OPEN_TASK_STATUSES },
      dueDate: { gte: todayMidnight, lt: exclusiveUpperBound },
    };
  }
  if (dueBucket === 'NO_DUE_DATE') {
    return { dueDate: null };
  }
  return {};
}

async function computeTaskSummaryCounts(scopeWhere) {
  const todayMidnight = getTodayUtcMidnight();

  const [grouped, overdue] = await Promise.all([
    prisma.task.groupBy({
      by: ['status'],
      where: scopeWhere,
      _count: { _all: true },
    }),
    prisma.task.count({
      where: combineAndWhere([
        scopeWhere,
        {
          status: { in: OPEN_TASK_STATUSES },
          dueDate: { not: null, lt: todayMidnight },
        },
      ]),
    }),
  ]);

  const counts = {
    total: 0,
    open: 0,
    todo: 0,
    inProgress: 0,
    blocked: 0,
    done: 0,
    cancelled: 0,
    overdue,
    completionPercentage: 0,
  };

  for (const row of grouped) {
    const n = row._count._all;
    counts.total += n;
    switch (row.status) {
      case 'TODO':
        counts.todo = n;
        break;
      case 'IN_PROGRESS':
        counts.inProgress = n;
        break;
      case 'BLOCKED':
        counts.blocked = n;
        break;
      case 'DONE':
        counts.done = n;
        break;
      case 'CANCELLED':
        counts.cancelled = n;
        break;
      default:
        break;
    }
  }

  counts.open = counts.todo + counts.inProgress + counts.blocked;
  const nonCancelled = counts.total - counts.cancelled;
  counts.completionPercentage = nonCancelled > 0 ? Math.round((counts.done / nonCancelled) * 100) : 0;

  return counts;
}

async function resolveStaffContextForActor(actor) {
  if (actor.role !== 'STAFF') {
    return { staffProfileId: null };
  }
  const staffProfile = await prisma.staffProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  return { staffProfileId: staffProfile?.id || null };
}

export async function createTask({ actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal accounts cannot create tasks');
  }

  let targetClientId = payload.clientId || null;
  let preFiling = null;

  if (payload.filingId) {
    preFiling = await prisma.filing.findUnique({
      where: { id: payload.filingId },
      select: { id: true, clientId: true, status: true },
    });
    if (!preFiling) {
      if (actor.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
      }
      throw new AppError(404, 'FILING_NOT_FOUND', 'Parent compliance filing was not found');
    }
    if (targetClientId && targetClientId !== preFiling.clientId) {
      throw new AppError(
        400,
        'FILING_CLIENT_MISMATCH',
        'Provided clientId does not match the parent compliance filing client'
      );
    }
    targetClientId = preFiling.clientId;
  }

  if (!targetClientId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'A valid client or parent filing is required');
  }

  const preTargetStaff =
    payload.assignedToId !== undefined && payload.assignedToId !== null
      ? await prisma.staffProfile.findUnique({
          where: { id: payload.assignedToId },
          select: { id: true, userId: true },
        })
      : null;
  const actorStaffPre =
    actor.role === 'STAFF'
      ? await prisma.staffProfile.findUnique({
          where: { userId: actor.id },
          select: { id: true },
        })
      : null;

  try {
    const created = await prisma.$transaction(
      async (tx) => {
        // Strict lock hierarchy: Client (L1) -> Users (sorted L5a) -> StaffProfiles (sorted L5b) -> ClientAssignment (L5c) -> Filing (L6) -> Task (L7)
        const client = await lockClientRow(tx, targetClientId, {
          forbiddenOnMissing: actor.role !== 'ADMIN',
        });

        if (client.status === 'INACTIVE') {
          throw new AppError(
            actor.role === 'STAFF' ? 403 : 409,
            'CLIENT_INACTIVE',
            'Cannot create tasks for an INACTIVE client'
          );
        }

        const lockedUsers = await lockUsersOrdered(tx, [actor.id, preTargetStaff?.userId]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          actorStaffPre?.id,
          payload.assignedToId,
        ]);

        let actorStaffProfile = null;
        let resolvedAssignedToId = null;

        if (actor.role === 'STAFF') {
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE' || actorUser.role !== 'STAFF') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          actorStaffProfile =
            (actorStaffPre ? lockedStaffProfiles.get(actorStaffPre.id) : null) ||
            (await lockStaffProfileByUserId(tx, actor.id));
          if (!actorStaffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for task operations');
          }
          const assignment = await lockActiveClientAssignment(tx, {
            clientId: client.id,
            staffProfileId: actorStaffProfile.id,
          });
          if (!assignment) {
            throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
          }

          if (payload.assignedToId !== undefined && payload.assignedToId !== actorStaffProfile.id) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Staff cannot assign tasks to other team members or leave tasks unassigned during creation'
            );
          }
          resolvedAssignedToId = actorStaffProfile.id;
        } else {
          const adminUser = lockedUsers.get(actor.id);
          if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.role !== 'ADMIN') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Admin account is not active');
          }
          if (payload.assignedToId !== undefined && payload.assignedToId !== null) {
            const validated = await validateAndLockTargetAssignee(tx, {
              clientId: client.id,
              staffProfileId: payload.assignedToId,
              lockedUsers,
              lockedStaffProfiles,
              preExpectedUserId: preTargetStaff?.userId,
            });
            resolvedAssignedToId = validated.staff.id;
          }
        }

        let filing = null;
        if (payload.filingId) {
          filing = await lockFilingRow(tx, payload.filingId);
          if (filing.clientId !== client.id) {
            throw new AppError(
              409,
              'CONCURRENT_TASK_CONFLICT',
              'Parent filing client reference changed concurrently. Please retry.'
            );
          }
          if (filing.status === 'COMPLETED') {
            throw new AppError(
              409,
              'PARENT_FILING_COMPLETED',
              'Cannot create new tasks for a COMPLETED compliance filing'
            );
          }
          if (filing.status === 'CANCELLED') {
            throw new AppError(
              409,
              'PARENT_FILING_CANCELLED',
              'Cannot create new tasks for a CANCELLED compliance filing'
            );
          }
          if (actor.role === 'STAFF' && !STAFF_CREATABLE_FILING_STATES.has(filing.status)) {
            throw new AppError(
              403,
              'FILING_LOCKED_FOR_STAFF_EDIT',
              `Staff cannot create filing tasks while parent filing is ${filing.status}`
            );
          }
        }

        const task = await tx.task.create({
          data: {
            clientId: client.id,
            filingId: filing ? filing.id : null,
            title: payload.title,
            description: payload.description ?? null,
            status: 'TODO',
            priority: payload.priority || 'MEDIUM',
            assignedToId: resolvedAssignedToId,
            createdById: actor.id,
            dueDate: payload.dueDate ?? null,
          },
          include: TASK_INTERNAL_INCLUDE,
        });

        const auditEvent = await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'TASK_CREATED',
          entityType: 'Task',
          entityId: task.id,
          clientId: task.clientId,
          ipAddress,
          userAgent,
          metadata: {
            actionType: 'CREATE_TASK',
            filingId: task.filingId || null,
            filingPeriodKey: filing?.filingPeriodKey || null,
            status: task.status,
            priority: task.priority,
            assignedToId: task.assignedToId || null,
            dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
          },
          tx,
        });

        const availableTransitions = computeAvailableTaskTransitions({
          task,
          actorUserId: actor.id,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          clientStatus: client.status,
          filingStatus: filing?.status || null,
        });

        return {
          task,
          actorStaffProfileId: actorStaffProfile?.id || null,
          availableTransitions,
          history: auditEvent ? [{ ...auditEvent, actor }] : [],
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return formatTaskForActor(created.task, actor, {
      actorStaffProfileId: created.actorStaffProfileId,
      actorHasActiveAssignment: true,
      availableTransitions: created.availableTransitions,
      activityHistory: created.history,
    });
  } catch (error) {
    handleTaskMutationErrors(error);
  }
}

export async function listTasks({
  actor,
  routeFilingId = null,
  routeClientId = null,
  page = 1,
  limit = 15,
  search = '',
  status = 'ALL',
  priority,
  clientId,
  filingId,
  assignedToId,
  scope = 'ALL',
  taskType = 'ALL',
  dueBucket = 'ALL',
  sortBy = 'dueDate',
  sortOrder = 'asc',
}) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot access internal firm tasks');
  }

  let scopedFiling = null;
  let scopedClient = null;
  let routeHasActiveAssignment = true;
  let actorStaffProfileId = null;

  if (routeFilingId) {
    if (filingId && filingId !== routeFilingId) {
      throw new AppError(
        400,
        'CONFLICTING_FILING_FILTER',
        'Query filingId cannot differ from the requested filing route parameter'
      );
    }
    const filing = await prisma.filing.findUnique({
      where: { id: routeFilingId },
      include: {
        client: { select: { id: true, clientCode: true, legalName: true, status: true } },
        service: { select: { id: true, code: true, name: true, category: true } },
      },
    });
    if (!filing) {
      if (actor.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
      }
      throw new AppError(404, 'FILING_NOT_FOUND', 'Compliance filing record was not found');
    }
    if (clientId && clientId !== filing.clientId) {
      throw new AppError(
        400,
        'CONFLICTING_CLIENT_FILTER',
        'Query clientId does not match the requested filing client'
      );
    }
    const access = await assertClientAccess({
      clientId: filing.clientId,
      actor,
      allowInactiveClient: actor.role === 'ADMIN',
    });
    actorStaffProfileId = access.assignment?.staffProfile?.id || null;
    routeHasActiveAssignment = actor.role === 'ADMIN' ? true : Boolean(access.assignment);
    scopedFiling = filing;
    scopedClient = filing.client;
  } else if (routeClientId) {
    if (clientId && clientId !== routeClientId) {
      throw new AppError(
        400,
        'CONFLICTING_CLIENT_FILTER',
        'Query clientId cannot differ from the requested client route parameter'
      );
    }
    const access = await assertClientAccess({
      clientId: routeClientId,
      actor,
      allowInactiveClient: actor.role === 'ADMIN',
    });
    actorStaffProfileId = access.assignment?.staffProfile?.id || null;
    routeHasActiveAssignment = actor.role === 'ADMIN' ? true : Boolean(access.assignment);
    scopedClient = {
      id: access.client.id,
      clientCode: access.client.clientCode,
      legalName: access.client.legalName,
      status: access.client.status,
    };
  } else {
    const staffCtx = await resolveStaffContextForActor(actor);
    actorStaffProfileId = staffCtx.staffProfileId;
  }

  const effectiveFilingId = routeFilingId || filingId || null;
  const effectiveClientId = routeFilingId ? scopedFiling.clientId : routeClientId || clientId || null;

  const baseScopeClauses = [];
  if (effectiveFilingId) {
    baseScopeClauses.push({ filingId: effectiveFilingId });
  }
  if (effectiveClientId) {
    baseScopeClauses.push({ clientId: effectiveClientId });
  }

  if (actor.role === 'STAFF') {
    baseScopeClauses.push({
      client: {
        status: { not: 'INACTIVE' },
        assignments: {
          some: {
            isActive: true,
            staffProfile: {
              userId: actor.id,
              user: { status: 'ACTIVE' },
            },
          },
        },
      },
    });
  }

  // Summary counts scope: excludes table-level search/status/priority/dueBucket/pagination;
  // for global directory, respects MY_TASKS / UNASSIGNED / taskType / explicit entity context filters.
  const summaryClauses = [...baseScopeClauses];
  if (!routeFilingId && !routeClientId) {
    if (scope === 'MY_TASKS') {
      if (actor.role === 'STAFF' && actorStaffProfileId) {
        summaryClauses.push({ assignedToId: actorStaffProfileId });
      } else if (actor.role === 'ADMIN') {
        summaryClauses.push({ createdById: actor.id });
      } else {
        summaryClauses.push({ id: '__none__' });
      }
    } else if (scope === 'UNASSIGNED') {
      summaryClauses.push({ assignedToId: null });
    }
    if (taskType === 'FILING_LINKED') {
      summaryClauses.push({ filingId: { not: null } });
    } else if (taskType === 'STANDALONE') {
      summaryClauses.push({ filingId: null });
    }
  }

  const countsScopeWhere = combineAndWhere(summaryClauses);

  const filterClauses = [...summaryClauses];
  if (routeFilingId || routeClientId) {
    if (scope === 'MY_TASKS') {
      if (actor.role === 'STAFF' && actorStaffProfileId) {
        filterClauses.push({ assignedToId: actorStaffProfileId });
      } else if (actor.role === 'ADMIN') {
        filterClauses.push({ createdById: actor.id });
      }
    } else if (scope === 'UNASSIGNED') {
      filterClauses.push({ assignedToId: null });
    }
    if (taskType === 'FILING_LINKED') {
      filterClauses.push({ filingId: { not: null } });
    } else if (taskType === 'STANDALONE') {
      filterClauses.push({ filingId: null });
    }
  }

  if (status && status !== 'ALL') {
    filterClauses.push({ status });
  }
  if (priority && priority !== 'ALL') {
    filterClauses.push({ priority });
  }
  if (assignedToId) {
    filterClauses.push({ assignedToId });
  }

  const dueWhere = buildDueBucketWhere(dueBucket);
  if (Object.keys(dueWhere).length > 0) {
    filterClauses.push(dueWhere);
  }

  if (search) {
    filterClauses.push({
      OR: [
        { title: { contains: search } },
        { description: { contains: search } },
        { client: { clientCode: { contains: search } } },
        { client: { legalName: { contains: search } } },
        { filing: { is: { filingPeriodKey: { contains: search } } } },
        { filing: { is: { periodLabel: { contains: search } } } },
        { filing: { is: { service: { code: { contains: search } } } } },
        { filing: { is: { service: { name: { contains: search } } } } },
      ],
    });
  }

  const where = combineAndWhere(filterClauses);
  const skip = (page - 1) * limit;

  const [total, rows, counts] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      include: TASK_INTERNAL_INCLUDE,
      orderBy: buildTaskOrderBy(sortBy, sortOrder),
      skip,
      take: limit,
    }),
    computeTaskSummaryCounts(countsScopeWhere),
  ]);

  return {
    ...(scopedFiling
      ? {
          filing: {
            id: scopedFiling.id,
            clientId: scopedFiling.clientId,
            filingPeriodKey: scopedFiling.filingPeriodKey,
            periodLabel: scopedFiling.periodLabel,
            financialYear: scopedFiling.financialYear,
            status: scopedFiling.status,
            service: scopedFiling.service,
          },
        }
      : {}),
    ...(scopedClient
      ? {
          client: {
            id: scopedClient.id,
            clientCode: scopedClient.clientCode,
            legalName: scopedClient.legalName,
            status: scopedClient.status,
          },
        }
      : {}),
    tasks: rows.map((row) =>
      formatTaskForActor(row, actor, {
        actorStaffProfileId,
        actorHasActiveAssignment: routeHasActiveAssignment,
      })
    ),
    counts,
    countsScope: routeFilingId
      ? 'FILING_SCOPE'
      : routeClientId
        ? 'CLIENT_SCOPE'
        : 'AUTHORIZED_DIRECTORY_SCOPE',
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getTaskById({ taskId, actor }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot access internal firm tasks');
  }

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: TASK_INTERNAL_INCLUDE,
  });

  if (!task) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this task');
    }
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }

  const access = await assertClientAccess({
    clientId: task.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const actorStaffProfileId = access.assignment?.staffProfile?.id || null;
  const actorHasActiveAssignment = actor.role === 'ADMIN' ? true : Boolean(access.assignment);

  const historyLogs = await prisma.auditLog.findMany({
    where: {
      entityType: 'Task',
      entityId: task.id,
      action: { in: TASK_HISTORY_AUDIT_ACTIONS },
    },
    include: {
      actor: {
        select: { id: true, fullName: true, email: true, role: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const availableTransitions = computeAvailableTaskTransitions({
    task,
    actorUserId: actor.id,
    actorRole: actor.role,
    actorStaffProfileId,
    actorHasActiveAssignment,
    clientStatus: task.client?.status || null,
    filingStatus: task.filing?.status || null,
  });

  return formatTaskForActor(task, actor, {
    actorStaffProfileId,
    actorHasActiveAssignment,
    availableTransitions,
    activityHistory: historyLogs,
  });
}

export async function getTaskHistory({ taskId, actor }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot access internal firm task history');
  }

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { id: true, clientId: true, status: true },
  });

  if (!task) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this task');
    }
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }

  await assertClientAccess({
    clientId: task.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const historyLogs = await prisma.auditLog.findMany({
    where: {
      entityType: 'Task',
      entityId: task.id,
      action: { in: TASK_HISTORY_AUDIT_ACTIONS },
    },
    include: {
      actor: {
        select: { id: true, fullName: true, email: true, role: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  return {
    taskId: task.id,
    status: task.status,
    history: historyLogs.map(formatTaskHistoryEntry),
  };
}

export async function updateTaskMetadata({ taskId, actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot modify tasks');
  }

  if (actor.role === 'STAFF' && payload.assignedToId !== undefined) {
    throw new AppError(403, 'FORBIDDEN', 'Staff cannot assign, reassign, or unassign task ownership');
  }

  const preTask = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      clientId: true,
      filingId: true,
      assignedToId: true,
    },
  });
  if (!preTask) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify this task');
    }
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }

  const preAssignedStaff = preTask.assignedToId
    ? await prisma.staffProfile.findUnique({
        where: { id: preTask.assignedToId },
        select: { id: true, userId: true },
      })
    : null;
  const preTargetStaff =
    payload.assignedToId !== undefined && payload.assignedToId !== null
      ? await prisma.staffProfile.findUnique({
          where: { id: payload.assignedToId },
          select: { id: true, userId: true },
        })
      : null;
  const actorStaffPre =
    actor.role === 'STAFF'
      ? await prisma.staffProfile.findUnique({
          where: { userId: actor.id },
          select: { id: true },
        })
      : null;

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        // Strict lock hierarchy: Client (L1) -> Users (sorted L5a) -> StaffProfiles (sorted L5b) -> ClientAssignment (L5c) -> Filing (L6) -> Task (L7)
        const client = await lockClientRow(tx, preTask.clientId);

        const lockedUsers = await lockUsersOrdered(tx, [
          actor.id,
          preAssignedStaff?.userId,
          preTargetStaff?.userId,
        ]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          actorStaffPre?.id,
          preTask.assignedToId,
          payload.assignedToId,
        ]);

        let actorStaffProfile = null;
        if (actor.role === 'STAFF') {
          if (client.status === 'INACTIVE') {
            throw new AppError(403, 'CLIENT_INACTIVE', 'Staff cannot edit tasks for an inactive client');
          }
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE' || actorUser.role !== 'STAFF') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          actorStaffProfile =
            (actorStaffPre ? lockedStaffProfiles.get(actorStaffPre.id) : null) ||
            (await lockStaffProfileByUserId(tx, actor.id));
          if (!actorStaffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for task operations');
          }
          const assignment = await lockActiveClientAssignment(tx, {
            clientId: client.id,
            staffProfileId: actorStaffProfile.id,
          });
          if (!assignment) {
            throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
          }
        } else {
          const adminUser = lockedUsers.get(actor.id);
          if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.role !== 'ADMIN') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Admin account is not active');
          }
          if (payload.assignedToId !== undefined && payload.assignedToId !== null) {
            await validateAndLockTargetAssignee(tx, {
              clientId: client.id,
              staffProfileId: payload.assignedToId,
              lockedUsers,
              lockedStaffProfiles,
              preExpectedUserId: preTargetStaff?.userId,
            });
          }
        }

        const filing = preTask.filingId ? await lockFilingRow(tx, preTask.filingId) : null;
        const existing = await lockTaskRow(tx, taskId);

        if (
          existing.clientId !== preTask.clientId ||
          (existing.filingId || null) !== (preTask.filingId || null) ||
          (existing.assignedToId || null) !== (preTask.assignedToId || null)
        ) {
          throw new AppError(
            409,
            'CONCURRENT_TASK_CONFLICT',
            'Task references changed concurrently. Please retry your request.'
          );
        }

        // Optimistic concurrency check
        const currentUpdatedAtMs = new Date(existing.updatedAt).getTime();
        if (currentUpdatedAtMs !== payload.expectedUpdatedAt.getTime()) {
          throw new AppError(
            409,
            'STALE_TASK_CONFLICT',
            'This task was modified by another request. Refresh the latest details and retry.'
          );
        }

        // Non-responsible STAFF denied before exposing task/parent state details
        if (actor.role === 'STAFF') {
          if (!existing.assignedToId || existing.assignedToId !== actorStaffProfile.id) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Only the currently responsible assigned staff member can edit this task'
            );
          }
          if (filing && !STAFF_EDITABLE_FILING_STATES.has(filing.status)) {
            throw new AppError(
              403,
              'FILING_LOCKED_FOR_STAFF_EDIT',
              `Staff cannot edit tasks while parent filing is ${filing.status}`
            );
          }
        }

        // Status & parent restrictions
        if (existing.status === 'DONE') {
          throw new AppError(409, 'TASK_TERMINAL', 'Completed (DONE) tasks cannot be edited');
        }
        if (existing.status === 'CANCELLED') {
          throw new AppError(409, 'TASK_CANCELLED', 'Cancelled tasks cannot be edited until reopened');
        }

        const parentError = resolveParentRestrictionError({
          clientStatus: client.status,
          filingStatus: filing?.status || null,
          actorRole: actor.role,
        });
        if (parentError) {
          throw parentError;
        }

        const nowMs = Date.now();
        const nextUpdatedAt = new Date(nowMs <= currentUpdatedAtMs ? currentUpdatedAtMs + 1 : nowMs);

        const updateData = {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
          ...(payload.dueDate !== undefined ? { dueDate: payload.dueDate } : {}),
          ...(payload.assignedToId !== undefined ? { assignedToId: payload.assignedToId } : {}),
          updatedAt: nextUpdatedAt,
        };

        const saved = await tx.task.update({
          where: { id: taskId },
          data: updateData,
          include: TASK_INTERNAL_INCLUDE,
        });

        const updatedFieldNames = Object.keys(updateData).filter((k) => k !== 'updatedAt');
        const assigneeChanged =
          payload.assignedToId !== undefined && payload.assignedToId !== (existing.assignedToId || null);
        const nonAssigneeFields = updatedFieldNames.filter((k) => k !== 'assignedToId');

        if (assigneeChanged) {
          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'TASK_ASSIGNED',
            entityType: 'Task',
            entityId: saved.id,
            clientId: saved.clientId,
            ipAddress,
            userAgent,
            metadata: {
              actionType: 'ASSIGN_TASK',
              previousAssignedToId: existing.assignedToId || null,
              newAssignedToId: saved.assignedToId || null,
              status: saved.status,
            },
            tx,
          });
        }

        if (nonAssigneeFields.length > 0 || !assigneeChanged) {
          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'TASK_UPDATED',
            entityType: 'Task',
            entityId: saved.id,
            clientId: saved.clientId,
            ipAddress,
            userAgent,
            metadata: {
              actionType: 'UPDATE_TASK',
              status: saved.status,
              updatedFields: nonAssigneeFields.length > 0 ? nonAssigneeFields : updatedFieldNames,
              previousPriority: existing.priority,
              newPriority: saved.priority,
            },
            tx,
          });
        }

        const availableTransitions = computeAvailableTaskTransitions({
          task: saved,
          actorUserId: actor.id,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          clientStatus: client.status,
          filingStatus: filing?.status || null,
        });

        return {
          saved,
          actorStaffProfileId: actorStaffProfile?.id || null,
          availableTransitions,
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return formatTaskForActor(updated.saved, actor, {
      actorStaffProfileId: updated.actorStaffProfileId,
      actorHasActiveAssignment: true,
      availableTransitions: updated.availableTransitions,
    });
  } catch (error) {
    handleTaskMutationErrors(error);
  }
}

export async function transitionTask({ taskId, actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot transition firm tasks');
  }

  const preTask = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      clientId: true,
      filingId: true,
      assignedToId: true,
    },
  });
  if (!preTask) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this task');
    }
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task record was not found');
  }

  const preAssignedStaff = preTask.assignedToId
    ? await prisma.staffProfile.findUnique({
        where: { id: preTask.assignedToId },
        select: { id: true, userId: true },
      })
    : null;
  const actorStaffPre =
    actor.role === 'STAFF'
      ? await prisma.staffProfile.findUnique({
          where: { userId: actor.id },
          select: { id: true },
        })
      : null;

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // Strict lock hierarchy: Client (L1) -> Users (sorted L5a) -> StaffProfiles (sorted L5b) -> ClientAssignment (sorted L5c) -> Filing (L6) -> Task (L7)
        const client = await lockClientRow(tx, preTask.clientId);

        const lockedUsers = await lockUsersOrdered(tx, [
          actor.id,
          preAssignedStaff?.userId,
        ]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          actorStaffPre?.id,
          preTask.assignedToId,
        ]);

        let actorStaffProfile = null;
        if (actor.role === 'STAFF') {
          if (client.status === 'INACTIVE') {
            throw new AppError(403, 'CLIENT_INACTIVE', 'Staff cannot transition tasks for an inactive client');
          }
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE' || actorUser.role !== 'STAFF') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          actorStaffProfile =
            (actorStaffPre ? lockedStaffProfiles.get(actorStaffPre.id) : null) ||
            (await lockStaffProfileByUserId(tx, actor.id));
          if (!actorStaffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for task operations');
          }
          const assignment = await lockActiveClientAssignment(tx, {
            clientId: client.id,
            staffProfileId: actorStaffProfile.id,
          });
          if (!assignment) {
            throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
          }
        } else {
          const adminUser = lockedUsers.get(actor.id);
          if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.role !== 'ADMIN') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Admin account is not active');
          }
        }

        // Lock existing assignee staff/assignment before Filing & Task if present
        let retainedAssigneeValid = true;
        if (preTask.assignedToId) {
          const check = await checkRetainedAssigneeInTx(tx, {
            clientId: client.id,
            assignedToId: preTask.assignedToId,
            lockedUsers,
            lockedStaffProfiles,
          });
          retainedAssigneeValid = check.valid;
        }

        const filing = preTask.filingId ? await lockFilingRow(tx, preTask.filingId) : null;
        const existing = await lockTaskRow(tx, taskId);

        if (
          existing.clientId !== preTask.clientId ||
          (existing.filingId || null) !== (preTask.filingId || null) ||
          (existing.assignedToId || null) !== (preTask.assignedToId || null)
        ) {
          throw new AppError(
            409,
            'CONCURRENT_TASK_CONFLICT',
            'Task references changed concurrently. Please refresh and retry.'
          );
        }

        if (existing.status !== payload.expectedCurrentStatus) {
          throw new AppError(
            409,
            'STALE_STATUS_CONFLICT',
            `Expected task status ${payload.expectedCurrentStatus}, but current status is ${existing.status}. Refresh and retry.`,
            {
              expectedCurrentStatus: payload.expectedCurrentStatus,
              actualCurrentStatus: existing.status,
            }
          );
        }

        const currentUpdatedAtMs = new Date(existing.updatedAt).getTime();
        if (currentUpdatedAtMs !== payload.expectedUpdatedAt.getTime()) {
          throw new AppError(
            409,
            'STALE_TASK_CONFLICT',
            'This task was modified by another request. Refresh the latest details and retry.'
          );
        }

        const prepared = validateAndPrepareTaskTransition({
          existing,
          client,
          filing,
          actor,
          actorStaffProfile,
          payload,
          reopenAssigneeCheck: { valid: true },
        });

        // On ADMIN reopen of a CANCELLED task, clear retained assignee automatically if that staff member
        // is no longer ACTIVE or actively assigned to this client so the task does not retain an invalid owner.
        const finalUpdateData = { ...prepared.updateData };
        const finalAuditMetadata = { ...prepared.auditMetadata };
        if (prepared.rule.isReopen && existing.assignedToId && !retainedAssigneeValid) {
          finalUpdateData.assignedToId = null;
          finalAuditMetadata.clearedIneligibleAssigneeId = existing.assignedToId;
        }

        const nowMs = Date.now();
        const nextUpdatedAt = new Date(nowMs <= currentUpdatedAtMs ? currentUpdatedAtMs + 1 : nowMs);

        const saved = await tx.task.update({
          where: { id: taskId },
          data: {
            ...finalUpdateData,
            updatedAt: nextUpdatedAt,
          },
          include: TASK_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'TASK_STATUS_CHANGED',
          entityType: 'Task',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: finalAuditMetadata,
          tx,
        });

        const historyLogs = await tx.auditLog.findMany({
          where: {
            entityType: 'Task',
            entityId: saved.id,
            action: { in: TASK_HISTORY_AUDIT_ACTIONS },
          },
          include: {
            actor: {
              select: { id: true, fullName: true, email: true, role: true },
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        const availableTransitions = computeAvailableTaskTransitions({
          task: saved,
          actorUserId: actor.id,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          clientStatus: client.status,
          filingStatus: filing?.status || null,
        });

        return {
          saved,
          actorStaffProfileId: actorStaffProfile?.id || null,
          availableTransitions,
          historyLogs,
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return formatTaskForActor(result.saved, actor, {
      actorStaffProfileId: result.actorStaffProfileId,
      actorHasActiveAssignment: true,
      availableTransitions: result.availableTransitions,
      activityHistory: result.historyLogs,
    });
  } catch (error) {
    handleTaskMutationErrors(error);
  }
}
