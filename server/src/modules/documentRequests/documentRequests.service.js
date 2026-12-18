import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { assertClientAccess } from '../clients/clients.access.js';
import { getTodayUtcMidnight } from '../filings/filings.period.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import {
  computeExceptionalCancelInfo,
  DOCUMENT_REQUEST_HISTORY_AUDIT_ACTIONS,
  DOCUMENT_REQUEST_INTERNAL_INCLUDE,
  formatDocumentRequestForActor,
  formatDocumentRequestHistoryEntry,
  NON_TERMINAL_DOCUMENT_REQUEST_STATUSES,
  resolveRequestResponsibilityState,
  STAFF_CREATABLE_FILING_STATES,
  STAFF_EDITABLE_FILING_STATES,
} from './documentRequests.dto.js';
import {
  deriveSynchronizedDocumentRequestStatus,
  validateExplicitCollectionCompletion,
} from './documentRequests.status.js';
import { normalizeTitleKey } from './documentRequests.validation.js';

function addUtcDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function handleDocumentRequestMutationErrors(error) {
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_DOCUMENT_REQUEST_CONFLICT',
      'Concurrent document request modification detected. Please retry your request.'
    );
  }
  if (error?.code === 'P2025') {
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }
  throw error;
}

// Strict top-down lock hierarchy aligned with Batch 3/4/5:
// Client (L1) -> ChecklistTemplate (L3) -> Users (sorted L5a) -> StaffProfiles (sorted L5b) ->
// ClientAssignments (sorted L5c) -> Filing (L6) -> DocumentRequest (L7) -> RequestItems (L8)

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

async function lockChecklistTemplateRow(tx, templateId) {
  if (!templateId) return null;
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, serviceId, name, isActive
      FROM checklist_templates
      WHERE id = ${templateId}
      FOR SHARE`;
  } else {
    const found = await tx.checklistTemplate.findUnique({
      where: { id: templateId },
      select: { id: true, serviceId: true, name: true, isActive: true },
    });
    rows = found ? [found] : [];
  }
  const tpl = Array.isArray(rows) ? rows[0] : null;
  return tpl ? { ...tpl, isActive: Boolean(tpl.isActive) } : null;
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

async function lockUsersOrdered(tx, userIds) {
  const uniqueSorted = [...new Set((userIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSorted) {
    map.set(id, await lockUserStatusRow(tx, id));
  }
  return map;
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

async function lockStaffProfilesOrdered(tx, staffProfileIds) {
  const uniqueSorted = [...new Set((staffProfileIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSorted) {
    map.set(id, await lockStaffProfileById(tx, id));
  }
  return map;
}

async function lockClientAssignmentsForClient(tx, clientId) {
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw`
      SELECT id, clientId, staffProfileId, assignmentRole, isActive
      FROM client_assignments
      WHERE clientId = ${clientId} AND isActive = true
      ORDER BY id ASC
      FOR SHARE`;
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      isActive: Boolean(row.isActive),
    }));
  }
  return tx.clientAssignment.findMany({
    where: { clientId, isActive: true },
    orderBy: { id: 'asc' },
    select: { id: true, clientId: true, staffProfileId: true, assignmentRole: true, isActive: true },
  });
}

async function lockFilingRowExclusive(tx, filingId) {
  if (!filingId) return null;
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, clientId, serviceId, checklistTemplateId, assignedStaffId, status, filingPeriodKey
      FROM filings
      WHERE id = ${filingId}
      FOR UPDATE`;
  } else {
    const found = await tx.filing.findUnique({
      where: { id: filingId },
      select: {
        id: true,
        clientId: true,
        serviceId: true,
        checklistTemplateId: true,
        assignedStaffId: true,
        status: true,
        filingPeriodKey: true,
      },
    });
    rows = found ? [found] : [];
  }
  const filing = Array.isArray(rows) ? rows[0] : null;
  if (!filing) {
    throw new AppError(404, 'FILING_NOT_FOUND', 'Parent compliance filing was not found');
  }
  return filing;
}

async function lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing = false } = {}) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`
      SELECT id, clientId, filingId, assignedStaffId, checklistTemplateId, title, instructions,
             dueDate, status, cancelledAt, completedAt, completedById, waiverDetails,
             createdById, createdAt, updatedAt
      FROM document_requests
      WHERE id = ${requestId}
      FOR UPDATE`;
  } else {
    const found = await tx.documentRequest.findUnique({ where: { id: requestId } });
    rows = found ? [found] : [];
  }
  const req = Array.isArray(rows) ? rows[0] : null;
  if (!req) {
    if (forbiddenOnMissing) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
    }
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }
  return req;
}

async function lockRequestItemsForParent(tx, documentRequestId) {
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw`
      SELECT id, documentRequestId, checklistItemId, title, description, acceptedFormats,
             maxFileSizeMb, dueDate, isMandatory, sortOrder, status, createdAt, updatedAt
      FROM request_items
      WHERE documentRequestId = ${documentRequestId}
      ORDER BY sortOrder ASC, createdAt ASC, id ASC
      FOR UPDATE`;
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      isMandatory: Boolean(row.isMandatory),
    }));
  }
  return tx.requestItem.findMany({
    where: { documentRequestId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
}

async function verifyActiveStaffActorInTx(tx, { actorId, clientId, assignments, lockedStaffProfiles, lockedUsers }) {
  const actorUser = lockedUsers?.get(actorId) || (await lockUserStatusRow(tx, actorId));
  if (!actorUser || actorUser.status !== 'ACTIVE' || actorUser.role !== 'STAFF') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }

  let staffProfile = null;
  for (const sp of lockedStaffProfiles?.values() || []) {
    if (sp?.userId === actorId) {
      staffProfile = sp;
      break;
    }
  }
  if (!staffProfile) {
    staffProfile = await tx.staffProfile.findUnique({
      where: { userId: actorId },
      select: { id: true, userId: true },
    });
  }
  if (!staffProfile) {
    throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for document request operations');
  }

  const activeAssignment = (assignments || []).find(
    (a) => a.isActive && a.staffProfileId === staffProfile.id
  );
  if (!activeAssignment) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
  }

  return { actorUser, staffProfile, assignment: activeAssignment };
}

