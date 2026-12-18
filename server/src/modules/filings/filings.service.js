import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { assertClientAccess } from '../clients/clients.access.js';
import { computeEffectiveEligibility } from '../clientServices/clientServices.service.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { syncOpenFilingDocumentRequestsOwnership } from '../documentRequests/documentRequests.service.js';
import { computeFilingDocumentAdvisory } from '../documents/documents.service.js';
import {
  FILING_HISTORY_INTERNAL_INCLUDE,
  FILING_INTERNAL_INCLUDE,
  formatFilingForActor,
  formatHistoryEntryForActor,
} from './filings.dto.js';
import {
  assertHistoricalPeriodWithinEnrollmentDates,
  assertNoOverlappingPeriod,
  getTodayUtcMidnight,
  resolveFilingPeriodForEnrollment,
  startOfUtcDayMs,
} from './filings.period.js';
import {
  ACTIVE_ASSIGNMENT_REQUIRED_STATES,
  computeAvailableTransitions,
  validateAndPrepareTransition,
} from './filings.transitions.js';

const STAFF_ASSIGNEE_REQUIRED_STATES = new Set(['IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE']);
const STAFF_EDIT_PREP_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);
const ADMIN_PRE_FILED_EDIT_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'UNDER_CA_REVIEW',
  'READY_TO_FILE',
  'CORRECTION_REQUIRED',
  'ON_HOLD',
]);
const OUTSTANDING_DEADLINE_EXCLUDED_STATUSES = ['FILED', 'COMPLETED', 'CANCELLED'];

function addUtcDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function handleFilingMutationErrors(error) {
  if (error?.code === 'P2002') {
    const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
    if (target.includes('clientServiceId') || target.includes('filingPeriodKey')) {
      throw new AppError(
        409,
        'DUPLICATE_FILING_PERIOD',
        'A filing for this client-service enrollment and period key already exists'
      );
    }
    throw new AppError(409, 'CONFLICT', 'Unique constraint violation prevented saving filing');
  }
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_FILING_CONFLICT',
      'Concurrent filing modification detected. Please retry your request.'
    );
  }
  throw error;
}

// Strict top-down lock hierarchy aligned with Batch 2:
// Client (L1) -> Service (L2) -> ChecklistTemplate (L3) -> ClientService (L4) -> Staff/Assignments/Users (L5) -> Filing (L6)

async function lockClientRow(tx, clientId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, status, clientCode, legalName FROM clients WHERE id = ${clientId} FOR UPDATE`;
  } else {
    const found = await tx.client.findUnique({
      where: { id: clientId },
      select: { id: true, status: true, clientCode: true, legalName: true },
    });
    rows = found ? [found] : [];
  }
  const client = Array.isArray(rows) ? rows[0] : null;
  if (!client) {
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }
  return client;
}

async function lockServiceRow(tx, serviceId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, code, name, defaultFrequency, isActive FROM services WHERE id = ${serviceId} FOR UPDATE`;
  } else {
    const found = await tx.service.findUnique({
      where: { id: serviceId },
      select: { id: true, code: true, name: true, defaultFrequency: true, isActive: true },
    });
    rows = found ? [found] : [];
  }
  const service = Array.isArray(rows) ? rows[0] : null;
  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Firm service was not found');
  }
  return { ...service, isActive: Boolean(service.isActive) };
}

async function lockChecklistTemplateRowIfPresent(tx, templateId) {
  if (!templateId) return null;
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, name, serviceId, isActive FROM checklist_templates WHERE id = ${templateId} FOR UPDATE`;
  } else {
    const found = await tx.checklistTemplate.findUnique({
      where: { id: templateId },
      select: { id: true, name: true, serviceId: true, isActive: true },
    });
    rows = found ? [found] : [];
  }
  const tpl = Array.isArray(rows) ? rows[0] : null;
  return tpl ? { ...tpl, isActive: Boolean(tpl.isActive) } : null;
}

async function lockClientServiceRow(tx, enrollmentId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, clientId, serviceId, checklistTemplateId, status, isActive, startDate, endDate FROM client_services WHERE id = ${enrollmentId} FOR UPDATE`;
  } else {
    const found = await tx.clientService.findUnique({
      where: { id: enrollmentId },
    });
    rows = found ? [found] : [];
  }
  const cs = Array.isArray(rows) ? rows[0] : null;
  if (!cs) {
    throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Client-service enrollment was not found');
  }
  return { ...cs, isActive: Boolean(cs.isActive) };
}

async function lockStaffProfileById(tx, staffProfileId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE id = ${staffProfileId} FOR UPDATE`;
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
    rows = await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE userId = ${userId} FOR UPDATE`;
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
    rows = await tx.$queryRaw`SELECT id, role, status, email, fullName FROM users WHERE id = ${userId} FOR UPDATE`;
  } else {
    const found = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true, email: true, fullName: true },
    });
    rows = found ? [found] : [];
  }
  return Array.isArray(rows) ? rows[0] || null : null;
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

