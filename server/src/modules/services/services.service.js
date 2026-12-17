import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { recordAuditEvent } from '../audit/audit.service.js';

function handleServiceMutationError(error) {
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_SERVICE_CONFLICT',
      'Concurrent service update detected. Please retry your request.'
    );
  }
  if (error?.code !== 'P2002') {
    throw error;
  }
  const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
  if (target.includes('code')) {
    throw new AppError(409, 'DUPLICATE_SERVICE_CODE', 'A service with this code already exists');
  }
  throw new AppError(409, 'DUPLICATE_SERVICE', 'Service identifier already exists');
}

function formatServiceSummary(row, actorRole = 'ADMIN', scopedMetrics = null) {
  const isStaff = actorRole === 'STAFF';
  const activeCount =
    scopedMetrics?.activeEnrollmentsMap?.get(row.id) ??
    row._count?.clientServices ??
    0;

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    description: row.description || null,
    defaultFrequency: row.defaultFrequency,
    requiresReceiptFile: Boolean(row.requiresReceiptFile),
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    checklistTemplatesCount: row._count?.checklistTemplates ?? (Array.isArray(row.checklistTemplates) ? row.checklistTemplates.length : 0),
    activeEnrollmentsCount: activeCount,
    ...(!isStaff
      ? {
          totalEnrollmentsCount:
            scopedMetrics?.totalEnrollmentsMap?.get(row.id) ?? row._count?.clientServices ?? 0,
          filingsCount: row._count?.filings ?? 0,
        }
      : {}),
    ...(Array.isArray(row.checklistTemplates)
      ? {
          checklistTemplates: row.checklistTemplates.map((t) => ({
            id: t.id,
            name: t.name,
            isDefaultForService: Boolean(t.isDefaultForService),
            isActive: Boolean(t.isActive),
            itemsCount: t._count?.items ?? 0,
          })),
        }
      : {}),
  };
}