function assertStaffParentFilingCreateEligible(filing, actorStaffProfileId) {
  if (filing.status === 'COMPLETED') {
    throw new AppError(409, 'PARENT_FILING_COMPLETED', 'Cannot create document requests on a completed filing');
  }
  if (filing.status === 'CANCELLED') {
    throw new AppError(409, 'PARENT_FILING_CANCELLED', 'Cannot create document requests on a cancelled filing');
  }
  if (filing.status === 'ON_HOLD') {
    throw new AppError(409, 'FILING_ON_HOLD', 'Cannot create new document requests while the parent filing is ON_HOLD');
  }
  if (!STAFF_CREATABLE_FILING_STATES.has(filing.status)) {
    throw new AppError(
      403,
      'FILING_LOCKED_FOR_STAFF_EDIT',
      `Cannot create document requests while the parent filing is in ${filing.status.replace(/_/g, ' ')} state`
    );
  }
  if (!filing.assignedStaffId) {
    throw new AppError(
      409,
      'FILING_STAFF_UNASSIGNED',
      'An eligible staff member must be assigned to this filing by Admin before document requests can be created'
    );
  }
  if (filing.assignedStaffId !== actorStaffProfileId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the staff member currently assigned to this filing can create filing-specific document requests'
    );
  }
}

function assertStaffRequestMutateEligible({
  existing,
  client,
  filing,
  actorStaffProfileId,
  allowedRequestStatuses = ['OPEN', 'PARTIALLY_SUBMITTED'],
  allowedFilingStates = STAFF_EDITABLE_FILING_STATES,
}) {
  if (client.status === 'INACTIVE') {
    throw new AppError(403, 'CLIENT_INACTIVE', 'Cannot modify document requests for an inactive client');
  }
  if (!allowedRequestStatuses.includes(existing.status)) {
    const code =
      existing.status === 'CANCELLED'
        ? 'DOCUMENT_REQUEST_CANCELLED'
        : existing.status === 'COMPLETED'
          ? 'DOCUMENT_REQUEST_COMPLETED'
          : 'REQUEST_NOT_EDITABLE_IN_STATUS';
    throw new AppError(
      409,
      code,
      `Document request cannot be modified in ${existing.status.replace(/_/g, ' ')} state`
    );
  }
  if (filing) {
    if (filing.status === 'COMPLETED') {
      throw new AppError(409, 'PARENT_FILING_COMPLETED', 'Parent filing is completed and locked');
    }
    if (filing.status === 'CANCELLED') {
      throw new AppError(409, 'PARENT_FILING_CANCELLED', 'Parent filing is cancelled and locked');
    }
    if (!allowedFilingStates.has(filing.status)) {
      if (filing.status === 'ON_HOLD') {
        throw new AppError(409, 'FILING_ON_HOLD', 'Cannot perform this action while the parent filing is ON_HOLD');
      }
      throw new AppError(
        403,
        'FILING_LOCKED_FOR_STAFF_EDIT',
        `Document requests cannot be edited while the parent filing is in ${filing.status.replace(/_/g, ' ')} state`
      );
    }
    if (!filing.assignedStaffId) {
      throw new AppError(
        409,
        'FILING_STAFF_UNASSIGNED',
        'Parent filing has no assigned staff member. Admin must reassign the filing first.'
      );
    }
    if (filing.assignedStaffId !== actorStaffProfileId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the currently assigned filing staff member can modify this document request'
      );
    }
  }

  if (!existing.assignedStaffId || existing.assignedStaffId !== actorStaffProfileId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the currently responsible staff member can modify this document request'
    );
  }
}

async function assertNoDuplicateFilingChecklistItems(tx, { filingId, checklistItemIds, excludeRequestId = null }) {
  const uniqueIds = [...new Set((checklistItemIds || []).filter(Boolean))];
  if (!filingId || uniqueIds.length === 0) return;

  const conflicts = await tx.requestItem.findMany({
    where: {
      checklistItemId: { in: uniqueIds },
      documentRequest: {
        filingId,
        status: { not: 'CANCELLED' },
        ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      },
    },
    select: {
      checklistItemId: true,
      title: true,
      documentRequest: {
        select: {
          id: true,
          title: true,
        },
      },
    },
  });

  if (conflicts.length > 0) {
    throw new AppError(
      409,
      'DUPLICATE_FILING_CHECKLIST_ITEMS',
      'One or more checklist requirements already exist in an active request for this filing',
      conflicts.map((c) => ({
        checklistItemId: c.checklistItemId,
        title: c.title,
        existingDocumentRequestId: c.documentRequest.id,
        existingRequestTitle: c.documentRequest.title,
      }))
    );
  }
}

function advanceMonotonicUpdatedAt(currentUpdatedAt) {
  const currentMs = new Date(currentUpdatedAt).getTime();
  const nowMs = Date.now();
  return new Date(nowMs <= currentMs ? currentMs + 1 : nowMs);
}

function assertOptimisticTimestamp(existing, expectedUpdatedAt) {
  if (new Date(existing.updatedAt).getTime() !== expectedUpdatedAt.getTime()) {
    throw new AppError(
      409,
      'STALE_DOCUMENT_REQUEST_CONFLICT',
      'This document request was modified by another request. Refresh the latest details and retry.'
    );
  }
}

async function normalizeRequestItemOrders(tx, documentRequestId, orderedIds) {
  const existing = await tx.requestItem.findMany({
    where: { documentRequestId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, sortOrder: true },
  });
  const targetIds = orderedIds || existing.map((i) => i.id);
  const currentMap = new Map(existing.map((i) => [i.id, i.sortOrder]));

  for (let idx = 0; idx < targetIds.length; idx += 1) {
    const id = targetIds[idx];
    if (currentMap.get(id) !== idx) {
      await tx.requestItem.update({
        where: { id },
        data: { sortOrder: idx },
      });
    }
  }
}

/**
 * Synchronizes ownership of all non-terminal filing-linked document requests when the parent Filing's
 * assignedStaffId changes or is cleared inside the caller's Serializable transaction (Filing L6 -> DocumentRequest L7).
 */
export async function syncOpenFilingDocumentRequestsOwnership(
  tx,
  { filing, newAssignedStaffId, actor, transferSource, reason = null, ipAddress = null, userAgent = null }
) {
  if (!tx?.documentRequest || typeof tx.documentRequest.findMany !== 'function') {
    return [];
  }

  let openRequests;
  if (typeof tx.$queryRaw === 'function') {
    openRequests = await tx.$queryRaw`
      SELECT id, clientId, filingId, assignedStaffId, updatedAt, status
      FROM document_requests
      WHERE filingId = ${filing.id} AND status IN ('OPEN', 'PARTIALLY_SUBMITTED', 'UNDER_REVIEW')
      ORDER BY id ASC
      FOR UPDATE`;
  } else {
    openRequests = await tx.documentRequest.findMany({
      where: {
        filingId: filing.id,
        status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
      },
      orderBy: { id: 'asc' },
    });
  }

  const targetStaffId = newAssignedStaffId || null;
  const updatedIds = [];

  for (const req of Array.isArray(openRequests) ? openRequests : []) {
    const previousStaffId = req.assignedStaffId || null;
    if (previousStaffId === targetStaffId) {
      continue;
    }

    const nextUpdatedAt = advanceMonotonicUpdatedAt(req.updatedAt);
    await tx.documentRequest.update({
      where: { id: req.id },
      data: {
        assignedStaffId: targetStaffId,
        updatedAt: nextUpdatedAt,
      },
    });

    await recordAuditEvent({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DOCUMENT_REQUEST_REASSIGNED',
      entityType: 'DocumentRequest',
      entityId: req.id,
      clientId: req.clientId,
      ipAddress,
      userAgent,
      metadata: {
        documentRequestId: req.id,
        previousAssignedStaffId: previousStaffId,
        newAssignedStaffId: targetStaffId,
        parentFilingId: filing.id,
        transferSource,
        ...(reason ? { reason } : {}),
      },
      tx,
    });

    updatedIds.push(req.id);
  }

  return updatedIds;
}

