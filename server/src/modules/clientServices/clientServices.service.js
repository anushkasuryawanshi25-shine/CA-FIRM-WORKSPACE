import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { assertClientAccess } from '../clients/clients.access.js';
import { recordAuditEvent } from '../audit/audit.service.js';

function startOfUtcDay(date) {
  const d = date instanceof Date ? date : new Date(date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function getTodayUtcMidnight() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Evaluates true operational eligibility beyond raw stored `status`.
 * Future start dates ('SCHEDULED'), past end dates ('EXPIRED'), and inactive client/service
 * dependencies ('BLOCKED_DEPENDENCY') prevent presenting an enrollment as currently operational.
 */
export function computeEffectiveEligibility(enrollment, nowDate = new Date()) {
  if (enrollment.status === 'PAUSED') {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'PAUSED',
      effectiveNote: 'Enrollment is paused',
    };
  }
  if (enrollment.status === 'DISCONTINUED') {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'DISCONTINUED',
      effectiveNote: 'Enrollment is discontinued',
    };
  }

  if (enrollment.client?.status === 'INACTIVE') {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'BLOCKED_DEPENDENCY',
      effectiveNote: 'Client profile is inactive',
    };
  }

  if (enrollment.service && !enrollment.service.isActive) {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'BLOCKED_DEPENDENCY',
      effectiveNote: 'Linked firm service is inactive',
    };
  }

  const todayMs = startOfUtcDay(nowDate);
  const startMs = startOfUtcDay(enrollment.startDate);
  const endMs = enrollment.endDate ? startOfUtcDay(enrollment.endDate) : null;

  if (startMs > todayMs) {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'SCHEDULED',
      effectiveNote: 'Effective start date is in the future',
    };
  }

  if (endMs !== null && endMs < todayMs) {
    return {
      isCurrentlyOperational: false,
      effectiveState: 'EXPIRED',
      effectiveNote: 'Enrollment end date has passed',
    };
  }

  return {
    isCurrentlyOperational: true,
    effectiveState: 'OPERATIONAL',
    effectiveNote: null,
  };
}

export function formatClientServiceForActor(row, actorRole = 'ADMIN') {
  const eligibility = computeEffectiveEligibility(row);

  if (actorRole === 'CLIENT') {
    return {
      id: row.id,
      clientId: row.clientId,
      serviceId: row.serviceId,
      status: row.status,
      isActive: Boolean(row.isActive),
      ...eligibility,
      startDate: row.startDate,
      endDate: row.endDate || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      service: row.service
        ? {
            id: row.service.id,
            code: row.service.code,
            name: row.service.name,
            category: row.service.category,
            defaultFrequency: row.service.defaultFrequency,
            requiresReceiptFile: Boolean(row.service.requiresReceiptFile),
            isActive: Boolean(row.service.isActive),
          }
        : null,
      recurrence: row.recurrenceRule
        ? {
            frequency: row.recurrenceRule.frequency,
            isActive: Boolean(row.recurrenceRule.isActive),
          }
        : null,
    };
  }

  return {
    id: row.id,
    clientId: row.clientId,
    serviceId: row.serviceId,
    checklistTemplateId: row.checklistTemplateId || null,
    status: row.status,
    isActive: Boolean(row.isActive),
    ...eligibility,
    startDate: row.startDate,
    endDate: row.endDate || null,
    notes: row.notes || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    filingsCount: row._count?.filings ?? 0,
    client: row.client
      ? {
          id: row.client.id,
          clientCode: row.client.clientCode,
          legalName: row.client.legalName,
          entityType: row.client.entityType,
          status: row.client.status,
        }
      : null,
    service: row.service
      ? {
          id: row.service.id,
          code: row.service.code,
          name: row.service.name,
          category: row.service.category,
          defaultFrequency: row.service.defaultFrequency,
          requiresReceiptFile: Boolean(row.service.requiresReceiptFile),
          isActive: Boolean(row.service.isActive),
        }
      : null,
    checklistTemplate: row.checklistTemplate
      ? {
          id: row.checklistTemplate.id,
          name: row.checklistTemplate.name,
          serviceId: row.checklistTemplate.serviceId || null,
          isDefaultForService: Boolean(row.checklistTemplate.isDefaultForService),
          isActive: Boolean(row.checklistTemplate.isActive),
        }
      : null,
    recurrenceRule: row.recurrenceRule
      ? {
          id: row.recurrenceRule.id,
          frequency: row.recurrenceRule.frequency,
          generationDayOfMonth: row.recurrenceRule.generationDayOfMonth,
          internalDueDayOffset: row.recurrenceRule.internalDueDayOffset,
          statutoryDueDayOffset: row.recurrenceRule.statutoryDueDayOffset,
          isActive: Boolean(row.recurrenceRule.isActive),
          lastGeneratedPeriodKey: row.recurrenceRule.lastGeneratedPeriodKey || null,
          lastRunAt: row.recurrenceRule.lastRunAt || null,
        }
      : null,
  };
}