async function validateAndLockAssignedStaff(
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
      'CONCURRENT_FILING_CONFLICT',
      'Selected staff profile changed concurrently. Please retry.'
    );
  }

  const staffUser =
    lockedUsers !== null ? lockedUsers.get(staff.userId) || null : await lockUserStatusRow(tx, staff.userId);
  if (!staffUser || staffUser.role !== 'STAFF' || staffUser.status !== 'ACTIVE') {
    throw new AppError(
      409,
      'STAFF_ACCOUNT_NOT_ACTIVE',
      'Only ACTIVE staff accounts can be assigned to a filing'
    );
  }

  const assignment = await tx.clientAssignment.findFirst({
    where: {
      clientId,
      staffProfileId: staff.id,
      isActive: true,
    },
    select: { id: true, assignmentRole: true },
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

async function evaluateAssignedStaffCheck(
  db,
  { clientId, assignedStaffId, lockedStaff = undefined, lockedStaffUser = undefined }
) {
  if (!assignedStaffId) {
    return {
      valid: false,
      status: 409,
      code: 'ASSIGNED_STAFF_REQUIRED',
      message: 'An active assigned staff member is required before moving into this stage',
    };
  }

  const staff =
    lockedStaff !== undefined
      ? lockedStaff
      : await db.staffProfile.findUnique({
          where: { id: assignedStaffId },
          select: { id: true, userId: true },
        });
  if (!staff) {
    return {
      valid: false,
      status: 409,
      code: 'STAFF_NOT_FOUND',
      message: 'Currently assigned staff profile was not found. Reassign an active staff member first.',
    };
  }

  const staffUser =
    lockedStaffUser !== undefined
      ? lockedStaffUser
      : await db.user.findUnique({
          where: { id: staff.userId },
          select: { id: true, role: true, status: true },
        });
  if (!staffUser || staffUser.role !== 'STAFF' || staffUser.status !== 'ACTIVE') {
    return {
      valid: false,
      status: 409,
      code: 'STAFF_ACCOUNT_NOT_ACTIVE',
      message: 'Currently assigned staff account is not active. Reassign an active staff member first.',
    };
  }

  const assignment = await db.clientAssignment.findFirst({
    where: {
      clientId,
      staffProfileId: staff.id,
      isActive: true,
    },
    select: { id: true, assignmentRole: true },
  });
  if (!assignment) {
    return {
      valid: false,
      status: 409,
      code: 'INVALID_STAFF_ASSIGNMENT',
      message: 'Currently assigned staff member no longer holds an active assignment on this client. Reassign an active staff member first.',
    };
  }

  return { valid: true, staff, staffUser, assignment };
}

async function evaluateReopenEligibility(
  db,
  {
    filing,
    client,
    service,
    enrollment,
    lockedStaff = undefined,
    lockedStaffUser = undefined,
    lockedReviewerUser = undefined,
  }
) {
  const recurrenceRule = await db.recurrenceRule.findUnique({
    where: { clientServiceId: enrollment.id },
  });
  const eligibility = computeEffectiveEligibility({
    ...enrollment,
    client,
    service,
    recurrenceRule,
  });

  if (!eligibility.isCurrentlyOperational) {
    return {
      valid: false,
      status: 409,
      code: 'ENROLLMENT_NOT_OPERATIONAL',
      message: `Cannot reopen filing unless client, service, and enrollment are currently OPERATIONAL (current state: ${eligibility.effectiveState}${eligibility.effectiveNote ? ` — ${eligibility.effectiveNote}` : ''})`,
    };
  }

  let willClearAssignedStaffId = null;
  let staffClearReason = null;
  if (filing.assignedStaffId) {
    const staffCheck = await evaluateAssignedStaffCheck(db, {
      clientId: client.id,
      assignedStaffId: filing.assignedStaffId,
      lockedStaff,
      lockedStaffUser,
    });
    if (!staffCheck.valid) {
      willClearAssignedStaffId = filing.assignedStaffId;
      staffClearReason = staffCheck.code || staffCheck.message;
    }
  }

  let willClearReviewerAdminId = null;
  let reviewerClearReason = null;
  if (filing.reviewerAdminId) {
    const reviewer =
      lockedReviewerUser !== undefined
        ? lockedReviewerUser
        : await db.user.findUnique({
            where: { id: filing.reviewerAdminId },
            select: { id: true, role: true, status: true },
          });
    if (!reviewer || reviewer.role !== 'ADMIN' || reviewer.status !== 'ACTIVE') {
      willClearReviewerAdminId = filing.reviewerAdminId;
      reviewerClearReason = !reviewer
        ? 'REVIEWER_NOT_FOUND'
        : reviewer.role !== 'ADMIN'
          ? 'REVIEWER_ROLE_CHANGED'
          : 'REVIEWER_INACTIVE';
    }
  }

  try {
    assertHistoricalPeriodWithinEnrollmentDates({
      filingPeriodKey: filing.filingPeriodKey,
      enrollment,
      conflictStatus: 409,
    });

    const existingFilings = await db.filing.findMany({
      where: { clientServiceId: enrollment.id },
      select: { id: true, filingPeriodKey: true, status: true },
    });
    assertNoOverlappingPeriod({
      candidateKey: filing.filingPeriodKey,
      existingFilings,
      excludeFilingId: filing.id,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return {
        valid: false,
        status: err.statusCode,
        code: err.code,
        message: err.message,
      };
    }
    throw err;
  }

  return {
    valid: true,
    willClearAssignedStaffId,
    staffClearReason,
    willClearReviewerAdminId,
    reviewerClearReason,
  };
}

async function loadAvailableTransitionsForFiling(
  db,
  {
    filing,
    actorRole,
    actorStaffProfileId = null,
    actorHasActiveAssignment = true,
    client = null,
    service = null,
    enrollment = null,
    lockedStaff = undefined,
    lockedStaffUser = undefined,
    lockedReviewerUser = undefined,
  }
) {
  if (actorRole === 'CLIENT') {
    return undefined;
  }

  if (!filing || filing.status === 'COMPLETED') {
    return [];
  }

  let assignedStaffCheck = null;
  const needsStaffInvariantCheck =
    ['READY_FOR_PREPARATION', 'IN_PREPARATION', 'UNDER_CA_REVIEW', 'CORRECTION_REQUIRED'].includes(filing.status) ||
    (filing.status === 'ON_HOLD' && ACTIVE_ASSIGNMENT_REQUIRED_STATES.has(filing.previousActiveStatus));

  if (needsStaffInvariantCheck && filing.assignedStaffId) {
    assignedStaffCheck = await evaluateAssignedStaffCheck(db, {
      clientId: filing.clientId,
      assignedStaffId: filing.assignedStaffId,
      lockedStaff,
      lockedStaffUser,
    });
  }

  let reopenCheck = null;
  if (filing.status === 'CANCELLED' && actorRole === 'ADMIN') {
    const resolvedClient = client || filing.client || (await db.client.findUnique({ where: { id: filing.clientId } }));
    const resolvedService = service || filing.service || (await db.service.findUnique({ where: { id: filing.serviceId } }));
    const resolvedEnrollment =
      enrollment || (await db.clientService.findUnique({ where: { id: filing.clientServiceId } }));

    if (resolvedClient && resolvedService && resolvedEnrollment) {
      reopenCheck = await evaluateReopenEligibility(db, {
        filing,
        client: resolvedClient,
        service: resolvedService,
        enrollment: resolvedEnrollment,
        lockedStaff,
        lockedStaffUser,
        lockedReviewerUser,
      });
    }
  }

  return computeAvailableTransitions({
    filing,
    actorRole,
    actorStaffProfileId,
    actorHasActiveAssignment,
    assignedStaffCheck,
    reopenCheck,
  });
}

async function validateAndLockReviewerAdmin(tx, reviewerAdminId) {
  const user = await lockUserStatusRow(tx, reviewerAdminId);
  if (!user) {
    throw new AppError(404, 'REVIEWER_NOT_FOUND', 'Selected reviewer Admin user was not found');
  }
  if (user.role !== 'ADMIN' || user.status !== 'ACTIVE') {
    throw new AppError(
      409,
      'INVALID_REVIEWER_ADMIN',
      'Designated reviewer must be an ACTIVE ADMIN user'
    );
  }
  return user;
}

async function lockFilingRow(tx, filingId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, clientId, serviceId, clientServiceId, checklistTemplateId, assignedStaffId, reviewerAdminId,
             filingPeriodKey, status, previousActiveStatus, priority, internalDueDate, statutoryDueDate,
             filedAt, completedAt, cancelledAt, notes, createdAt, updatedAt
      FROM filings WHERE id = ${filingId} FOR UPDATE`;
  } else {
    const found = await tx.filing.findUnique({ where: { id: filingId } });
    rows = found ? [found] : [];
  }
  const filing = Array.isArray(rows) ? rows[0] : null;
  if (!filing) {
    throw new AppError(404, 'FILING_NOT_FOUND', 'Filing record was not found');
  }
  return filing;
}

async function verifyActiveStaffActorInTx(tx, { actorId, clientId }) {
  const actorUser = await lockUserStatusRow(tx, actorId);
  if (!actorUser || actorUser.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  const staffProfile = await lockStaffProfileByUserId(tx, actorId);
  if (!staffProfile) {
    throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for filing operations');
  }
  const assignment = await tx.clientAssignment.findFirst({
    where: {
      clientId,
      staffProfileId: staffProfile.id,
      isActive: true,
    },
    select: { id: true, assignmentRole: true },
  });
  if (!assignment) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
  }
  return { actorUser, staffProfile, assignment };
}

function combineAndWhere(clauses) {
  const valid = clauses.filter((c) => c && Object.keys(c).length > 0);
  if (valid.length === 0) return {};
  if (valid.length === 1) return valid[0];
  return { AND: valid };
}

function buildFilingOrderBy(sortBy, sortOrder) {
  const dir = sortOrder === 'desc' ? 'desc' : 'asc';
  switch (sortBy) {
    case 'internalDueDate':
      return [{ internalDueDate: dir }, { createdAt: 'desc' }, { id: 'asc' }];
    case 'createdAt':
      return [{ createdAt: dir }, { id: 'asc' }];
    case 'updatedAt':
      return [{ updatedAt: dir }, { id: 'asc' }];
    case 'status':
      return [{ status: dir }, { statutoryDueDate: 'asc' }, { id: 'asc' }];
    case 'priority':
      return [{ priority: dir }, { statutoryDueDate: 'asc' }, { id: 'asc' }];
    case 'statutoryDueDate':
    default:
      return [{ statutoryDueDate: dir }, { createdAt: 'desc' }, { id: 'asc' }];
  }
}

function buildDueBucketWhere(dueBucket) {
  if (!dueBucket || dueBucket === 'ALL') return {};
  const todayMidnight = getTodayUtcMidnight();
  if (dueBucket === 'OVERDUE') {
    return {
      status: { notIn: OUTSTANDING_DEADLINE_EXCLUDED_STATUSES },
      statutoryDueDate: { lt: todayMidnight },
    };
  }
  if (dueBucket === 'DUE_7_DAYS') {
    const exclusiveUpperBound = addUtcDays(todayMidnight, 8);
    return {
      status: { notIn: OUTSTANDING_DEADLINE_EXCLUDED_STATUSES },
      statutoryDueDate: {
        gte: todayMidnight,
        lt: exclusiveUpperBound,
      },
    };
  }
  return {};
}

async function computeFilingSummaryCounts(scopeWhere) {
  const todayMidnight = getTodayUtcMidnight();
  const exclusiveUpperBound = addUtcDays(todayMidnight, 8);

  const [grouped, overdue, dueWithinSevenDays] = await Promise.all([
    prisma.filing.groupBy({
      by: ['status'],
      where: scopeWhere,
      _count: { _all: true },
    }),
    prisma.filing.count({
      where: combineAndWhere([
        scopeWhere,
        {
          status: { notIn: OUTSTANDING_DEADLINE_EXCLUDED_STATUSES },
          statutoryDueDate: { lt: todayMidnight },
        },
      ]),
    }),
    prisma.filing.count({
      where: combineAndWhere([
        scopeWhere,
        {
          status: { notIn: OUTSTANDING_DEADLINE_EXCLUDED_STATUSES },
          statutoryDueDate: { gte: todayMidnight, lt: exclusiveUpperBound },
        },
      ]),
    }),
  ]);

  const counts = {
    total: 0,
    active: 0,
    created: 0,
    awaitingDocuments: 0,
    readyForPreparation: 0,
    inPreparation: 0,
    underReview: 0,
    readyToFile: 0,
    filed: 0,
    completed: 0,
    onHold: 0,
    correctionRequired: 0,
    cancelled: 0,
    overdue,
    dueWithinSevenDays,
  };

  for (const row of grouped) {
    const n = row._count._all;
    counts.total += n;
    if (row.status !== 'COMPLETED' && row.status !== 'CANCELLED') {
      counts.active += n;
    }
    switch (row.status) {
      case 'CREATED':
        counts.created = n;
        break;
      case 'AWAITING_DOCUMENTS':
        counts.awaitingDocuments = n;
        break;
      case 'READY_FOR_PREPARATION':
        counts.readyForPreparation = n;
        break;
      case 'IN_PREPARATION':
        counts.inPreparation = n;
        break;
      case 'UNDER_CA_REVIEW':
        counts.underReview = n;
        break;
      case 'READY_TO_FILE':
        counts.readyToFile = n;
        break;
      case 'FILED':
        counts.filed = n;
        break;
      case 'COMPLETED':
        counts.completed = n;
        break;
      case 'ON_HOLD':
        counts.onHold = n;
        break;
      case 'CORRECTION_REQUIRED':
        counts.correctionRequired = n;
        break;
      case 'CANCELLED':
        counts.cancelled = n;
        break;
      default:
        break;
    }
  }

  return counts;
}

export async function createFiling({ actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal accounts cannot create filings');
  }

  if (actor.role === 'STAFF') {
    if (payload.assignedStaffId !== undefined) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Staff cannot assign another staff member or override responsibility during filing creation'
      );
    }
    if (payload.reviewerAdminId !== undefined) {
      throw new AppError(403, 'FORBIDDEN', 'Staff cannot specify a reviewer Admin during filing creation');
    }
  }

  const preEnrollment = await prisma.clientService.findUnique({
    where: { id: payload.clientServiceId },
    select: { id: true, clientId: true, serviceId: true, checklistTemplateId: true },
  });
  if (!preEnrollment) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this enrollment');
    }
    throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Client-service enrollment was not found');
  }

  const preTargetStaff =
    payload.assignedStaffId !== undefined && payload.assignedStaffId !== null
      ? await prisma.staffProfile.findUnique({
          where: { id: payload.assignedStaffId },
          select: { id: true, userId: true },
        })
      : null;

  try {
    const created = await prisma.$transaction(
      async (tx) => {
        // Strict lock hierarchy: Client (L1) -> Service (L2) -> ChecklistTemplate (L3) -> ClientService (L4) -> Users (L5a) -> StaffProfiles (L5b)
        const client = await lockClientRow(tx, preEnrollment.clientId);
        const service = await lockServiceRow(tx, preEnrollment.serviceId);
        await lockChecklistTemplateRowIfPresent(tx, preEnrollment.checklistTemplateId);
        const lockedEnrollment = await lockClientServiceRow(tx, preEnrollment.id);

        if (
          lockedEnrollment.clientId !== preEnrollment.clientId ||
          lockedEnrollment.serviceId !== preEnrollment.serviceId ||
          (lockedEnrollment.checklistTemplateId || null) !== (preEnrollment.checklistTemplateId || null)
        ) {
          throw new AppError(
            409,
            'CONCURRENT_FILING_CONFLICT',
            'Enrollment changed concurrently while preparing filing. Please retry.'
          );
        }

        const recurrenceRule = await tx.recurrenceRule.findUnique({
          where: { clientServiceId: lockedEnrollment.id },
        });

        const hydratedEnrollment = {
          ...lockedEnrollment,
          client,
          service,
          recurrenceRule,
        };

        // Lock L5a users (sorted ascending) before L5b staff_profiles (sorted ascending)
        const lockedUsers = await lockUsersOrdered(tx, [
          actor.id,
          preTargetStaff?.userId,
          payload.reviewerAdminId,
        ]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          payload.assignedStaffId,
        ]);

        // Revalidate actor permissions & client access inside the transaction
        let actorStaffProfile = null;
        let resolvedAssignedStaffId = null;
        let lockedAssignedStaff = undefined;
        let lockedAssignedStaffUser = undefined;
        let lockedReviewerUser = undefined;
        if (actor.role === 'STAFF') {
          if (client.status === 'INACTIVE') {
            throw new AppError(403, 'CLIENT_INACTIVE', 'Cannot create filings for an inactive client');
          }
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          const staffProfile = await lockStaffProfileByUserId(tx, actor.id);
          if (!staffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for filing operations');
          }
          const assignment = await tx.clientAssignment.findFirst({
            where: {
              clientId: client.id,
              staffProfileId: staffProfile.id,
              isActive: true,
            },
            select: { id: true, assignmentRole: true },
          });
          if (!assignment) {
            throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
          }
          actorStaffProfile = staffProfile;
          resolvedAssignedStaffId = staffProfile.id;
          lockedAssignedStaff = staffProfile;
          lockedAssignedStaffUser = actorUser;
        } else {
          // ADMIN path
          const adminUser = lockedUsers.get(actor.id);
          if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.role !== 'ADMIN') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Admin account is not active');
          }
          if (payload.assignedStaffId !== undefined && payload.assignedStaffId !== null) {
            const validatedStaff = await validateAndLockAssignedStaff(tx, {
              clientId: client.id,
              staffProfileId: payload.assignedStaffId,
              lockedUsers,
              lockedStaffProfiles,
              preExpectedUserId: preTargetStaff?.userId,
            });
            resolvedAssignedStaffId = validatedStaff.staff.id;
            lockedAssignedStaff = validatedStaff.staff;
            lockedAssignedStaffUser = validatedStaff.staffUser;
          }
          if (payload.reviewerAdminId !== undefined && payload.reviewerAdminId !== null) {
            const reviewerUser = lockedUsers.get(payload.reviewerAdminId);
            if (!reviewerUser) {
              throw new AppError(404, 'REVIEWER_NOT_FOUND', 'Selected reviewer Admin user was not found');
            }
            if (reviewerUser.role !== 'ADMIN' || reviewerUser.status !== 'ACTIVE') {
              throw new AppError(
                409,
                'INVALID_REVIEWER_ADMIN',
                'Designated reviewer must be an ACTIVE ADMIN user'
              );
            }
            lockedReviewerUser = reviewerUser;
          }
        }

        // Reuse Batch 2 effective operational eligibility
        const eligibility = computeEffectiveEligibility(hydratedEnrollment);
        if (!eligibility.isCurrentlyOperational) {
          throw new AppError(
            409,
            'ENROLLMENT_NOT_OPERATIONAL',
            `Only OPERATIONAL enrollments are eligible for new filings (current state: ${eligibility.effectiveState}${eligibility.effectiveNote ? ` — ${eligibility.effectiveNote}` : ''})`,
            {
              effectiveState: eligibility.effectiveState,
              effectiveNote: eligibility.effectiveNote,
            }
          );
        }

        // Canonical period validation + deterministic labels + enrollment effective window check
        const periodInfo = resolveFilingPeriodForEnrollment({
          rawKey: payload.filingPeriodKey,
          enrollment: hydratedEnrollment,
        });

        // Duplicate + cross-frequency overlap guard under the locked enrollment
        const existingFilings = await tx.filing.findMany({
          where: { clientServiceId: lockedEnrollment.id },
          select: { id: true, filingPeriodKey: true, status: true },
        });
        assertNoOverlappingPeriod({
          candidateKey: periodInfo.key,
          existingFilings,
        });

        const filing = await tx.filing.create({
          data: {
            clientId: client.id,
            serviceId: service.id,
            clientServiceId: lockedEnrollment.id,
            checklistTemplateId: lockedEnrollment.checklistTemplateId || null,
            assignedStaffId: resolvedAssignedStaffId,
            reviewerAdminId: payload.reviewerAdminId ?? null,
            filingPeriodKey: periodInfo.key,
            periodLabel: periodInfo.periodLabel,
            financialYear: periodInfo.financialYear,
            status: 'CREATED',
            previousActiveStatus: null,
            priority: payload.priority || 'MEDIUM',
            internalDueDate: payload.internalDueDate,
            statutoryDueDate: payload.statutoryDueDate,
            isRecurring: false,
            notes: payload.notes ?? null,
            createdById: actor.id,
          },
          include: FILING_INTERNAL_INCLUDE,
        });

        const initialHistory = await tx.filingStatusHistory.create({
          data: {
            filingId: filing.id,
            fromStatus: null,
            toStatus: 'CREATED',
            changedById: actor.id,
            reason: 'Initial manual filing created',
            metadata: {
              source: 'MANUAL_FILING_CREATION',
              filingPeriodKey: filing.filingPeriodKey,
              clientServiceId: filing.clientServiceId,
              checklistTemplateId: filing.checklistTemplateId || null,
            },
          },
          include: FILING_HISTORY_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'FILING_CREATED',
          entityType: 'Filing',
          entityId: filing.id,
          clientId: filing.clientId,
          ipAddress,
          userAgent,
          metadata: {
            clientServiceId: filing.clientServiceId,
            serviceId: filing.serviceId,
            serviceCode: service.code,
            checklistTemplateId: filing.checklistTemplateId || null,
            filingPeriodKey: filing.filingPeriodKey,
            financialYear: filing.financialYear,
            status: 'CREATED',
            priority: filing.priority,
            assignedStaffId: filing.assignedStaffId || null,
            reviewerAdminId: filing.reviewerAdminId || null,
            isRecurring: false,
          },
          tx,
        });

        const availableTransitions = await loadAvailableTransitionsForFiling(tx, {
          filing,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          client,
          service,
          enrollment: lockedEnrollment,
          lockedStaff: lockedAssignedStaff,
          lockedStaffUser: lockedAssignedStaffUser,
          lockedReviewerUser,
        });

        return { filing, initialHistory, availableTransitions };
      },
      { isolationLevel: 'Serializable' }
    );

    return formatFilingForActor(created.filing, actor.role, {
      history: [created.initialHistory],
      availableTransitions: created.availableTransitions,
    });
  } catch (error) {
    handleFilingMutationErrors(error);
  }
}

export async function listFilings({
  actor,
  routeClientId = null,
  page = 1,
  limit = 15,
  search = '',
  status = 'ALL',
  priority,
  clientId,
  serviceId,
  clientServiceId,
  assignedStaffId,
  reviewerAdminId,
  financialYear,
  dueBucket = 'ALL',
  sortBy = 'statutoryDueDate',
  sortOrder = 'asc',
}) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }

  let scopedClient = null;
  if (routeClientId) {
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
    scopedClient = access.client;
  }

  const effectiveClientId = routeClientId || clientId;

  // Enforce strict CLIENT privacy on query filters & sort keys
  if (actor.role === 'CLIENT') {
    if (
      priority !== undefined ||
      clientServiceId !== undefined ||
      assignedStaffId !== undefined ||
      reviewerAdminId !== undefined
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Client portal users cannot filter by priority, enrollment, assigned staff, or reviewer identifiers'
      );
    }
    if (sortBy === 'internalDueDate' || sortBy === 'priority') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Client portal users cannot sort by internal deadlines or internal priority'
      );
    }
  }

  const baseScopeClauses = [];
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
  } else if (actor.role === 'CLIENT') {
    baseScopeClauses.push({
      client: {
        status: { not: 'INACTIVE' },
        clientUsers: {
          some: {
            userId: actor.id,
            isActive: true,
            user: { status: 'ACTIVE' },
          },
        },
      },
    });
  }

  const scopeWhere = combineAndWhere(baseScopeClauses);

  const filterClauses = [];
  if (status && status !== 'ALL') {
    filterClauses.push({ status });
  }
  if (priority && priority !== 'ALL') {
    filterClauses.push({ priority });
  }
  if (serviceId) {
    filterClauses.push({ serviceId });
  }
  if (clientServiceId) {
    filterClauses.push({ clientServiceId });
  }
  if (assignedStaffId) {
    filterClauses.push({ assignedStaffId });
  }
  if (reviewerAdminId) {
    filterClauses.push({ reviewerAdminId });
  }
  if (financialYear) {
    filterClauses.push({ financialYear: financialYear.trim().toUpperCase() });
  }

  const dueWhere = buildDueBucketWhere(dueBucket);
  if (Object.keys(dueWhere).length > 0) {
    filterClauses.push(dueWhere);
  }

  if (search) {
    if (actor.role === 'CLIENT') {
      filterClauses.push({
        OR: [
          { filingPeriodKey: { contains: search } },
          { periodLabel: { contains: search } },
          { financialYear: { contains: search } },
          { service: { code: { contains: search } } },
          { service: { name: { contains: search } } },
        ],
      });
    } else {
      filterClauses.push({
        OR: [
          { filingPeriodKey: { contains: search } },
          { periodLabel: { contains: search } },
          { financialYear: { contains: search } },
          { client: { clientCode: { contains: search } } },
          { client: { legalName: { contains: search } } },
          { service: { code: { contains: search } } },
          { service: { name: { contains: search } } },
          { checklistTemplate: { is: { name: { contains: search } } } },
        ],
      });
    }
  }

  const where = combineAndWhere([scopeWhere, ...filterClauses]);
  const skip = (page - 1) * limit;

  const [total, rows, counts] = await Promise.all([
    prisma.filing.count({ where }),
    prisma.filing.findMany({
      where,
      include: FILING_INTERNAL_INCLUDE,
      orderBy: buildFilingOrderBy(sortBy, sortOrder),
      skip,
      take: limit,
    }),
    computeFilingSummaryCounts(scopeWhere),
  ]);

  return {
    ...(scopedClient
      ? {
          client: {
            id: scopedClient.id,
            clientCode: scopedClient.clientCode,
            legalName: scopedClient.legalName,
            ...(actor.role !== 'CLIENT' ? { status: scopedClient.status } : {}),
          },
        }
      : {}),
    filings: rows.map((row) => formatFilingForActor(row, actor.role)),
    counts,
    countsScope: routeClientId ? 'AUTHORIZED_CLIENT_SCOPE' : 'AUTHORIZED_BASE_SCOPE',
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getFilingById({ filingId, actor }) {
  const filing = await prisma.filing.findUnique({
    where: { id: filingId },
    include: {
      ...FILING_INTERNAL_INCLUDE,
      statusHistory: {
        include: FILING_HISTORY_INTERNAL_INCLUDE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!filing) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
    }
    throw new AppError(404, 'FILING_NOT_FOUND', 'Filing record was not found');
  }

  const access = await assertClientAccess({
    clientId: filing.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const [availableTransitions, documentCollectionSummary] = await Promise.all([
    loadAvailableTransitionsForFiling(prisma, {
      filing,
      actorRole: actor.role,
      actorStaffProfileId: access.assignment?.staffProfile?.id || null,
      actorHasActiveAssignment: Boolean(access.assignment),
    }),
    computeFilingDocumentAdvisory(prisma, filing.id),
  ]);

  return formatFilingForActor(filing, actor.role, {
    history: filing.statusHistory || [],
    availableTransitions,
    documentCollectionSummary: documentCollectionSummary || undefined,
  });
}

export async function getFilingHistory({ filingId, actor }) {
  const filing = await prisma.filing.findUnique({
    where: { id: filingId },
    select: {
      id: true,
      clientId: true,
      status: true,
    },
  });

  if (!filing) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
    }
    throw new AppError(404, 'FILING_NOT_FOUND', 'Filing record was not found');
  }

  await assertClientAccess({
    clientId: filing.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const entries = await prisma.filingStatusHistory.findMany({
    where: { filingId },
    include: FILING_HISTORY_INTERNAL_INCLUDE,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  return {
    filingId: filing.id,
    status: filing.status,
    history: entries.map((entry) => formatHistoryEntryForActor(entry, actor.role)),
  };
}

export async function updateFilingMetadata({ filingId, actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot modify filings');
  }

  if (actor.role === 'STAFF') {
    if (
      payload.statutoryDueDate !== undefined ||
      payload.assignedStaffId !== undefined ||
      payload.reviewerAdminId !== undefined
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Staff cannot modify statutory deadlines, assigned staff responsibility, or designated reviewer'
      );
    }
  }

  const preFiling = await prisma.filing.findUnique({
    where: { id: filingId },
    select: {
      id: true,
      clientId: true,
      serviceId: true,
      clientServiceId: true,
      checklistTemplateId: true,
      assignedStaffId: true,
      reviewerAdminId: true,
    },
  });
  if (!preFiling) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify this filing');
    }
    throw new AppError(404, 'FILING_NOT_FOUND', 'Filing record was not found');
  }

  const preAssignedStaff = preFiling.assignedStaffId
    ? await prisma.staffProfile.findUnique({
        where: { id: preFiling.assignedStaffId },
        select: { id: true, userId: true },
      })
    : null;
  const preTargetStaff =
    payload.assignedStaffId !== undefined && payload.assignedStaffId !== null
      ? await prisma.staffProfile.findUnique({
          where: { id: payload.assignedStaffId },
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
        // Strict lock hierarchy L1..L6:
        // Client (L1) -> Service (L2) -> ChecklistTemplate (L3) -> ClientService (L4) -> Users (L5a) -> StaffProfiles (L5b) -> Filing (L6)
        const client = await lockClientRow(tx, preFiling.clientId);
        const service = await lockServiceRow(tx, preFiling.serviceId);
        await lockChecklistTemplateRowIfPresent(tx, preFiling.checklistTemplateId);
        const lockedEnrollment = await lockClientServiceRow(tx, preFiling.clientServiceId);

        const lockedUsers = await lockUsersOrdered(tx, [
          actor.id,
          preAssignedStaff?.userId,
          preTargetStaff?.userId,
          preFiling.reviewerAdminId,
          payload.reviewerAdminId,
        ]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          actorStaffPre?.id,
          preFiling.assignedStaffId,
          payload.assignedStaffId,
        ]);

        let actorStaffProfile = null;
        if (actor.role === 'STAFF') {
          if (client.status === 'INACTIVE') {
            throw new AppError(403, 'CLIENT_INACTIVE', 'Cannot modify filings for an inactive client');
          }
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          actorStaffProfile =
            (actorStaffPre ? lockedStaffProfiles.get(actorStaffPre.id) : null) ||
            (await lockStaffProfileByUserId(tx, actor.id));
          if (!actorStaffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for filing operations');
          }
          const assignment = await tx.clientAssignment.findFirst({
            where: {
              clientId: client.id,
              staffProfileId: actorStaffProfile.id,
              isActive: true,
            },
            select: { id: true, assignmentRole: true },
          });
          if (!assignment) {
            throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
          }
        } else {
          const adminUser = lockedUsers.get(actor.id);
          if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.role !== 'ADMIN') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Admin account is not active');
          }
          if (payload.assignedStaffId !== undefined && payload.assignedStaffId !== null) {
            await validateAndLockAssignedStaff(tx, {
              clientId: client.id,
              staffProfileId: payload.assignedStaffId,
              lockedUsers,
              lockedStaffProfiles,
              preExpectedUserId: preTargetStaff?.userId,
            });
          }
          if (payload.reviewerAdminId !== undefined && payload.reviewerAdminId !== null) {
            const reviewerUser = lockedUsers.get(payload.reviewerAdminId);
            if (!reviewerUser) {
              throw new AppError(404, 'REVIEWER_NOT_FOUND', 'Selected reviewer Admin user was not found');
            }
            if (reviewerUser.role !== 'ADMIN' || reviewerUser.status !== 'ACTIVE') {
              throw new AppError(
                409,
                'INVALID_REVIEWER_ADMIN',
                'Designated reviewer must be an ACTIVE ADMIN user'
              );
            }
          }
        }

        const existing = await lockFilingRow(tx, filingId);

        if (
          existing.clientId !== preFiling.clientId ||
          existing.serviceId !== preFiling.serviceId ||
          existing.clientServiceId !== preFiling.clientServiceId ||
          (existing.assignedStaffId || null) !== (preFiling.assignedStaffId || null) ||
          (existing.reviewerAdminId || null) !== (preFiling.reviewerAdminId || null) ||
          (existing.checklistTemplateId || null) !== (preFiling.checklistTemplateId || null)
        ) {
          throw new AppError(
            409,
            'CONCURRENT_FILING_CONFLICT',
            'Filing references changed concurrently. Please retry your request.'
          );
        }

        // Optimistic concurrency token verification
        const currentUpdatedAtMs = new Date(existing.updatedAt).getTime();
        const expectedUpdatedAtMs = payload.expectedUpdatedAt.getTime();
        if (currentUpdatedAtMs !== expectedUpdatedAtMs) {
          throw new AppError(
            409,
            'STALE_FILING_CONFLICT',
            'This filing was modified by another request. Refresh the latest details and retry.'
          );
        }

        // State-specific lock checks
        if (existing.status === 'COMPLETED') {
          throw new AppError(409, 'FILING_TERMINAL', 'Completed filings are read-only and cannot be edited');
        }
        if (existing.status === 'CANCELLED') {
          throw new AppError(409, 'FILING_CANCELLED', 'Cancelled filings cannot be edited');
        }

        // Staff responsibility + state permissions
        if (actor.role === 'STAFF') {
          if (!existing.assignedStaffId || existing.assignedStaffId !== actorStaffProfile.id) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Only the currently responsible assigned staff member can edit this filing'
            );
          }

          if (existing.status === 'UNDER_CA_REVIEW' || existing.status === 'READY_TO_FILE' || existing.status === 'FILED') {
            throw new AppError(
              403,
              'FILING_LOCKED_FOR_STAFF_EDIT',
              `Staff cannot edit filing metadata while status is ${existing.status}`
            );
          }

          if (existing.status === 'ON_HOLD') {
            if (payload.priority !== undefined || payload.internalDueDate !== undefined) {
              throw new AppError(
                403,
                'FILING_FIELD_LOCKED_FOR_STATE',
                'Staff can only update internal notes while a filing is ON_HOLD'
              );
            }
          } else if (!STAFF_EDIT_PREP_STATES.has(existing.status)) {
            throw new AppError(
              403,
              'FILING_LOCKED_FOR_STAFF_EDIT',
              `Staff cannot edit filing metadata in status ${existing.status}`
            );
          }
        }

        // Admin state permissions
        if (actor.role === 'ADMIN') {
          if (existing.status === 'FILED') {
            if (
              payload.priority !== undefined ||
              payload.internalDueDate !== undefined ||
              payload.statutoryDueDate !== undefined ||
              payload.assignedStaffId !== undefined ||
              payload.reviewerAdminId !== undefined
            ) {
              throw new AppError(
                409,
                'FILING_POST_FILED_LOCKED',
                'After a filing is FILED, deadlines, priority, assignee, and reviewer are frozen (notes only)'
              );
            }
          } else if (!ADMIN_PRE_FILED_EDIT_STATES.has(existing.status)) {
            throw new AppError(409, 'FILING_STATE_LOCKED', `Metadata cannot be edited in status ${existing.status}`);
          }

          // Prevent clearing assignedStaffId when current state (or held previousActiveStatus) requires responsible staff
          const assigneeState =
            existing.status === 'ON_HOLD' ? existing.previousActiveStatus : existing.status;
          if (
            payload.assignedStaffId === null &&
            assigneeState &&
            STAFF_ASSIGNEE_REQUIRED_STATES.has(assigneeState)
          ) {
            throw new AppError(
              409,
              'ASSIGNED_STAFF_REQUIRED',
              `Cannot clear assigned staff while filing is in ${existing.status === 'ON_HOLD' ? `ON_HOLD (from ${assigneeState})` : assigneeState}`
            );
          }
        }

        // Combined deadline check against existing + updated fields
        const nextInternalDueDate =
          payload.internalDueDate !== undefined ? payload.internalDueDate : existing.internalDueDate;
        const nextStatutoryDueDate =
          payload.statutoryDueDate !== undefined ? payload.statutoryDueDate : existing.statutoryDueDate;
        if (startOfUtcDayMs(nextInternalDueDate) > startOfUtcDayMs(nextStatutoryDueDate)) {
          throw new AppError(
            400,
            'INVALID_DATE_RANGE',
            'Internal due date cannot be later than statutory due date'
          );
        }

        // Monotonic millisecond token to guarantee rapid consecutive mutations produce distinct updatedAt
        const nowMs = Date.now();
        const nextUpdatedAt = new Date(nowMs <= currentUpdatedAtMs ? currentUpdatedAtMs + 1 : nowMs);

        const updateData = {
          ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
          ...(payload.internalDueDate !== undefined ? { internalDueDate: payload.internalDueDate } : {}),
          ...(payload.statutoryDueDate !== undefined ? { statutoryDueDate: payload.statutoryDueDate } : {}),
          ...(payload.assignedStaffId !== undefined ? { assignedStaffId: payload.assignedStaffId } : {}),
          ...(payload.reviewerAdminId !== undefined ? { reviewerAdminId: payload.reviewerAdminId } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
          updatedAt: nextUpdatedAt,
        };

        const saved = await tx.filing.update({
          where: { id: filingId },
          data: updateData,
          include: FILING_INTERNAL_INCLUDE,
        });

        const updatedFieldNames = Object.keys(updateData).filter((k) => k !== 'updatedAt');
        const staffChanged =
          payload.assignedStaffId !== undefined && payload.assignedStaffId !== (existing.assignedStaffId || null);
        const nonStaffFields = updatedFieldNames.filter((k) => k !== 'assignedStaffId');

        if (staffChanged) {
          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'FILING_STAFF_ASSIGNED',
            entityType: 'Filing',
            entityId: saved.id,
            clientId: saved.clientId,
            ipAddress,
            userAgent,
            metadata: {
              previousAssignedStaffId: existing.assignedStaffId || null,
              newAssignedStaffId: saved.assignedStaffId || null,
              status: saved.status,
            },
            tx,
          });

          await syncOpenFilingDocumentRequestsOwnership(tx, {
            filing: saved,
            newAssignedStaffId: saved.assignedStaffId || null,
            actor,
            transferSource: saved.assignedStaffId ? 'FILING_REASSIGNMENT' : 'FILING_UNASSIGNMENT',
            ipAddress,
            userAgent,
          });
        }

        if (nonStaffFields.length > 0 || !staffChanged) {
          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'FILING_UPDATED',
            entityType: 'Filing',
            entityId: saved.id,
            clientId: saved.clientId,
            ipAddress,
            userAgent,
            metadata: {
              status: saved.status,
              updatedFields: nonStaffFields.length > 0 ? nonStaffFields : updatedFieldNames,
              previousPriority: existing.priority,
              newPriority: saved.priority,
              previousReviewerAdminId: existing.reviewerAdminId || null,
              newReviewerAdminId: saved.reviewerAdminId || null,
            },
            tx,
          });
        }

        const finalAssignedStaff = saved.assignedStaffId ? lockedStaffProfiles.get(saved.assignedStaffId) || undefined : null;
        const finalAssignedStaffUser = finalAssignedStaff
          ? lockedUsers.has(finalAssignedStaff.userId)
            ? lockedUsers.get(finalAssignedStaff.userId)
            : undefined
          : null;
        const finalReviewerUser = saved.reviewerAdminId
          ? lockedUsers.has(saved.reviewerAdminId)
            ? lockedUsers.get(saved.reviewerAdminId)
            : undefined
          : null;

        const availableTransitions = await loadAvailableTransitionsForFiling(tx, {
          filing: saved,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          client,
          service,
          enrollment: lockedEnrollment,
          lockedStaff: finalAssignedStaff,
          lockedStaffUser: finalAssignedStaffUser,
          lockedReviewerUser: finalReviewerUser,
        });

        return { saved, availableTransitions };
      },
      { isolationLevel: 'Serializable' }
    );

    return formatFilingForActor(updated.saved, actor.role, {
      availableTransitions: updated.availableTransitions,
    });
  } catch (error) {
    handleFilingMutationErrors(error);
  }
}

export async function transitionFiling({ filingId, actor, payload, ipAddress, userAgent }) {
  if (!actor || actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot execute filing status transitions');
  }

  const preFiling = await prisma.filing.findUnique({
    where: { id: filingId },
    select: {
      id: true,
      clientId: true,
      serviceId: true,
      clientServiceId: true,
      checklistTemplateId: true,
      assignedStaffId: true,
      reviewerAdminId: true,
    },
  });
  if (!preFiling) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
    }
    throw new AppError(404, 'FILING_NOT_FOUND', 'Filing record was not found');
  }

  const preAssignedStaff = preFiling.assignedStaffId
    ? await prisma.staffProfile.findUnique({
        where: { id: preFiling.assignedStaffId },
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
        // Strict lock hierarchy L1..L6:
        // Client (L1) -> Service (L2) -> ChecklistTemplate (L3) -> ClientService (L4) -> Users (L5a) -> StaffProfiles (L5b) -> Filing (L6)
        const client = await lockClientRow(tx, preFiling.clientId);
        const service = await lockServiceRow(tx, preFiling.serviceId);
        await lockChecklistTemplateRowIfPresent(tx, preFiling.checklistTemplateId);
        const lockedEnrollment = await lockClientServiceRow(tx, preFiling.clientServiceId);

        const lockedUsers = await lockUsersOrdered(tx, [
          actor.id,
          preAssignedStaff?.userId,
          preFiling.reviewerAdminId,
        ]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, [
          actorStaffPre?.id,
          preFiling.assignedStaffId,
        ]);

        let actorStaffProfile = null;
        if (actor.role === 'STAFF') {
          if (client.status === 'INACTIVE') {
            throw new AppError(403, 'CLIENT_INACTIVE', 'Cannot transition filings for an inactive client');
          }
          const actorUser = lockedUsers.get(actor.id);
          if (!actorUser || actorUser.status !== 'ACTIVE') {
            throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
          }
          actorStaffProfile =
            (actorStaffPre ? lockedStaffProfiles.get(actorStaffPre.id) : null) ||
            (await lockStaffProfileByUserId(tx, actor.id));
          if (!actorStaffProfile) {
            throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for filing operations');
          }
          const assignment = await tx.clientAssignment.findFirst({
            where: {
              clientId: client.id,
              staffProfileId: actorStaffProfile.id,
              isActive: true,
            },
            select: { id: true, assignmentRole: true },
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

        // L5 resolved references (already locked in deterministic sorted order)
        const lockedAssignedStaff = preFiling.assignedStaffId
          ? lockedStaffProfiles.get(preFiling.assignedStaffId) || undefined
          : null;
        const lockedAssignedStaffUser = lockedAssignedStaff
          ? lockedUsers.has(lockedAssignedStaff.userId)
            ? lockedUsers.get(lockedAssignedStaff.userId)
            : undefined
          : preFiling.assignedStaffId
            ? undefined
            : null;
        const lockedReviewerUser = preFiling.reviewerAdminId
          ? lockedUsers.has(preFiling.reviewerAdminId)
            ? lockedUsers.get(preFiling.reviewerAdminId)
            : undefined
          : null;

        // L6 lock on Filing row
        const existing = await lockFilingRow(tx, filingId);

        if (
          existing.clientId !== preFiling.clientId ||
          existing.serviceId !== preFiling.serviceId ||
          existing.clientServiceId !== preFiling.clientServiceId ||
          (existing.assignedStaffId || null) !== (preFiling.assignedStaffId || null) ||
          (existing.reviewerAdminId || null) !== (preFiling.reviewerAdminId || null) ||
          (existing.checklistTemplateId || null) !== (preFiling.checklistTemplateId || null)
        ) {
          throw new AppError(
            409,
            'CONCURRENT_FILING_CONFLICT',
            'Filing references changed concurrently. Please refresh and retry your request.'
          );
        }

        // Optimistic concurrency guards on both status and updatedAt
        if (existing.status !== payload.expectedCurrentStatus) {
          throw new AppError(
            409,
            'STALE_STATUS_CONFLICT',
            `Expected filing status ${payload.expectedCurrentStatus}, but current status is ${existing.status}. Refresh and retry.`,
            {
              expectedCurrentStatus: payload.expectedCurrentStatus,
              actualCurrentStatus: existing.status,
            }
          );
        }

        const currentUpdatedAtMs = new Date(existing.updatedAt).getTime();
        const expectedUpdatedAtMs = payload.expectedUpdatedAt.getTime();
        if (currentUpdatedAtMs !== expectedUpdatedAtMs) {
          throw new AppError(
            409,
            'STALE_FILING_CONFLICT',
            'This filing was modified by another request. Refresh the latest details and retry.'
          );
        }

        const assignedStaffCheck =
          existing.assignedStaffId || ACTIVE_ASSIGNMENT_REQUIRED_STATES.has(payload.toStatus)
            ? await evaluateAssignedStaffCheck(tx, {
                clientId: client.id,
                assignedStaffId: existing.assignedStaffId,
                lockedStaff: lockedAssignedStaff,
                lockedStaffUser: lockedAssignedStaffUser,
              })
            : null;

        const reopenCheck =
          existing.status === 'CANCELLED' && payload.toStatus === 'CREATED' && actor.role === 'ADMIN'
            ? await evaluateReopenEligibility(tx, {
                filing: existing,
                client,
                service,
                enrollment: lockedEnrollment,
                lockedStaff: lockedAssignedStaff,
                lockedStaffUser: lockedAssignedStaffUser,
                lockedReviewerUser,
              })
            : null;

        const prepared = validateAndPrepareTransition({
          existing,
          actor,
          actorStaffProfile,
          payload,
          assignedStaffCheck,
          reopenCheck,
        });

        let documentAdvisorySnapshot = null;
        if (existing.status === 'AWAITING_DOCUMENTS' && payload.toStatus === 'READY_FOR_PREPARATION') {
          documentAdvisorySnapshot = await computeFilingDocumentAdvisory(tx, existing.id);
          if (documentAdvisorySnapshot?.hasOutstandingDocuments) {
            prepared.historyMetadata = {
              ...(prepared.historyMetadata || {}),
              outstandingDocumentsAdvisory: {
                mandatoryOutstanding: documentAdvisorySnapshot.mandatoryOutstanding,
                pendingVerification: documentAdvisorySnapshot.pendingVerification,
                correctionRequired: documentAdvisorySnapshot.correctionRequired,
                warnings: documentAdvisorySnapshot.warnings,
              },
            };
            prepared.auditMetadata = {
              ...(prepared.auditMetadata || {}),
              outstandingDocumentsAdvisory: prepared.historyMetadata.outstandingDocumentsAdvisory,
            };
          }
        }

        const nowMs = Date.now();
        const nextUpdatedAt = new Date(nowMs <= currentUpdatedAtMs ? currentUpdatedAtMs + 1 : nowMs);

        const saved = await tx.filing.update({
          where: { id: filingId },
          data: {
            ...prepared.updateData,
            updatedAt: nextUpdatedAt,
          },
          include: FILING_INTERNAL_INCLUDE,
        });

        const historyEntry = await tx.filingStatusHistory.create({
          data: {
            filingId: saved.id,
            fromStatus: existing.status,
            toStatus: saved.status,
            changedById: actor.id,
            reason: prepared.historyReason,
            metadata: prepared.historyMetadata,
          },
          include: FILING_HISTORY_INTERNAL_INCLUDE,
        });

        const fullHistory = await tx.filingStatusHistory.findMany({
          where: { filingId: saved.id },
          include: FILING_HISTORY_INTERNAL_INCLUDE,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'FILING_STATUS_CHANGED',
          entityType: 'Filing',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: prepared.auditMetadata,
          tx,
        });

        if (
          existing.status === 'CANCELLED' &&
          saved.status === 'CREATED' &&
          (saved.assignedStaffId || null) !== (existing.assignedStaffId || null)
        ) {
          await syncOpenFilingDocumentRequestsOwnership(tx, {
            filing: saved,
            newAssignedStaffId: saved.assignedStaffId || null,
            actor,
            transferSource: 'FILING_REOPEN_AUTO_CLEAR',
            reason: prepared.historyReason || null,
            ipAddress,
            userAgent,
          });
        }

        const availableTransitions = await loadAvailableTransitionsForFiling(tx, {
          filing: saved,
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile?.id || null,
          actorHasActiveAssignment: true,
          client,
          service,
          enrollment: lockedEnrollment,
          lockedStaff: saved.assignedStaffId ? lockedAssignedStaff : null,
          lockedStaffUser: saved.assignedStaffId ? lockedAssignedStaffUser : null,
          lockedReviewerUser:
            !saved.reviewerAdminId
              ? null
              : prepared.updateData.reviewerAdminId && prepared.updateData.reviewerAdminId === actor.id
                ? lockedUsers.get(actor.id) || { id: actor.id, role: actor.role, status: actor.status }
                : lockedReviewerUser,
        });

        const finalDocSummary = await computeFilingDocumentAdvisory(tx, saved.id);

        return { saved, historyEntry, fullHistory, availableTransitions, documentCollectionSummary: finalDocSummary };
      },
      { isolationLevel: 'Serializable' }
    );

    return {
      filing: formatFilingForActor(result.saved, actor.role, {
        history: result.fullHistory,
        availableTransitions: result.availableTransitions,
        documentCollectionSummary: result.documentCollectionSummary || undefined,
      }),
      historyEntry: formatHistoryEntryForActor(result.historyEntry, actor.role),
    };
  } catch (error) {
    handleFilingMutationErrors(error);
  }
}