async function resolveVisibleBaseWhere({ actor, fixedClientId = null, fixedFilingId = null, query }) {
  if (actor.role === 'CLIENT') {
    if (query.assignedStaffId || query.scope === 'MY_REQUESTS' || query.assignmentRequired) {
      throw new AppError(403, 'FORBIDDEN', 'Internal document request filters are not available to Client accounts');
    }
  }

  if (fixedClientId && query.clientId && query.clientId !== fixedClientId) {
    throw new AppError(400, 'CONFLICTING_CLIENT_FILTER', 'Query clientId conflicts with route clientId');
  }
  if (fixedFilingId && query.filingId && query.filingId !== fixedFilingId) {
    throw new AppError(400, 'CONFLICTING_FILING_FILTER', 'Query filingId conflicts with route filingId');
  }

  let actorStaffProfileId = null;
  const scopeClauses = [];

  if (fixedClientId) scopeClauses.push({ clientId: fixedClientId });
  if (fixedFilingId) scopeClauses.push({ filingId: fixedFilingId });

  if (actor.role === 'STAFF') {
    const sp = await prisma.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!sp) {
      return { empty: true, actorStaffProfileId: null, baseWhere: null };
    }
    actorStaffProfileId = sp.id;
    scopeClauses.push({
      client: {
        status: { not: 'INACTIVE' },
        assignments: {
          some: {
            staffProfileId: sp.id,
            isActive: true,
          },
        },
      },
    });
  } else if (actor.role === 'CLIENT') {
    scopeClauses.push({
      client: {
        status: { not: 'INACTIVE' },
        clientUsers: {
          some: {
            userId: actor.id,
            isActive: true,
          },
        },
      },
    });
  }

  if (!fixedClientId && query.clientId) scopeClauses.push({ clientId: query.clientId });
  if (!fixedFilingId && query.filingId) scopeClauses.push({ filingId: query.filingId });
  if (query.requestType === 'FILING_SPECIFIC') scopeClauses.push({ filingId: { not: null } });
  if (query.requestType === 'CLIENT_GENERAL') scopeClauses.push({ filingId: null });
  if (query.assignedStaffId) scopeClauses.push({ assignedStaffId: query.assignedStaffId });
  if (actor.role === 'STAFF' && query.scope === 'MY_REQUESTS') {
    scopeClauses.push({ assignedStaffId: actorStaffProfileId });
  }
  if (actor.role === 'ADMIN' && query.scope === 'MY_REQUESTS') {
    scopeClauses.push({ createdById: actor.id });
  }

  return {
    empty: false,
    actorStaffProfileId,
    baseWhere: scopeClauses.length > 0 ? { AND: scopeClauses } : {},
  };
}

function buildFilterClauses(query, todayUtc) {
  const clauses = [];
  if (query.status && query.status !== 'ALL') {
    clauses.push({ status: query.status });
  }
  if (query.dueBucket === 'OVERDUE') {
    clauses.push({
      status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
      dueDate: { lt: todayUtc },
    });
  } else if (query.dueBucket === 'DUE_7_DAYS') {
    clauses.push({
      status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
      dueDate: {
        gte: todayUtc,
        lt: addUtcDays(todayUtc, 8),
      },
    });
  } else if (query.dueBucket === 'NO_DUE_DATE') {
    clauses.push({ dueDate: null });
  }

  if (query.search) {
    const s = query.search;
    clauses.push({
      OR: [
        { title: { contains: s } },
        { instructions: { contains: s } },
        { client: { clientCode: { contains: s } } },
        { client: { legalName: { contains: s } } },
        { filing: { filingPeriodKey: { contains: s } } },
        { filing: { periodLabel: { contains: s } } },
        { filing: { service: { name: { contains: s } } } },
        { filing: { service: { code: { contains: s } } } },
        { items: { some: { title: { contains: s } } } },
      ],
    });
  }
  return clauses;
}

function buildOrderBy(sortBy, sortOrder) {
  const dir = sortOrder === 'desc' ? 'desc' : 'asc';
  if (sortBy === 'dueDate') {
    return [{ dueDate: dir }, { createdAt: 'desc' }, { id: 'asc' }];
  }
  if (sortBy === 'status') {
    return [{ status: dir }, { createdAt: 'desc' }, { id: 'asc' }];
  }
  if (sortBy === 'updatedAt') {
    return [{ updatedAt: dir }, { id: 'asc' }];
  }
  return [{ createdAt: dir }, { id: 'asc' }];
}

function computeDirectoryCounts(rows, actorRole, todayUtc) {
  const counts = {
    total: rows.length,
    open: 0,
    partiallySubmitted: 0,
    underReview: 0,
    completed: 0,
    cancelled: 0,
    overdue: 0,
    totalRequirements: 0,
    mandatoryRequirements: 0,
    optionalRequirements: 0,
    overdueRequirements: 0,
    ...(actorRole !== 'CLIENT' ? { assignmentRequired: 0 } : {}),
  };

  for (const row of rows) {
    if (row.status === 'OPEN') counts.open += 1;
    else if (row.status === 'PARTIALLY_SUBMITTED') counts.partiallySubmitted += 1;
    else if (row.status === 'UNDER_REVIEW') counts.underReview += 1;
    else if (row.status === 'COMPLETED') counts.completed += 1;
    else if (row.status === 'CANCELLED') counts.cancelled += 1;

    const isNonTerminal = NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(row.status);
    if (isNonTerminal && row.dueDate && new Date(row.dueDate).getTime() < todayUtc.getTime()) {
      counts.overdue += 1;
    }

    if (actorRole !== 'CLIENT') {
      const resp = resolveRequestResponsibilityState(row);
      if (resp.needsAssignmentRecovery) {
        counts.assignmentRequired += 1;
      }
    }

    if (isNonTerminal) {
      for (const item of row.items || []) {
        counts.totalRequirements += 1;
        if (item.isMandatory) counts.mandatoryRequirements += 1;
        else counts.optionalRequirements += 1;

        const effectiveDue = item.dueDate || row.dueDate || null;
        if (
          item.status !== 'ACCEPTED' &&
          effectiveDue &&
          new Date(effectiveDue).getTime() < todayUtc.getTime()
        ) {
          counts.overdueRequirements += 1;
        }
      }
    }
  }

  return counts;
}

