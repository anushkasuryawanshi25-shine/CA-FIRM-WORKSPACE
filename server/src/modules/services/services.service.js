import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { recordAuditEvent } from '../audit/audit.service.js';

function handleServiceUniqueConstraint(error) {
  if (error?.code !== 'P2002') {
    throw error;
  }
  const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
  if (target.includes('code')) {
    throw new AppError(409, 'DUPLICATE_SERVICE_CODE', 'A service with this code already exists');
  }
  throw new AppError(409, 'DUPLICATE_SERVICE', 'Service identifier already exists');
}

function formatServiceSummary(row) {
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
    activeEnrollmentsCount: row._count?.clientServices ?? 0,
    filingsCount: row._count?.filings ?? 0,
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
            clientServices: true,
            filings: true,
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

  return {
    services: rows.map(formatServiceSummary),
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
          clientServices: true,
          filings: true,
        },
      },
    },
  });

  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  if (actor.role === 'STAFF' && !service.isActive) {
    throw new AppError(403, 'FORBIDDEN', 'Staff cannot access inactive services');
  }

  return formatServiceSummary(service);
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

    return formatServiceSummary(created);
  } catch (error) {
    handleServiceUniqueConstraint(error);
  }
}

export async function updateService({ serviceId, actor, payload, ipAddress, userAgent }) {
  const existing = await prisma.service.findUnique({
    where: { id: serviceId },
  });
  if (!existing) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service not found');
  }

  const updateData = {};
  for (const field of ['code', 'name', 'category', 'description', 'defaultFrequency', 'requiresReceiptFile', 'isActive']) {
    if (payload[field] !== undefined) {
      updateData[field] = payload[field];
    }
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (updateData.code && updateData.code !== existing.code) {
        const duplicate = await tx.service.findFirst({
          where: { code: updateData.code, id: { not: serviceId } },
          select: { id: true },
        });
        if (duplicate) {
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
    });

    return formatServiceSummary(updated);
  } catch (error) {
    handleServiceUniqueConstraint(error);
  }
}