const ENROLLMENT_INCLUDE = {
  client: {
    select: { id: true, clientCode: true, legalName: true, entityType: true, status: true },
  },
  service: {
    select: {
      id: true,
      code: true,
      name: true,
      category: true,
      defaultFrequency: true,
      requiresReceiptFile: true,
      isActive: true,
    },
  },
  checklistTemplate: {
    select: { id: true, name: true, serviceId: true, isDefaultForService: true, isActive: true },
  },
  recurrenceRule: true,
  _count: { select: { filings: true } },
};

function handleEnrollmentErrors(error) {
  if (error?.code === 'P2002') {
    throw new AppError(
      409,
      'DUPLICATE_CLIENT_SERVICE',
      'This client is already enrolled in the selected service'
    );
  }
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_ENROLLMENT_CONFLICT',
      'Concurrent client-service enrollment update detected. Please retry your request.'
    );
  }
  throw error;
}

// Strict top-down lock hierarchy: Client (L1) -> Service (L2) -> ChecklistTemplate (L3) -> ClientService (L4)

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
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found');
  }
  return { ...service, isActive: Boolean(service.isActive) };
}

async function lockChecklistTemplateRow(tx, templateId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, serviceId, name, isDefaultForService, isActive FROM checklist_templates WHERE id = ${templateId} FOR UPDATE`;
  } else {
    const found = await tx.checklistTemplate.findUnique({
      where: { id: templateId },
      select: { id: true, serviceId: true, name: true, isDefaultForService: true, isActive: true },
    });
    rows = found ? [found] : [];
  }
  const tpl = Array.isArray(rows) ? rows[0] : null;
  if (!tpl) {
    throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Selected checklist template was not found');
  }
  return {
    ...tpl,
    isDefaultForService: Boolean(tpl.isDefaultForService),
    isActive: Boolean(tpl.isActive),
  };
}

async function lockClientServiceRow(tx, enrollmentId) {
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = await tx.$queryRaw`SELECT id, clientId, serviceId, checklistTemplateId, status, isActive, startDate, endDate, notes FROM client_services WHERE id = ${enrollmentId} FOR UPDATE`;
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

function assertTemplateEligibleForService(tpl, serviceId) {
  if (!tpl.isActive) {
    throw new AppError(409, 'CHECKLIST_INACTIVE', 'Selected checklist template is currently inactive');
  }
  if (tpl.serviceId !== null && tpl.serviceId !== serviceId) {
    throw new AppError(
      400,
      'INVALID_CHECKLIST_FOR_SERVICE',
      'Selected checklist template belongs to a different firm service'
    );
  }
}

function buildStatusWhere(status) {
  if (status && status !== 'ALL') {
    return { status };
  }
  return {};
}

function buildFrequencyWhere(frequency) {
  if (!frequency || frequency === 'ALL') return {};
  if (frequency === 'ONE_TIME') {
    return {
      recurrenceRule: { is: null },
      service: { defaultFrequency: 'ONE_TIME' },
    };
  }
  return {
    OR: [
      { recurrenceRule: { is: { frequency } } },
      { recurrenceRule: { is: null }, service: { defaultFrequency: frequency } },
    ],
  };
}

function combineAndWhere(baseClauses) {
  const activeClauses = baseClauses.filter((c) => c && Object.keys(c).length > 0);
  if (activeClauses.length === 0) return {};
  if (activeClauses.length === 1) return activeClauses[0];
  return { AND: activeClauses };
}

function buildOrderBy(sortBy, sortOrder) {
  switch (sortBy) {
    case 'clientName':
      return [{ client: { legalName: sortOrder } }, { createdAt: 'desc' }];
    case 'serviceName':
      return [{ service: { name: sortOrder } }, { createdAt: 'desc' }];
    case 'startDate':
      return [{ startDate: sortOrder }, { createdAt: 'desc' }];
    case 'status':
      return [{ status: sortOrder }, { createdAt: 'desc' }];
    case 'createdAt':
    default:
      return [{ createdAt: sortOrder }];
  }
}

async function computeStatusCounts(scopeWhere) {
  const grouped = await prisma.clientService.groupBy({
    by: ['status'],
    where: scopeWhere,
    _count: { _all: true },
  });

  const counts = { total: 0, active: 0, paused: 0, discontinued: 0 };
  for (const row of grouped) {
    const n = row._count._all;
    counts.total += n;
    if (row.status === 'ACTIVE') counts.active = n;
    else if (row.status === 'PAUSED') counts.paused = n;
    else if (row.status === 'DISCONTINUED') counts.discontinued = n;
  }
  return counts;
}

export async function listClientEnrollments({
  clientId,
  actor,
  page = 1,
  limit = 15,
  search = '',
  status = 'ALL',
  frequency = 'ALL',
  sortBy = 'createdAt',
  sortOrder = 'desc',
}) {
  const { client } = await assertClientAccess({
    clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const scopeWhere = { clientId };
  const searchWhere = search
    ? {
        OR: [
          { service: { code: { contains: search } } },
          { service: { name: { contains: search } } },
          ...(actor.role !== 'CLIENT' ? [{ checklistTemplate: { is: { name: { contains: search } } } }] : []),
        ],
      }
    : {};

  const where = combineAndWhere([scopeWhere, buildStatusWhere(status), buildFrequencyWhere(frequency), searchWhere]);
  const skip = (page - 1) * limit;

  const [total, rows, counts] = await Promise.all([
    prisma.clientService.count({ where }),
    prisma.clientService.findMany({
      where,
      include: ENROLLMENT_INCLUDE,
      orderBy: buildOrderBy(sortBy, sortOrder),
      skip,
      take: limit,
    }),
    computeStatusCounts(scopeWhere),
  ]);

  return {
    client: {
      id: client.id,
      clientCode: client.clientCode,
      legalName: client.legalName,
      status: client.status,
    },
    enrollments: rows.map((row) => formatClientServiceForActor(row, actor.role)),
    counts,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function listGlobalEnrollments({
  actor,
  page = 1,
  limit = 15,
  search = '',
  clientId,
  serviceId,
  status = 'ALL',
  frequency = 'ALL',
  sortBy = 'createdAt',
  sortOrder = 'desc',
}) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Clients can only view their own linked organization enrollments');
  }

  if (clientId && actor.role === 'STAFF') {
    await assertClientAccess({ clientId, actor, allowInactiveClient: false });
  }

  let scopedService = null;
  if (serviceId) {
    scopedService = await prisma.service.findUnique({
      where: { id: serviceId },
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        defaultFrequency: true,
        requiresReceiptFile: true,
        isActive: true,
      },
    });
    if (!scopedService) {
      if (actor.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'Staff cannot view enrollments for unavailable or inactive services');
      }
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
    }
    if (actor.role === 'STAFF' && !scopedService.isActive) {
      throw new AppError(403, 'FORBIDDEN', 'Staff cannot view enrollments for inactive services');
    }
  }

  const scopeClauses = [];
  if (clientId) scopeClauses.push({ clientId });
  if (serviceId) scopeClauses.push({ serviceId });

  if (actor.role === 'STAFF') {
    scopeClauses.push({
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

  const scopeWhere = combineAndWhere(scopeClauses);
  const searchWhere = search
    ? {
        OR: [
          { client: { clientCode: { contains: search } } },
          { client: { legalName: { contains: search } } },
          { service: { code: { contains: search } } },
          { service: { name: { contains: search } } },
          { checklistTemplate: { is: { name: { contains: search } } } },
        ],
      }
    : {};

  const where = combineAndWhere([scopeWhere, buildStatusWhere(status), buildFrequencyWhere(frequency), searchWhere]);
  const skip = (page - 1) * limit;

  const [total, rows, counts] = await Promise.all([
    prisma.clientService.count({ where }),
    prisma.clientService.findMany({
      where,
      include: ENROLLMENT_INCLUDE,
      orderBy: buildOrderBy(sortBy, sortOrder),
      skip,
      take: limit,
    }),
    computeStatusCounts(scopeWhere),
  ]);

  return {
    ...(scopedService
      ? {
          service: {
            ...scopedService,
            requiresReceiptFile: Boolean(scopedService.requiresReceiptFile),
            isActive: Boolean(scopedService.isActive),
          },
        }
      : {}),
    enrollments: rows.map((row) => formatClientServiceForActor(row, actor.role)),
    counts,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getClientServiceById({ enrollmentId, actor }) {
  const enrollment = await prisma.clientService.findUnique({
    where: { id: enrollmentId },
    include: ENROLLMENT_INCLUDE,
  });

  if (!enrollment) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this client-service enrollment');
    }
    throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Client-service enrollment was not found');
  }

  await assertClientAccess({
    clientId: enrollment.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  return formatClientServiceForActor(enrollment, actor.role);
}

export async function createClientService({ clientId, actor, payload, ipAddress, userAgent }) {
  try {
    const created = await prisma.$transaction(
      async (tx) => {
        // Level 1 Lock: Client
        const client = await lockClientRow(tx, clientId);
        if (client.status === 'INACTIVE') {
          throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot enroll an inactive client in a service');
        }

        // Level 2 Lock: Service
        const service = await lockServiceRow(tx, payload.serviceId);
        if (!service.isActive) {
          throw new AppError(409, 'SERVICE_INACTIVE', 'Cannot enroll a client in an inactive firm service');
        }

        // Level 3 Lock: ChecklistTemplate (auto-suggest default if omitted; lock & validate if selected)
        let resolvedTemplateId = null;
        if (payload.checklistTemplateId === undefined) {
          const defaultTemplate = await tx.checklistTemplate.findFirst({
            where: { serviceId: service.id, isDefaultForService: true, isActive: true },
            select: { id: true },
          });
          resolvedTemplateId = defaultTemplate ? defaultTemplate.id : null;
        } else if (payload.checklistTemplateId !== null) {
          const tpl = await lockChecklistTemplateRow(tx, payload.checklistTemplateId);
          assertTemplateEligibleForService(tpl, service.id);
          resolvedTemplateId = tpl.id;
        }

        const existingEnrollment = await tx.clientService.findFirst({
          where: { clientId, serviceId: service.id },
          select: { id: true, status: true },
        });
        if (existingEnrollment) {
          throw new AppError(
            409,
            'DUPLICATE_CLIENT_SERVICE',
            `Client is already enrolled in ${service.code} (${existingEnrollment.status})`
          );
        }

        let recurrenceCreate = undefined;
        if (payload.recurrence !== undefined && payload.recurrence !== null) {
          recurrenceCreate = {
            create: {
              frequency: payload.recurrence.frequency,
              generationDayOfMonth: payload.recurrence.generationDayOfMonth,
              internalDueDayOffset: payload.recurrence.internalDueDayOffset,
              statutoryDueDayOffset: payload.recurrence.statutoryDueDayOffset,
              isActive: payload.recurrence.isActive ?? true,
            },
          };
        } else if (payload.recurrence === undefined && service.defaultFrequency !== 'ONE_TIME') {
          recurrenceCreate = {
            create: {
              frequency: service.defaultFrequency,
              generationDayOfMonth: 1,
              internalDueDayOffset: 10,
              statutoryDueDayOffset: 20,
              isActive: true,
            },
          };
        }

        const enrollment = await tx.clientService.create({
          data: {
            clientId,
            serviceId: service.id,
            checklistTemplateId: resolvedTemplateId,
            status: 'ACTIVE',
            isActive: true,
            startDate: payload.startDate,
            endDate: payload.endDate ?? null,
            notes: payload.notes ?? null,
            ...(recurrenceCreate ? { recurrenceRule: recurrenceCreate } : {}),
          },
          include: ENROLLMENT_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CLIENT_SERVICE_CREATED',
          entityType: 'ClientService',
          entityId: enrollment.id,
          clientId,
          ipAddress,
          userAgent,
          metadata: {
            serviceId: service.id,
            serviceCode: service.code,
            checklistTemplateId: enrollment.checklistTemplateId,
            status: enrollment.status,
            startDate: enrollment.startDate,
            endDate: enrollment.endDate,
            hasRecurrence: Boolean(enrollment.recurrenceRule),
            recurrenceFrequency: enrollment.recurrenceRule?.frequency || null,
          },
          tx,
        });

        return enrollment;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatClientServiceForActor(created, actor.role);
  } catch (error) {
    handleEnrollmentErrors(error);
  }
}

export async function updateClientService({ enrollmentId, actor, payload, ipAddress, userAgent }) {
  // Discovery pre-read to establish strict Level-1 -> Level-4 lock order
  const preExisting = await prisma.clientService.findUnique({
    where: { id: enrollmentId },
    include: { recurrenceRule: true },
  });
  if (!preExisting) {
    throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Client-service enrollment was not found');
  }

  const candidateTemplateIds = [
    ...new Set([preExisting.checklistTemplateId, payload.checklistTemplateId].filter(Boolean)),
  ].sort();

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        // Level 1 -> Level 2 -> Level 3 -> Level 4 lock hierarchy
        await lockClientRow(tx, preExisting.clientId);
        const service = await lockServiceRow(tx, preExisting.serviceId);

        const lockedTemplates = new Map();
        for (const tplId of candidateTemplateIds) {
          lockedTemplates.set(tplId, await lockChecklistTemplateRow(tx, tplId));
        }

        const existing = await lockClientServiceRow(tx, enrollmentId);

        if (
          existing.clientId !== preExisting.clientId ||
          existing.serviceId !== preExisting.serviceId ||
          (existing.checklistTemplateId && !lockedTemplates.has(existing.checklistTemplateId))
        ) {
          throw new AppError(
            409,
            'CONCURRENT_ENROLLMENT_CONFLICT',
            'Concurrent enrollment modification detected. Please retry your request.'
          );
        }

        if (existing.status === 'DISCONTINUED') {
          throw new AppError(
            409,
            'ENROLLMENT_DISCONTINUED',
            'Discontinued enrollments cannot be edited directly. Reactivate the enrollment first.'
          );
        }

        if (payload.checklistTemplateId !== undefined && payload.checklistTemplateId !== null) {
          const tpl = lockedTemplates.get(payload.checklistTemplateId);
          assertTemplateEligibleForService(tpl, service.id);
        }

        const nextStartDate = payload.startDate !== undefined ? payload.startDate : existing.startDate;
        const nextEndDate = payload.endDate !== undefined ? payload.endDate : existing.endDate;
        if (nextEndDate && startOfUtcDay(nextEndDate) < startOfUtcDay(nextStartDate)) {
          throw new AppError(400, 'INVALID_DATE_RANGE', 'End date cannot be earlier than start date');
        }

        // Prevent unintended recurrence activation while enrollment is paused
        if (existing.status !== 'ACTIVE' && payload.recurrence?.isActive === true) {
          throw new AppError(
            409,
            'ENROLLMENT_NOT_ACTIVE',
            'Cannot activate recurrence rule while enrollment is paused'
          );
        }

        let recurrenceChanged = false;
        const existingRule = await tx.recurrenceRule.findUnique({
          where: { clientServiceId: enrollmentId },
        });

        if (payload.recurrence === null) {
          if (existingRule) {
            await tx.recurrenceRule.delete({ where: { id: existingRule.id } });
            recurrenceChanged = true;
          }
        } else if (payload.recurrence !== undefined) {
          const desiredRecurrenceActive =
            existing.status === 'ACTIVE' ? Boolean(payload.recurrence.isActive ?? true) : false;

          if (existingRule) {
            // Preserve lastGeneratedPeriodKey and lastRunAt untouched
            await tx.recurrenceRule.update({
              where: { id: existingRule.id },
              data: {
                frequency: payload.recurrence.frequency,
                generationDayOfMonth: payload.recurrence.generationDayOfMonth,
                internalDueDayOffset: payload.recurrence.internalDueDayOffset,
                statutoryDueDayOffset: payload.recurrence.statutoryDueDayOffset,
                isActive: desiredRecurrenceActive,
              },
            });
          } else {
            await tx.recurrenceRule.create({
              data: {
                clientServiceId: enrollmentId,
                frequency: payload.recurrence.frequency,
                generationDayOfMonth: payload.recurrence.generationDayOfMonth,
                internalDueDayOffset: payload.recurrence.internalDueDayOffset,
                statutoryDueDayOffset: payload.recurrence.statutoryDueDayOffset,
                isActive: desiredRecurrenceActive,
              },
            });
          }
          recurrenceChanged = true;
        }

        const updateData = {
          ...(payload.checklistTemplateId !== undefined
            ? { checklistTemplateId: payload.checklistTemplateId }
            : {}),
          ...(payload.startDate !== undefined ? { startDate: payload.startDate } : {}),
          ...(payload.endDate !== undefined ? { endDate: payload.endDate } : {}),
          ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        };

        const enrollment = await tx.clientService.update({
          where: { id: enrollmentId },
          data: updateData,
          include: ENROLLMENT_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: recurrenceChanged && Object.keys(updateData).length === 0
            ? 'RECURRENCE_RULE_UPDATED'
            : 'CLIENT_SERVICE_UPDATED',
          entityType: 'ClientService',
          entityId: enrollment.id,
          clientId: enrollment.clientId,
          ipAddress,
          userAgent,
          metadata: {
            previousChecklistTemplateId: existing.checklistTemplateId || null,
            newChecklistTemplateId: enrollment.checklistTemplateId || null,
            previousStartDate: existing.startDate,
            newStartDate: enrollment.startDate,
            previousEndDate: existing.endDate || null,
            newEndDate: enrollment.endDate || null,
            updatedFields: Object.keys(payload),
            recurrenceChanged,
          },
          tx,
        });

        return enrollment;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatClientServiceForActor(updated, actor.role);
  } catch (error) {
    handleEnrollmentErrors(error);
  }
}

export async function updateClientServiceStatus({ enrollmentId, actor, payload, ipAddress, userAgent }) {
  const preExisting = await prisma.clientService.findUnique({
    where: { id: enrollmentId },
    select: { id: true, clientId: true, serviceId: true, checklistTemplateId: true },
  });
  if (!preExisting) {
    throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Client-service enrollment was not found');
  }

  const candidateTemplateIds = [
    ...new Set([preExisting.checklistTemplateId, payload.checklistTemplateId].filter(Boolean)),
  ].sort();

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        // Level 1 -> Level 2 -> Level 3 -> Level 4 lock hierarchy
        const client = await lockClientRow(tx, preExisting.clientId);
        const service = await lockServiceRow(tx, preExisting.serviceId);

        const lockedTemplates = new Map();
        for (const tplId of candidateTemplateIds) {
          lockedTemplates.set(tplId, await lockChecklistTemplateRow(tx, tplId));
        }

        const existing = await lockClientServiceRow(tx, enrollmentId);

        if (
          existing.clientId !== preExisting.clientId ||
          existing.serviceId !== preExisting.serviceId ||
          (existing.checklistTemplateId && !lockedTemplates.has(existing.checklistTemplateId))
        ) {
          throw new AppError(
            409,
            'CONCURRENT_ENROLLMENT_CONFLICT',
            'Concurrent enrollment status update detected. Please retry your request.'
          );
        }

        const targetStatus = payload.status;
        let nextChecklistTemplateId =
          payload.checklistTemplateId !== undefined
            ? payload.checklistTemplateId
            : existing.checklistTemplateId;

        const nextStartDate = payload.startDate !== undefined ? payload.startDate : existing.startDate;
        let nextEndDate = payload.endDate !== undefined ? payload.endDate : existing.endDate;
        const todayMidnight = getTodayUtcMidnight();

        if (targetStatus === 'ACTIVE') {
          if (client.status === 'INACTIVE') {
            throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot activate enrollment for an inactive client');
          }
          if (!service.isActive) {
            throw new AppError(409, 'SERVICE_INACTIVE', 'Cannot activate enrollment for an inactive service');
          }
          if (nextChecklistTemplateId) {
            const tpl = lockedTemplates.get(nextChecklistTemplateId);
            assertTemplateEligibleForService(tpl, service.id);
          }

          if (
            existing.status === 'DISCONTINUED' &&
            payload.endDate === undefined &&
            nextEndDate &&
            startOfUtcDay(nextEndDate) < startOfUtcDay(todayMidnight)
          ) {
            // Clear stale historical discontinuation date on explicit reactivation unless a new endDate was passed
            nextEndDate = null;
          }
        } else if (targetStatus === 'DISCONTINUED') {
          if (payload.endDate === undefined && !nextEndDate) {
            nextEndDate = todayMidnight;
          }
        }

        if (nextEndDate && startOfUtcDay(nextEndDate) < startOfUtcDay(nextStartDate)) {
          throw new AppError(400, 'INVALID_DATE_RANGE', 'End date cannot be earlier than start date');
        }

        const nextIsActive = targetStatus === 'ACTIVE';

        const existingRule = await tx.recurrenceRule.findUnique({
          where: { clientServiceId: enrollmentId },
        });
        let nextRuleActive = existingRule ? existingRule.isActive : null;

        if (existingRule) {
          if (targetStatus === 'PAUSED' || targetStatus === 'DISCONTINUED') {
            nextRuleActive = false;
          } else if (targetStatus === 'ACTIVE') {
            nextRuleActive = Boolean(payload.resumeRecurrence ?? true);
          }
          if (nextRuleActive !== existingRule.isActive) {
            await tx.recurrenceRule.update({
              where: { id: existingRule.id },
              data: { isActive: nextRuleActive },
            });
          }
        }

        const enrollment = await tx.clientService.update({
          where: { id: enrollmentId },
          data: {
            status: targetStatus,
            isActive: nextIsActive,
            checklistTemplateId: nextChecklistTemplateId,
            startDate: nextStartDate,
            endDate: nextEndDate,
          },
          include: ENROLLMENT_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CLIENT_SERVICE_STATUS_CHANGED',
          entityType: 'ClientService',
          entityId: enrollment.id,
          clientId: enrollment.clientId,
          ipAddress,
          userAgent,
          metadata: {
            serviceId: enrollment.serviceId,
            previousStatus: existing.status,
            newStatus: enrollment.status,
            previousIsActive: existing.isActive,
            newIsActive: enrollment.isActive,
            previousEndDate: existing.endDate || null,
            newEndDate: enrollment.endDate || null,
            previousChecklistTemplateId: existing.checklistTemplateId || null,
            newChecklistTemplateId: enrollment.checklistTemplateId || null,
            recurrenceActive: nextRuleActive,
            reason: payload.reason || null,
          },
          tx,
        });

        return enrollment;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatClientServiceForActor(updated, actor.role);
  } catch (error) {
    handleEnrollmentErrors(error);
  }
}