export async function listDocumentRequests({ actor, query, fixedClientId = null, fixedFilingId = null, countsScope = 'AUTHORIZED_DIRECTORY_SCOPE' }) {
  const todayUtc = getTodayUtcMidnight();

  let scopedContext = {};
  if (fixedClientId) {
    const access = await assertClientAccess({ clientId: fixedClientId, actor, allowInactiveClient: actor.role === 'ADMIN' });
    scopedContext.client = {
      id: access.client.id,
      clientCode: access.client.clientCode,
      legalName: access.client.legalName,
      ...(actor.role === 'CLIENT' ? {} : { status: access.client.status }),
    };
  }
  if (fixedFilingId) {
    const filing = await prisma.filing.findUnique({
      where: { id: fixedFilingId },
      include: {
        client: { select: { id: true, clientCode: true, legalName: true, status: true } },
        service: { select: { id: true, code: true, name: true, category: true } },
      },
    });
    if (!filing) {
      if (actor.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this compliance filing');
      }
      throw new AppError(404, 'FILING_NOT_FOUND', 'Compliance filing was not found');
    }
    await assertClientAccess({ clientId: filing.clientId, actor, allowInactiveClient: actor.role === 'ADMIN' });
    scopedContext.client = {
      id: filing.client.id,
      clientCode: filing.client.clientCode,
      legalName: filing.client.legalName,
      ...(actor.role === 'CLIENT' ? {} : { status: filing.client.status }),
    };
    scopedContext.filing = {
      id: filing.id,
      filingPeriodKey: filing.filingPeriodKey,
      periodLabel: filing.periodLabel,
      financialYear: filing.financialYear,
      status: filing.status,
      assignedStaffId: actor.role === 'CLIENT' ? undefined : filing.assignedStaffId || null,
      service: filing.service,
    };
  }

  const scopeResolved = await resolveVisibleBaseWhere({ actor, fixedClientId, fixedFilingId, query });
  if (scopeResolved.empty) {
    return {
      ...scopedContext,
      documentRequests: [],
      counts: computeDirectoryCounts([], actor.role, todayUtc),
      countsScope,
      pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
    };
  }

  const scopeRows = await prisma.documentRequest.findMany({
    where: scopeResolved.baseWhere,
    select: {
      id: true,
      filingId: true,
      status: true,
      dueDate: true,
      assignedStaffId: true,
      filing: { select: { assignedStaffId: true } },
      assignedStaff: {
        select: {
          user: { select: { status: true } },
        },
      },
      client: {
        select: {
          assignments: {
            where: { isActive: true },
            select: {
              staffProfileId: true,
              staffProfile: { select: { user: { select: { status: true } } } },
            },
          },
        },
      },
      items: {
        select: {
          isMandatory: true,
          status: true,
          dueDate: true,
        },
      },
    },
  });

  const counts = computeDirectoryCounts(scopeRows, actor.role, todayUtc);
  const filterClauses = buildFilterClauses(query, todayUtc);

  if (actor.role !== 'CLIENT' && (query.assignmentRequired === 'true' || query.assignmentRequired === 'false')) {
    const wantRequired = query.assignmentRequired === 'true';
    const matchingIds = scopeRows
      .filter((row) => resolveRequestResponsibilityState(row).needsAssignmentRecovery === wantRequired)
      .map((row) => row.id);
    filterClauses.push({ id: { in: matchingIds } });
  }

  const finalWhere =
    filterClauses.length > 0 ? { AND: [scopeResolved.baseWhere, ...filterClauses] } : scopeResolved.baseWhere;

  const [total, rows] = await Promise.all([
    prisma.documentRequest.count({ where: finalWhere }),
    prisma.documentRequest.findMany({
      where: finalWhere,
      include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
      orderBy: buildOrderBy(query.sortBy, query.sortOrder),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    ...scopedContext,
    documentRequests: rows.map((row) =>
      formatDocumentRequestForActor(row, {
        actorRole: actor.role,
        actorStaffProfileId: scopeResolved.actorStaffProfileId,
        todayUtc,
      })
    ),
    counts,
    countsScope,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getDocumentRequestById({ actor, requestId }) {
  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
  });

  if (!pre) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
    }
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }

  await assertClientAccess({
    clientId: pre.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  let actorStaffProfileId = null;
  if (actor.role === 'STAFF') {
    const sp = await prisma.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    actorStaffProfileId = sp?.id || null;
  }

  return formatDocumentRequestForActor(pre, {
    actorRole: actor.role,
    actorStaffProfileId,
    todayUtc: getTodayUtcMidnight(),
  });
}

export async function createDocumentRequest({ actor, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only assigned staff members can create document requests');
  }

  let preFiling = null;
  if (payload.filingId) {
    preFiling = await prisma.filing.findUnique({
      where: { id: payload.filingId },
      select: { id: true, clientId: true, serviceId: true, assignedStaffId: true, status: true },
    });
    if (!preFiling) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this compliance filing');
    }
    if (payload.clientId && payload.clientId !== preFiling.clientId) {
      throw new AppError(400, 'FILING_CLIENT_MISMATCH', 'Selected client does not match the parent filing');
    }
  }

  const targetClientId = preFiling ? preFiling.clientId : payload.clientId;
  await assertClientAccess({ clientId: targetClientId, actor, allowInactiveClient: false });

  const hasChecklistItemsInPayload = payload.items.some((item) => Boolean(item.checklistItemId));
  if (hasChecklistItemsInPayload && !payload.checklistTemplateId) {
    throw new AppError(
      400,
      'INVALID_CHECKLIST_ITEM_PROVENANCE',
      'checklistTemplateId is required when referencing checklist item IDs'
    );
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, targetClientId, { forbiddenOnMissing: true });
        if (lockedClient.status === 'INACTIVE') {
          throw new AppError(403, 'CLIENT_INACTIVE', 'Cannot create document requests for an inactive client');
        }

        const lockedTemplate = payload.checklistTemplateId
          ? await lockChecklistTemplateRow(tx, payload.checklistTemplateId)
          : null;

        if (payload.checklistTemplateId) {
          if (!lockedTemplate) {
            throw new AppError(403, 'FORBIDDEN', 'Selected checklist template is unavailable');
          }
          if (!lockedTemplate.isActive) {
            throw new AppError(409, 'CHECKLIST_INACTIVE', 'Selected checklist template is inactive');
          }
        }

        const actorUsersMap = await lockUsersOrdered(tx, [actor.id]);
        const actorStaffProfilePre = await tx.staffProfile.findUnique({
          where: { userId: actor.id },
          select: { id: true, userId: true },
        });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorStaffProfilePre?.id, preFiling?.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);

        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers: actorUsersMap,
        });

        let lockedFiling = null;
        if (payload.filingId) {
          lockedFiling = await lockFilingRowExclusive(tx, payload.filingId);
          if (lockedFiling.clientId !== lockedClient.id) {
            throw new AppError(409, 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT', 'Parent filing client mismatch');
          }
          assertStaffParentFilingCreateEligible(lockedFiling, actorStaffProfile.id);

          if (lockedTemplate && lockedTemplate.serviceId && lockedTemplate.serviceId !== lockedFiling.serviceId) {
            throw new AppError(
              400,
              'INVALID_CHECKLIST_FOR_FILING',
              'Selected checklist template does not belong to the filing service'
            );
          }
        } else if (lockedTemplate && lockedTemplate.serviceId !== null) {
          throw new AppError(
            400,
            'INVALID_CHECKLIST_FOR_GENERAL_REQUEST',
            'General client document requests can only use active generic checklist templates'
          );
        }

        let validChecklistItemIds = new Set();
        if (lockedTemplate && hasChecklistItemsInPayload) {
          const templateItems = await tx.checklistItem.findMany({
            where: { templateId: lockedTemplate.id },
            select: { id: true },
          });
          validChecklistItemIds = new Set(templateItems.map((ti) => ti.id));

          for (const item of payload.items) {
            if (item.checklistItemId && !validChecklistItemIds.has(item.checklistItemId)) {
              throw new AppError(
                400,
                'INVALID_CHECKLIST_ITEM_PROVENANCE',
                `Checklist item ${item.checklistItemId} does not belong to the selected template`
              );
            }
          }
        }

        if (lockedFiling && hasChecklistItemsInPayload) {
          await assertNoDuplicateFilingChecklistItems(tx, {
            filingId: lockedFiling.id,
            checklistItemIds: payload.items.map((i) => i.checklistItemId),
          });
        }

        const created = await tx.documentRequest.create({
          data: {
            clientId: lockedClient.id,
            filingId: lockedFiling ? lockedFiling.id : null,
            assignedStaffId: actorStaffProfile.id,
            checklistTemplateId: lockedTemplate ? lockedTemplate.id : null,
            title: payload.title,
            instructions: payload.instructions ?? null,
            dueDate: payload.dueDate ?? null,
            status: 'OPEN',
            createdById: actor.id,
            items: {
              create: payload.items.map((item, idx) => ({
                checklistItemId: item.checklistItemId ?? null,
                title: item.title,
                description: item.description ?? null,
                acceptedFormats: item.acceptedFormats,
                maxFileSizeMb: item.maxFileSizeMb,
                dueDate: item.dueDate ?? null,
                isMandatory: item.isMandatory !== false,
                sortOrder: idx,
                status: 'REQUESTED',
              })),
            },
          },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_REQUEST_CREATED',
          entityType: 'DocumentRequest',
          entityId: created.id,
          clientId: created.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: created.id,
            requestType: created.filingId ? 'FILING_SPECIFIC' : 'CLIENT_GENERAL',
            filingId: created.filingId || null,
            assignedStaffId: created.assignedStaffId,
            checklistTemplateId: created.checklistTemplateId || null,
            itemsCount: created.items.length,
            mandatoryCount: created.items.filter((i) => i.isMandatory).length,
          },
          tx,
        });

        return formatDocumentRequestForActor(created, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function updateDocumentRequestMetadata({ actor, requestId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can edit document requests');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
        });

        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const updateData = {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.instructions !== undefined ? { instructions: payload.instructions } : {}),
          ...(payload.dueDate !== undefined ? { dueDate: payload.dueDate } : {}),
          updatedAt: nextUpdatedAt,
        };

        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: updateData,
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_REQUEST_UPDATED',
          entityType: 'DocumentRequest',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            updatedFields: Object.keys(updateData).filter((k) => k !== 'updatedAt'),
            previousTitle: existing.title,
            newTitle: saved.title,
            previousDueDate: existing.dueDate ? new Date(existing.dueDate).toISOString() : null,
            newDueDate: saved.dueDate ? new Date(saved.dueDate).toISOString() : null,
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function addRequestItem({ actor, requestId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can add requirements');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, checklistTemplateId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  let preChecklistItem = null;
  if (payload.checklistItemId) {
    preChecklistItem = await prisma.checklistItem.findUnique({
      where: { id: payload.checklistItemId },
      select: { id: true, templateId: true },
    });
    if (!preChecklistItem) {
      throw new AppError(400, 'INVALID_CHECKLIST_ITEM_PROVENANCE', 'Referenced checklist item was not found');
    }
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const templateIdToLock = preChecklistItem?.templateId || pre.checklistTemplateId || null;
        const lockedTemplate = templateIdToLock ? await lockChecklistTemplateRow(tx, templateIdToLock) : null;
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });
        const existingItems = await lockRequestItemsForParent(tx, existing.id);

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
        });

        if (existingItems.length >= 50) {
          throw new AppError(400, 'MAX_REQUEST_ITEMS_EXCEEDED', 'A document request cannot exceed 50 requirements');
        }

        if (payload.checklistItemId) {
          if (!lockedTemplate || !lockedTemplate.isActive) {
            throw new AppError(409, 'CHECKLIST_INACTIVE', 'Referenced checklist template is inactive');
          }
          if (existing.checklistTemplateId && lockedTemplate.id !== existing.checklistTemplateId) {
            throw new AppError(
              400,
              'INVALID_CHECKLIST_ITEM_PROVENANCE',
              'Checklist item does not belong to the checklist template linked to this request'
            );
          }
          if (!existing.filingId && lockedTemplate.serviceId !== null) {
            throw new AppError(
              400,
              'INVALID_CHECKLIST_FOR_GENERAL_REQUEST',
              'General client document requests can only use active generic checklist items'
            );
          }
          if (existing.filingId && lockedTemplate.serviceId && lockedTemplate.serviceId !== lockedFiling.serviceId) {
            throw new AppError(
              400,
              'INVALID_CHECKLIST_FOR_FILING',
              'Checklist item belongs to a template for another service'
            );
          }
          const verifiedItem = await tx.checklistItem.findFirst({
            where: { id: payload.checklistItemId, templateId: lockedTemplate.id },
            select: { id: true },
          });
          if (!verifiedItem) {
            throw new AppError(
              400,
              'INVALID_CHECKLIST_ITEM_PROVENANCE',
              'Checklist item does not belong to the selected template'
            );
          }
          if (existingItems.some((item) => item.checklistItemId === payload.checklistItemId)) {
            throw new AppError(
              409,
              'DUPLICATE_REQUEST_ITEM',
              'This checklist requirement already exists inside the request'
            );
          }
          if (lockedFiling) {
            await assertNoDuplicateFilingChecklistItems(tx, {
              filingId: lockedFiling.id,
              checklistItemIds: [payload.checklistItemId],
              excludeRequestId: existing.id,
            });
          }
        }

        const newTitleKey = normalizeTitleKey(payload.title);
        if (existingItems.some((item) => normalizeTitleKey(item.title) === newTitleKey)) {
          throw new AppError(
            409,
            'DUPLICATE_REQUEST_ITEM',
            'A requirement with this title already exists inside this document request'
          );
        }

        if (existing.dueDate && payload.dueDate && payload.dueDate.getTime() > new Date(existing.dueDate).getTime()) {
          throw new AppError(
            400,
            'INVALID_ITEM_DUE_DATE',
            'Requirement due date cannot exceed the overall request deadline'
          );
        }

        const createdItem = await tx.requestItem.create({
          data: {
            documentRequestId: existing.id,
            checklistItemId: payload.checklistItemId ?? null,
            title: payload.title,
            description: payload.description ?? null,
            acceptedFormats: payload.acceptedFormats,
            maxFileSizeMb: payload.maxFileSizeMb,
            dueDate: payload.dueDate ?? null,
            isMandatory: payload.isMandatory !== false,
            sortOrder: existingItems.length,
            status: 'REQUESTED',
          },
        });

        await normalizeRequestItemOrders(tx, existing.id);

        const nextItemsAfterAdd = [
          ...existingItems,
          { ...createdItem, documents: [] },
        ];
        const { nextStatus } = deriveSynchronizedDocumentRequestStatus(nextItemsAfterAdd, existing);
        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: { status: nextStatus, updatedAt: nextUpdatedAt },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'REQUEST_ITEM_ADDED',
          entityType: 'RequestItem',
          entityId: createdItem.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            itemId: createdItem.id,
            title: createdItem.title,
            isMandatory: createdItem.isMandatory,
            checklistItemId: createdItem.checklistItemId || null,
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function updateRequestItem({ actor, requestId, itemId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can edit requirements');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });
        const existingItems = await lockRequestItemsForParent(tx, existing.id);

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
        });

        const targetItem = existingItems.find((item) => item.id === itemId);
        if (!targetItem) {
          throw new AppError(404, 'REQUEST_ITEM_NOT_FOUND', 'Document requirement item was not found');
        }
        if (targetItem.status === 'ACCEPTED') {
          throw new AppError(
            409,
            'REQUEST_ITEM_LOCKED',
            'Accepted requirements are final and cannot be edited'
          );
        }

        const linkedDoc =
          tx.document && typeof tx.document.findFirst === 'function'
            ? await tx.document.findFirst({
                where: { requestItemId: targetItem.id },
                select: { id: true },
              })
            : null;
        const hasUploadOrReviewHistory = Boolean(linkedDoc || targetItem.status !== 'REQUESTED');
        const modifyingProtectedSpecs =
          payload.title !== undefined ||
          payload.description !== undefined ||
          payload.isMandatory !== undefined ||
          payload.acceptedFormats !== undefined ||
          payload.maxFileSizeMb !== undefined;

        if (hasUploadOrReviewHistory && modifyingProtectedSpecs) {
          throw new AppError(
            409,
            'REQUEST_ITEM_LOCKED',
            'Requirements with uploaded documents or review activity cannot alter title, description, formats, file size, or mandatory classification (only dueDate may be adjusted)'
          );
        }

        if (payload.title !== undefined) {
          const nextKey = normalizeTitleKey(payload.title);
          if (existingItems.some((item) => item.id !== itemId && normalizeTitleKey(item.title) === nextKey)) {
            throw new AppError(
              409,
              'DUPLICATE_REQUEST_ITEM',
              'Another requirement with this title already exists in this request'
            );
          }
        }

        if (payload.isMandatory === false && targetItem.isMandatory) {
          const remainingMandatory = existingItems.filter((item) => item.id !== itemId && item.isMandatory).length;
          if (remainingMandatory < 1) {
            throw new AppError(
              409,
              'MANDATORY_ITEM_REQUIRED',
              'At least one mandatory document requirement must remain in the request'
            );
          }
        }

        if (
          payload.dueDate !== undefined &&
          payload.dueDate !== null &&
          existing.dueDate &&
          payload.dueDate.getTime() > new Date(existing.dueDate).getTime()
        ) {
          throw new AppError(
            400,
            'INVALID_ITEM_DUE_DATE',
            'Requirement due date cannot exceed the overall request deadline'
          );
        }

        const itemUpdateData = {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.isMandatory !== undefined ? { isMandatory: payload.isMandatory } : {}),
          ...(payload.acceptedFormats !== undefined ? { acceptedFormats: payload.acceptedFormats } : {}),
          ...(payload.maxFileSizeMb !== undefined ? { maxFileSizeMb: payload.maxFileSizeMb } : {}),
          ...(payload.dueDate !== undefined ? { dueDate: payload.dueDate } : {}),
        };

        const updatedItem = await tx.requestItem.update({
          where: { id: targetItem.id },
          data: itemUpdateData,
        });

        const refreshedItems = await tx.requestItem.findMany({
          where: { documentRequestId: existing.id },
          ...(tx.document ? { include: { documents: { select: { id: true, currentVersionNumber: true } } } } : {}),
        });
        const { nextStatus: syncedStatus } = deriveSynchronizedDocumentRequestStatus(refreshedItems, existing);

        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: { status: syncedStatus, updatedAt: nextUpdatedAt },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'REQUEST_ITEM_UPDATED',
          entityType: 'RequestItem',
          entityId: updatedItem.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            itemId: updatedItem.id,
            title: updatedItem.title,
            updatedFields: Object.keys(itemUpdateData),
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function removeRequestItem({ actor, requestId, itemId, expectedUpdatedAt, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can remove requirements');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });
        const existingItems = await lockRequestItemsForParent(tx, existing.id);

        assertOptimisticTimestamp(existing, expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
        });

        const targetItem = existingItems.find((item) => item.id === itemId);
        if (!targetItem) {
          throw new AppError(404, 'REQUEST_ITEM_NOT_FOUND', 'Document requirement item was not found');
        }
        const linkedDocForRemove =
          tx.document && typeof tx.document.findFirst === 'function'
            ? await tx.document.findFirst({
                where: { requestItemId: targetItem.id },
                select: { id: true },
              })
            : null;
        if (targetItem.status !== 'REQUESTED' || linkedDocForRemove) {
          throw new AppError(
            409,
            'REQUEST_ITEM_LOCKED',
            'Requirements with uploaded documents or review activity cannot be removed'
          );
        }
        if (existingItems.length <= 1) {
          throw new AppError(
            409,
            'MIN_ONE_REQUEST_ITEM_REQUIRED',
            'At least one requirement item must remain in the document request'
          );
        }
        if (targetItem.isMandatory) {
          const remainingMandatory = existingItems.filter((item) => item.id !== itemId && item.isMandatory).length;
          if (remainingMandatory < 1) {
            throw new AppError(
              409,
              'MANDATORY_ITEM_REQUIRED',
              'At least one mandatory document requirement must remain in the request'
            );
          }
        }

        await tx.requestItem.delete({ where: { id: targetItem.id } });
        await normalizeRequestItemOrders(tx, existing.id);

        const remainingItems = await tx.requestItem.findMany({
          where: { documentRequestId: existing.id },
          ...(tx.document ? { include: { documents: { select: { id: true, currentVersionNumber: true } } } } : {}),
        });
        const { nextStatus: nextStatusAfterRemove } = deriveSynchronizedDocumentRequestStatus(remainingItems, existing);
        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: { status: nextStatusAfterRemove, updatedAt: nextUpdatedAt },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'REQUEST_ITEM_REMOVED',
          entityType: 'RequestItem',
          entityId: targetItem.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            removedItemId: targetItem.id,
            removedTitle: targetItem.title,
            checklistItemId: targetItem.checklistItemId || null,
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function reorderRequestItems({ actor, requestId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can reorder requirements');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });
        const existingItems = await lockRequestItemsForParent(tx, existing.id);

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
        });

        const existingIds = new Set(existingItems.map((i) => i.id));
        if (
          payload.itemIds.length !== existingItems.length ||
          !payload.itemIds.every((id) => existingIds.has(id))
        ) {
          throw new AppError(
            400,
            'INVALID_REORDER_ITEMS',
            'Reorder payload must contain every existing requirement ID in the document request exactly once'
          );
        }

        await normalizeRequestItemOrders(tx, existing.id, payload.itemIds);

        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: { updatedAt: nextUpdatedAt },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'REQUEST_ITEMS_REORDERED',
          entityType: 'DocumentRequest',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            orderedItemIds: payload.itemIds,
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function cancelDocumentRequest({ actor, requestId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client accounts cannot cancel document requests');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
    }
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }

  await assertClientAccess({
    clientId: pre.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const [preAssignments, preActorSp] = await Promise.all([
    prisma.clientAssignment.findMany({
      where: { clientId: pre.clientId, isActive: true },
      select: { staffProfileId: true },
    }),
    actor.role === 'STAFF'
      ? prisma.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } })
      : Promise.resolve(null),
  ]);
  const candidateStaffIds = [
    ...new Set([preActorSp?.id, pre.assignedStaffId, ...preAssignments.map((a) => a.staffProfileId)].filter(Boolean)),
  ].sort();
  const preStaffRows = await Promise.all(
    candidateStaffIds.map((id) => prisma.staffProfile.findUnique({ where: { id }, select: { id: true, userId: true } }))
  );
  const candidateUserIds = [
    ...new Set([actor.id, ...preStaffRows.map((sp) => sp?.userId).filter(Boolean)]),
  ].sort();

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: actor.role !== 'ADMIN' });
        const lockedUsers = await lockUsersOrdered(tx, candidateUserIds);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(tx, candidateStaffIds);
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);

        let actorStaffProfileId = null;
        if (actor.role === 'STAFF') {
          const { staffProfile } = await verifyActiveStaffActorInTx(tx, {
            actorId: actor.id,
            clientId: lockedClient.id,
            assignments,
            lockedStaffProfiles,
            lockedUsers,
          });
          actorStaffProfileId = staffProfile.id;
        }

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: actor.role !== 'ADMIN' });

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);

        if (existing.status === 'CANCELLED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Document request is already cancelled');
        }
        if (!NON_TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(existing.status)) {
          throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Completed document requests cannot be cancelled');
        }

        let isExceptionalAdminCancel = false;
        let exceptionalCancelReasons = [];

        if (actor.role === 'STAFF') {
          assertStaffRequestMutateEligible({
            existing,
            client: lockedClient,
            filing: lockedFiling,
            actorStaffProfileId,
            allowedRequestStatuses: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES,
          });
        } else if (actor.role === 'ADMIN') {
          const hydratedAssignments = assignments.map((a) => {
            const sp = lockedStaffProfiles.get(a.staffProfileId);
            const u = sp ? lockedUsers.get(sp.userId) : null;
            return {
              ...a,
              staffProfile: sp ? { ...sp, user: u } : null,
            };
          });
          const assignedSp = existing.assignedStaffId ? lockedStaffProfiles.get(existing.assignedStaffId) : null;
          const assignedUser = assignedSp ? lockedUsers.get(assignedSp.userId) : null;

          const exceptional = computeExceptionalCancelInfo({
            ...existing,
            client: { ...lockedClient, assignments: hydratedAssignments },
            filing: lockedFiling,
            assignedStaff: assignedSp ? { ...assignedSp, user: assignedUser } : null,
          });

          if (!exceptional.eligible) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Administrators cannot routinely cancel active requests with an eligible assigned staff member'
            );
          }

          isExceptionalAdminCancel = true;
          exceptionalCancelReasons = exceptional.reasons;
        }

        const nowMs = Date.now();
        const currentMs = new Date(existing.updatedAt).getTime();
        const nextUpdatedAt = new Date(nowMs <= currentMs ? currentMs + 1 : nowMs);

        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            updatedAt: nextUpdatedAt,
          },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_REQUEST_CANCELLED',
          entityType: 'DocumentRequest',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            fromStatus: existing.status,
            toStatus: 'CANCELLED',
            reason: payload.reason,
            isExceptionalAdminCancel,
            ...(isExceptionalAdminCancel ? { governanceExceptionReasons: exceptionalCancelReasons } : {}),
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function reassignDocumentRequest({ actor, requestId, payload, ipAddress = null, userAgent = null }) {
  if (actor.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only Administrators can reassign document request responsibility');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }

  const preTargetSp = await prisma.staffProfile.findUnique({
    where: { id: payload.assignedStaffId },
    select: { id: true, userId: true },
  });
  if (!preTargetSp) {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'Target staff profile was not found');
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId);
        if (lockedClient.status === 'INACTIVE') {
          throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot reassign document requests for an inactive client');
        }

        const lockedUsers = await lockUsersOrdered(tx, [actor.id, preTargetSp.userId]);
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [pre.assignedStaffId, payload.assignedStaffId].filter(Boolean)
        );
        const targetSp = lockedStaffProfiles.get(payload.assignedStaffId);
        if (!targetSp) {
          throw new AppError(404, 'STAFF_NOT_FOUND', 'Target staff profile was not found');
        }
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const targetUser = lockedUsers.get(targetSp.userId);
        if (!targetUser || targetUser.role !== 'STAFF' || targetUser.status !== 'ACTIVE') {
          throw new AppError(409, 'STAFF_ACCOUNT_NOT_ACTIVE', 'Target staff account must be ACTIVE to assume responsibility');
        }

        const hasTargetAssignment = assignments.some((a) => a.staffProfileId === targetSp.id && a.isActive);
        if (!hasTargetAssignment) {
          throw new AppError(
            409,
            'INVALID_STAFF_ASSIGNMENT',
            'Target staff member does not hold an active assignment for this client'
          );
        }

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId);

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);

        if (existing.status === 'CANCELLED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Cancelled document requests cannot be reassigned');
        }
        if (existing.status === 'COMPLETED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Completed document requests cannot be reassigned');
        }

        let transferSource = 'ADMIN_MANUAL_REASSIGNMENT';
        if (lockedFiling) {
          if (!lockedFiling.assignedStaffId || targetSp.id !== lockedFiling.assignedStaffId) {
            throw new AppError(
              409,
              'FILING_OWNERSHIP_AUTHORITATIVE',
              'Filing-specific requests must match the parent filing assignee. Reassign the parent filing instead.'
            );
          }
          if ((existing.assignedStaffId || null) === targetSp.id) {
            throw new AppError(
              409,
              'NO_REASSIGNMENT_NEEDED',
              'This filing-specific request is already assigned to the parent filing assignee'
            );
          }
          transferSource = 'FILING_SYNC_RECOVERY';
        } else if ((existing.assignedStaffId || null) === targetSp.id) {
          throw new AppError(
            409,
            'NO_REASSIGNMENT_NEEDED',
            'Document request is already assigned to the selected staff member'
          );
        }

        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: {
            assignedStaffId: targetSp.id,
            updatedAt: nextUpdatedAt,
          },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_REQUEST_REASSIGNED',
          entityType: 'DocumentRequest',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            previousAssignedStaffId: existing.assignedStaffId || null,
            newAssignedStaffId: targetSp.id,
            parentFilingId: saved.filingId || null,
            reason: payload.reason,
            transferSource,
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: null,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}