async function computeScopedServiceEnrollmentCounts({ serviceIds, actor }) {
  const activeEnrollmentsMap = new Map();
  const totalEnrollmentsMap = new Map();
  if (!Array.isArray(serviceIds) || serviceIds.length === 0) {
    return { activeEnrollmentsMap, totalEnrollmentsMap };
  }
  if (typeof prisma.clientService?.groupBy !== 'function') {
    return { activeEnrollmentsMap: null, totalEnrollmentsMap: null };
  }

  const activeWhere = {
    serviceId: { in: serviceIds },
    status: 'ACTIVE',
    ...(actor.role === 'STAFF'
      ? {
          client: {
            status: { not: 'INACTIVE' },
            assignments: {
              some: {
                isActive: true,
                staffProfile: { userId: actor.id },
              },
            },
          },
        }
      : {}),
  };

  const [activeGrouped, totalGrouped] = await Promise.all([
    prisma.clientService.groupBy({
      by: ['serviceId'],
      where: activeWhere,
      _count: { _all: true },
    }),
    actor.role === 'ADMIN'
      ? prisma.clientService.groupBy({
          by: ['serviceId'],
          where: { serviceId: { in: serviceIds } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  for (const sid of serviceIds) {
    activeEnrollmentsMap.set(sid, 0);
    if (actor.role === 'ADMIN') {
      totalEnrollmentsMap.set(sid, 0);
    }
  }
  for (const row of activeGrouped || []) {
    activeEnrollmentsMap.set(row.serviceId, row._count?._all ?? 0);
  }
  for (const row of totalGrouped || []) {
    totalEnrollmentsMap.set(row.serviceId, row._count?._all ?? 0);
  }

  return { activeEnrollmentsMap, totalEnrollmentsMap };
}

export async function listServices({
  actor,
  page = 1,
  limit = 20,
  search = '',
  category = 'ALL',
  defaultFrequency = 'ALL',
  isActive,
  sortBy = 'code',
  sortOrder = 'asc',
}) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access the firm service catalog');
  }

  if (actor.role === 'STAFF' && isActive !== undefined && isActive !== 'true') {
    throw new AppError(403, 'FORBIDDEN', 'Staff can only view active firm services');
  }

  const effectiveIsActive = actor.role === 'STAFF' ? 'true' : (isActive || 'ALL');
  const where = {};

  if (effectiveIsActive === 'true') {
    where.isActive = true;
  } else if (effectiveIsActive === 'false') {
    where.isActive = false;
  }

  if (category && category !== 'ALL') {
    where.category = category;
  }

  if (defaultFrequency && defaultFrequency !== 'ALL') {
    where.defaultFrequency = defaultFrequency;
  }

  if (search) {
    where.OR = [
      { code: { contains: search } },
      { name: { contains: search } },
      { description: { contains: search } },
    ];
  }

  const skip = (page - 1) * limit;
  const orderBy =
    sortBy === 'createdAt' ? [{ createdAt: sortOrder }] : [{ [sortBy]: sortOrder }, { createdAt: 'desc' }];

  const [total, rows, activeCount, inactiveCount] = await Promise.all([
    prisma.service.count({ where }),
    prisma.service.findMany({
      where,
      include: {
        _count: {
          select: {
            checklistTemplates: actor.role === 'STAFF' ? { where: { isActive: true } } : true,
            ...(actor.role === 'ADMIN' ? { clientServices: true, filings: true } : {}),
          },
        },
      },
      orderBy,
      skip,
      take: limit,
    }),
    prisma.service.count({ where: { isActive: true } }),
    actor.role === 'ADMIN' ? prisma.service.count({ where: { isActive: false } }) : Promise.resolve(0),
  ]);

  const scopedMetrics = await computeScopedServiceEnrollmentCounts({
    serviceIds: rows.map((r) => r.id),
    actor,
  });

  return {
    services: rows.map((row) => formatServiceSummary(row, actor.role, scopedMetrics)),
    counts:
      actor.role === 'ADMIN'
        ? { total: activeCount + inactiveCount, active: activeCount, inactive: inactiveCount }
        : { total: activeCount, active: activeCount, inactive: 0 },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getServiceById({ serviceId, actor }) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access service details');
  }

  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    include: {
      checklistTemplates: {
        where: actor.role === 'STAFF' ? { isActive: true } : undefined,
        include: {
          _count: { select: { items: true } },
        },
        orderBy: [{ isDefaultForService: 'desc' }, { name: 'asc' }],
      },
      _count: {
        select: {
          checklistTemplates: actor.role === 'STAFF' ? { where: { isActive: true } } : true,
          ...(actor.role === 'ADMIN' ? { clientServices: true, filings: true } : {}),
        },
      },
    },
  });

  if (!service || (actor.role === 'STAFF' && !service.isActive)) {
    if (actor.role === 'STAFF') {
      throw new AppError(403, 'FORBIDDEN', 'Staff cannot access inactive or unavailable services');
    }
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  const scopedMetrics = await computeScopedServiceEnrollmentCounts({
    serviceIds: [service.id],
    actor,
  });

  return formatServiceSummary(service, actor.role, scopedMetrics);
}

export async function createService({ actor, payload, ipAddress, userAgent }) {
  try {
    const created = await prisma.$transaction(async (tx) => {
      const existingCode = await tx.service.findUnique({
        where: { code: payload.code },
        select: { id: true },
      });
      if (existingCode) {
        throw new AppError(409, 'DUPLICATE_SERVICE_CODE', 'A service with this code already exists');
      }

      const service = await tx.service.create({
        data: {
          code: payload.code,
          name: payload.name,
          category: payload.category,
          description: payload.description ?? null,
          defaultFrequency: payload.defaultFrequency,
          requiresReceiptFile: payload.requiresReceiptFile,
          isActive: payload.isActive,
        },
        include: {
          _count: { select: { checklistTemplates: true, clientServices: true, filings: true } },
        },
      });

      await recordAuditEvent({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'SERVICE_CREATED',
        entityType: 'Service',
        entityId: service.id,
        ipAddress,
        userAgent,
        metadata: {
          code: service.code,
          category: service.category,
          defaultFrequency: service.defaultFrequency,
          isActive: service.isActive,
        },
        tx,
      });

      return service;
    });

    return formatServiceSummary(created, actor.role);
  } catch (error) {
    handleServiceMutationError(error);
  }
}

export async function updateService({ serviceId, actor, payload, ipAddress, userAgent }) {
  const updateData = {};
  for (const field of ['code', 'name', 'category', 'description', 'defaultFrequency', 'requiresReceiptFile', 'isActive']) {
    if (payload[field] !== undefined) {
      updateData[field] = payload[field];
    }
  }

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        let lockedRows;
        if (typeof tx.$queryRaw === 'function') {
          lockedRows = await tx.$queryRaw`SELECT id, code, isActive FROM services WHERE id = ${serviceId} FOR UPDATE`;
        } else {
          const found = await tx.service.findUnique({
            where: { id: serviceId },
            select: { id: true, code: true, isActive: true },
          });
          lockedRows = found ? [found] : [];
        }
        const existing = Array.isArray(lockedRows) ? lockedRows[0] : null;
        if (!existing) {
          throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
        }
        existing.isActive = Boolean(existing.isActive);

        if (updateData.code && updateData.code !== existing.code) {
          const duplicate = await tx.service.findUnique({
            where: { code: updateData.code },
            select: { id: true },
          });
          if (duplicate && duplicate.id !== serviceId) {
            throw new AppError(409, 'DUPLICATE_SERVICE_CODE', 'A service with this code already exists');
          }
        }

        const service = await tx.service.update({
          where: { id: serviceId },
          data: updateData,
          include: {
            _count: { select: { checklistTemplates: true, clientServices: true, filings: true } },
          },
        });

        const statusChanged =
          updateData.isActive !== undefined && updateData.isActive !== existing.isActive;

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: statusChanged ? 'SERVICE_STATUS_CHANGED' : 'SERVICE_UPDATED',
          entityType: 'Service',
          entityId: service.id,
          ipAddress,
          userAgent,
          metadata: {
            code: service.code,
            updatedFields: Object.keys(updateData),
            ...(statusChanged ? { previousIsActive: existing.isActive, newIsActive: service.isActive } : {}),
          },
          tx,
        });

        return service;
      },
      { isolationLevel: 'Serializable' }
    );

    const scopedMetrics = await computeScopedServiceEnrollmentCounts({
      serviceIds: [updated.id],
      actor,
    });
    return formatServiceSummary(updated, actor.role, scopedMetrics);
  } catch (error) {
    handleServiceMutationError(error);
  }
}