export async function getDocumentRequestHistory({ actor, requestId }) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client accounts cannot access internal document request audit history');
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, status: true, createdAt: true },
  });

  if (!pre) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
    }
    throw new AppError(404, 'DOCUMENT_REQUEST_NOT_FOUND', 'Document request was not found');
  }

  await assertClientAccess({
    clientId: pre.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const rows = await prisma.auditLog.findMany({
    where: {
      clientId: pre.clientId,
      action: { in: DOCUMENT_REQUEST_HISTORY_AUDIT_ACTIONS },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      metadata: true,
      createdAt: true,
      actor: {
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
        },
      },
    },
  });

  const matching = rows.filter(
    (row) => row.entityId === pre.id || row.metadata?.documentRequestId === pre.id
  );

    return {
      documentRequestId: pre.id,
      status: pre.status,
      history: matching.map(formatDocumentRequestHistoryEntry),
    };
  }

export async function completeDocumentRequest({
  actor,
  requestId,
  payload,
  ipAddress = null,
  userAgent = null,
}) {
  if (actor.role !== 'STAFF') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the responsible assigned staff member can complete document collections'
    );
  }

  const pre = await prisma.documentRequest.findUnique({
    where: { id: requestId },
    select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
  });
  if (!pre) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  await assertClientAccess({ clientId: pre.clientId, actor, allowInactiveClient: false });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRow(tx, pre.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrdered(tx, [actor.id]);
        const actorSpPre = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });
        const lockedStaffProfiles = await lockStaffProfilesOrdered(
          tx,
          [actorSpPre?.id, pre.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsForClient(tx, lockedClient.id);
        const { staffProfile: actorStaffProfile } = await verifyActiveStaffActorInTx(tx, {
          actorId: actor.id,
          clientId: lockedClient.id,
          assignments,
          lockedStaffProfiles,
          lockedUsers,
        });

        const lockedFiling = pre.filingId ? await lockFilingRowExclusive(tx, pre.filingId) : null;
        const existing = await lockDocumentRequestRow(tx, requestId, { forbiddenOnMissing: true });
        const existingItems = await lockRequestItemsForParent(tx, existing.id);

        assertOptimisticTimestamp(existing, payload.expectedUpdatedAt);
        assertStaffRequestMutateEligible({
          existing,
          client: lockedClient,
          filing: lockedFiling,
          actorStaffProfileId: actorStaffProfile.id,
          allowedRequestStatuses: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES,
          allowedFilingStates: STAFF_CREATABLE_FILING_STATES,
        });

        const existingDocs = await tx.document.findMany({
          where: { requestItemId: { in: existingItems.map((i) => i.id) } },
          select: { id: true, requestItemId: true, currentVersionNumber: true },
        });
        const docsByItemId = new Map(existingDocs.map((d) => [d.requestItemId, d]));
        const hydratedItems = existingItems.map((item) => {
          const doc = docsByItemId.get(item.id);
          return { ...item, documents: doc ? [doc] : [] };
        });

        const { waivedItems, waiverReason } = validateExplicitCollectionCompletion({
          request: existing,
          items: hydratedItems,
          payload,
        });

        const now = new Date();
        const nextUpdatedAt = advanceMonotonicUpdatedAt(existing.updatedAt);
        const waiverDetails = {
          completionMode: 'EXPLICIT_STAFF',
          waivedItems,
          note: payload.notes || waiverReason || null,
          completedById: actor.id,
          completedAt: now.toISOString(),
        };

        const saved = await tx.documentRequest.update({
          where: { id: existing.id },
          data: {
            status: 'COMPLETED',
            completedAt: now,
            completedById: actor.id,
            waiverDetails,
            updatedAt: nextUpdatedAt,
          },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_REQUEST_COMPLETED',
          entityType: 'DocumentRequest',
          entityId: saved.id,
          clientId: saved.clientId,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: saved.id,
            fromStatus: existing.status,
            toStatus: 'COMPLETED',
            completionMode: 'EXPLICIT_STAFF',
            waivedItems,
            waiverReason: waiverReason || null,
            notes: payload.notes || null,
            completedAt: now.toISOString(),
          },
          tx,
        });

        return formatDocumentRequestForActor(saved, {
          actorRole: actor.role,
          actorStaffProfileId: actorStaffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentRequestMutationErrors(error);
  }
}
