import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { recordAuditEvent } from '../audit/audit.service.js';

const ITEM_ORDER_BY = [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }];

function handleChecklistConcurrencyError(
  error,
  code = 'CONCURRENT_DEFAULT_CONFLICT',
  message = 'Concurrent default checklist update detected. Please retry your request.'
) {
  if (isTransientMysqlLockError(error)) {
    throw new AppError(409, code, message);
  }
  throw error;
}

function formatChecklistItem(item) {
  return {
    id: item.id,
    templateId: item.templateId,
    title: item.title,
    description: item.description || null,
    acceptedFormats: item.acceptedFormats,
    isMandatory: Boolean(item.isMandatory),
    sortOrder: item.sortOrder,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function formatTemplate(template, includeItems = false) {
  return {
    id: template.id,
    serviceId: template.serviceId || null,
    name: template.name,
    description: template.description || null,
    isDefaultForService: Boolean(template.isDefaultForService),
    isActive: Boolean(template.isActive),
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
    itemsCount: template._count?.items ?? (Array.isArray(template.items) ? template.items.length : 0),
    service: template.service
      ? {
          id: template.service.id,
          code: template.service.code,
          name: template.service.name,
          category: template.service.category,
          isActive: Boolean(template.service.isActive),
        }
      : null,
    createdBy: template.createdBy
      ? {
          id: template.createdBy.id,
          fullName: template.createdBy.fullName,
        }
      : null,
    ...(includeItems
      ? {
          items: Array.isArray(template.items) ? template.items.map(formatChecklistItem) : [],
        }
      : {}),
  };
}

/**
 * Level 1 Lock: Locks the target Service row inside the active transaction to serialize
 * concurrent default-template assignments in consistent hierarchy order before template locks.
 */
async function lockServiceRowAndValidate(tx, serviceId, requireActive) {
  let serviceRows;
  if (typeof tx.$queryRaw === 'function') {
    serviceRows = await tx.$queryRaw`SELECT id, isActive FROM services WHERE id = ${serviceId} FOR UPDATE`;
  } else {
    const found = await tx.service.findUnique({
      where: { id: serviceId },
      select: { id: true, isActive: true },
    });
    serviceRows = found ? [found] : [];
  }

  const service = Array.isArray(serviceRows) ? serviceRows[0] : null;
  if (!service) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Linked service was not found');
  }
  const isActive = Boolean(service.isActive);
  if (requireActive && !isActive) {
    throw new AppError(409, 'SERVICE_INACTIVE', 'Cannot link or set default on an inactive service');
  }
  return { id: service.id, isActive };
}

/**
 * Level 2 Lock: Locks the parent ChecklistTemplate row inside the active transaction to
 * serialize all template edits and item mutations (add, edit, remove, reorder) on that template.
 */
async function lockTemplateRow(tx, templateId) {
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

  const template = Array.isArray(rows) ? rows[0] : null;
  if (!template) {
    throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Checklist template not found');
  }

  return {
    ...template,
    isDefaultForService: Boolean(template.isDefaultForService),
    isActive: Boolean(template.isActive),
  };
}

async function normalizeTemplateItemOrders(tx, templateId, orderedIds) {
  const existing = await tx.checklistItem.findMany({
    where: { templateId },
    orderBy: ITEM_ORDER_BY,
    select: { id: true, sortOrder: true },
  });

  const targetIds = orderedIds || existing.map((item) => item.id);
  const currentOrderMap = new Map(existing.map((item) => [item.id, item.sortOrder]));

  for (let index = 0; index < targetIds.length; index += 1) {
    const id = targetIds[index];
    if (currentOrderMap.get(id) !== index) {
      await tx.checklistItem.update({
        where: { id },
        data: { sortOrder: index },
      });
    }
  }
}

export async function listChecklistTemplates({
  actor,
  page = 1,
  limit = 20,
  search = '',
  serviceId,
  eligibleForServiceId,
  isDefaultForService = 'ALL',
  isActive,
  sortBy = 'name',
  sortOrder = 'asc',
}) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access checklist templates');
  }

  if (actor.role === 'STAFF' && isActive !== undefined && isActive !== 'true') {
    throw new AppError(403, 'FORBIDDEN', 'Staff can only view active checklist templates');
  }

  if (actor.role === 'STAFF' && serviceId && serviceId !== 'GENERIC') {
    const svc = await prisma.service.findUnique({
      where: { id: serviceId },
      select: { id: true, isActive: true },
    });
    if (!svc || !svc.isActive) {
      throw new AppError(403, 'FORBIDDEN', 'Staff cannot access checklists for inactive or unavailable services');
    }
  }

  if (actor.role === 'STAFF' && eligibleForServiceId) {
    const svc = await prisma.service.findUnique({
      where: { id: eligibleForServiceId },
      select: { id: true, isActive: true },
    });
    if (!svc || !svc.isActive) {
      throw new AppError(403, 'FORBIDDEN', 'Staff cannot access checklists for inactive or unavailable services');
    }
  }

  const effectiveIsActive = actor.role === 'STAFF' ? 'true' : (isActive || 'ALL');
  const where = {};
  const andClauses = [];

  if (effectiveIsActive === 'true') {
    where.isActive = true;
  } else if (effectiveIsActive === 'false') {
    where.isActive = false;
  }

  if (actor.role === 'STAFF') {
    andClauses.push({
      OR: [{ serviceId: null }, { service: { isActive: true } }],
    });
  }

  if (eligibleForServiceId) {
    andClauses.push({
      OR: [{ serviceId: eligibleForServiceId }, { serviceId: null }],
    });
  } else if (serviceId === 'GENERIC') {
    where.serviceId = null;
  } else if (serviceId) {
    where.serviceId = serviceId;
  }

  if (isDefaultForService === 'true') {
    where.isDefaultForService = true;
  } else if (isDefaultForService === 'false') {
    where.isDefaultForService = false;
  }

  if (search) {
    andClauses.push({
      OR: [{ name: { contains: search } }, { description: { contains: search } }],
    });
  }

  if (andClauses.length > 0) {
    where.AND = andClauses;
  }

  const skip = (page - 1) * limit;
  const baseOrderBy =
    sortBy === 'createdAt' ? [{ createdAt: sortOrder }] : [{ [sortBy]: sortOrder }, { createdAt: 'desc' }];
  const orderBy = eligibleForServiceId ? [{ isDefaultForService: 'desc' }, ...baseOrderBy] : baseOrderBy;

  const staffEligibleWhere = {
    isActive: true,
    OR: [{ serviceId: null }, { service: { isActive: true } }],
  };

  const [total, rows, activeCount, inactiveCount] = await Promise.all([
    prisma.checklistTemplate.count({ where }),
    prisma.checklistTemplate.findMany({
      where,
      include: {
        service: { select: { id: true, code: true, name: true, category: true, isActive: true } },
        createdBy: { select: { id: true, fullName: true } },
        _count: { select: { items: true } },
      },
      orderBy,
      skip,
      take: limit,
    }),
    prisma.checklistTemplate.count({
      where: actor.role === 'STAFF' ? staffEligibleWhere : { isActive: true },
    }),
    actor.role === 'ADMIN' ? prisma.checklistTemplate.count({ where: { isActive: false } }) : Promise.resolve(0),
  ]);

  return {
    templates: rows.map((row) => formatTemplate(row, false)),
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

export async function getChecklistTemplateById({ templateId, actor }) {
  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access checklist templates');
  }

  const template = await prisma.checklistTemplate.findUnique({
    where: { id: templateId },
    include: {
      service: { select: { id: true, code: true, name: true, category: true, isActive: true } },
      createdBy: { select: { id: true, fullName: true } },
      items: { orderBy: ITEM_ORDER_BY },
      _count: { select: { items: true } },
    },
  });

  if (actor.role === 'STAFF') {
    if (!template || !template.isActive || (template.serviceId && !template.service?.isActive)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Staff cannot access inactive checklist templates or templates linked to inactive services'
      );
    }
    return formatTemplate(template, true);
  }

  if (!template) {
    throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Checklist template not found');
  }

  return formatTemplate(template, true);
}

export async function createChecklistTemplate({ actor, payload, ipAddress, userAgent }) {
  const targetServiceId = payload.serviceId ?? null;
  const targetActive = payload.isActive ?? true;
  const targetDefault = payload.isDefaultForService ?? false;

  if (targetDefault && !targetServiceId) {
    throw new AppError(400, 'INVALID_DEFAULT_CHECKLIST', 'A generic checklist template cannot be marked as a service default');
  }
  if (targetDefault && !targetActive) {
    throw new AppError(400, 'INVALID_DEFAULT_CHECKLIST', 'Only an active checklist template can be marked as the service default');
  }

  try {
    const created = await prisma.$transaction(
      async (tx) => {
        // Level 1 Lock before any checklist_templates read/write
        if (targetServiceId) {
          await lockServiceRowAndValidate(tx, targetServiceId, targetActive || targetDefault);
        }

        if (targetDefault && targetServiceId) {
          await tx.checklistTemplate.updateMany({
            where: { serviceId: targetServiceId, isDefaultForService: true },
            data: { isDefaultForService: false },
          });
        }

        const template = await tx.checklistTemplate.create({
          data: {
            serviceId: targetServiceId,
            name: payload.name,
            description: payload.description ?? null,
            isDefaultForService: targetDefault,
            isActive: targetActive,
            createdById: actor.id,
            ...(payload.items?.length
              ? {
                  items: {
                    create: payload.items.map((item, idx) => ({
                      title: item.title,
                      description: item.description ?? null,
                      acceptedFormats: item.acceptedFormats,
                      isMandatory: item.isMandatory ?? true,
                      sortOrder: idx,
                    })),
                  },
                }
              : {}),
          },
          include: {
            service: { select: { id: true, code: true, name: true, category: true, isActive: true } },
            createdBy: { select: { id: true, fullName: true } },
            items: { orderBy: ITEM_ORDER_BY },
            _count: { select: { items: true } },
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CHECKLIST_TEMPLATE_CREATED',
          entityType: 'ChecklistTemplate',
          entityId: template.id,
          ipAddress,
          userAgent,
          metadata: {
            name: template.name,
            serviceId: template.serviceId,
            isDefaultForService: template.isDefaultForService,
            isActive: template.isActive,
            initialItemsCount: template.items.length,
          },
          tx,
        });

        return template;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatTemplate(created, true);
  } catch (error) {
    handleChecklistConcurrencyError(error);
  }
}

export async function updateChecklistTemplate({ templateId, actor, payload, ipAddress, userAgent }) {
  // Non-locking discovery read so Level 1 (services) locks are always acquired BEFORE Level 2 (checklist_templates)
  const preExisting = await prisma.checklistTemplate.findUnique({
    where: { id: templateId },
    select: { id: true, serviceId: true },
  });
  if (!preExisting) {
    throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Checklist template not found');
  }

  const candidateServiceIds = [...new Set([preExisting.serviceId, payload.serviceId].filter(Boolean))].sort();

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        // Level 1 Locks: lock candidate Service rows in ascending ID order first
        const lockedServices = new Map();
        for (const svcId of candidateServiceIds) {
          const svc = await lockServiceRowAndValidate(tx, svcId, false);
          lockedServices.set(svcId, svc);
        }

        // Level 2 Lock: lock target template row after Service locks
        const existing = await lockTemplateRow(tx, templateId);

        const nextServiceId = payload.serviceId !== undefined ? payload.serviceId : existing.serviceId;
        const nextIsActive = payload.isActive !== undefined ? payload.isActive : existing.isActive;
        const deactivating = payload.isActive === false && existing.isActive === true;

        // If another concurrent transaction reassigned this template to an unlocked service, abort cleanly as 409
        if (
          (existing.serviceId && !lockedServices.has(existing.serviceId)) ||
          (nextServiceId && !lockedServices.has(nextServiceId))
        ) {
          throw new AppError(
            409,
            'CONCURRENT_DEFAULT_CONFLICT',
            'Concurrent checklist template update detected. Please retry your request.'
          );
        }

        // Deactivating clears default flag; never auto-promotes another template.
        let nextIsDefault =
          payload.isDefaultForService !== undefined ? payload.isDefaultForService : existing.isDefaultForService;

        if (!nextIsActive) {
          if (payload.isDefaultForService === true) {
            throw new AppError(
              400,
              'INVALID_DEFAULT_CHECKLIST',
              'Only an active checklist template can be designated as default'
            );
          }
          nextIsDefault = false;
        }

        if (nextIsDefault && !nextServiceId) {
          throw new AppError(
            400,
            'INVALID_DEFAULT_CHECKLIST',
            'A generic checklist template cannot be marked as a service default'
          );
        }

        const serviceLinkChanged = payload.serviceId !== undefined && payload.serviceId !== existing.serviceId;
        const reactivating = payload.isActive === true && existing.isActive === false;

        // Enforce active linked service only when changing linkage, reactivating, or explicitly setting default.
        // Metadata updates (name/description/deactivation) on an already-linked template remain valid.
        const explicitlySettingDefault = payload.isDefaultForService === true && existing.isDefaultForService !== true;
        if (nextServiceId && (serviceLinkChanged || reactivating || explicitlySettingDefault)) {
          const targetService = lockedServices.get(nextServiceId);
          if (nextIsActive && !targetService?.isActive) {
            throw new AppError(409, 'SERVICE_INACTIVE', 'Cannot link or set default on an inactive service');
          }
        }

        // Guard reactivation so it never creates conflicting active defaults on the same service
        if (reactivating && nextIsDefault && nextServiceId) {
          const conflictingDefault = await tx.checklistTemplate.findFirst({
            where: {
              serviceId: nextServiceId,
              id: { not: templateId },
              isDefaultForService: true,
              isActive: true,
            },
            select: { id: true },
          });
          if (conflictingDefault && payload.isDefaultForService !== true) {
            nextIsDefault = false;
          }
        }

        if (nextIsDefault && nextIsActive && nextServiceId) {
          await tx.checklistTemplate.updateMany({
            where: {
              serviceId: nextServiceId,
              id: { not: templateId },
              isDefaultForService: true,
            },
            data: { isDefaultForService: false },
          });
        }

        const updateData = {
          ...(payload.name !== undefined ? { name: payload.name } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.serviceId !== undefined ? { serviceId: nextServiceId } : {}),
          ...(payload.isActive !== undefined ? { isActive: nextIsActive } : {}),
          ...(payload.isDefaultForService !== undefined || deactivating || (reactivating && !nextIsDefault)
            ? { isDefaultForService: nextIsDefault }
            : {}),
        };

        const template = await tx.checklistTemplate.update({
          where: { id: templateId },
          data: updateData,
          include: {
            service: { select: { id: true, code: true, name: true, category: true, isActive: true } },
            createdBy: { select: { id: true, fullName: true } },
            items: { orderBy: ITEM_ORDER_BY },
            _count: { select: { items: true } },
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: deactivating || reactivating ? 'CHECKLIST_TEMPLATE_STATUS_CHANGED' : 'CHECKLIST_TEMPLATE_UPDATED',
          entityType: 'ChecklistTemplate',
          entityId: template.id,
          ipAddress,
          userAgent,
          metadata: {
            name: template.name,
            serviceId: template.serviceId,
            isDefaultForService: template.isDefaultForService,
            isActive: template.isActive,
            updatedFields: Object.keys(updateData),
          },
          tx,
        });

        return template;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatTemplate(updated, true);
  } catch (error) {
    handleChecklistConcurrencyError(error);
  }
}

export async function addChecklistItem({ templateId, actor, payload, ipAddress, userAgent }) {
  try {
    const item = await prisma.$transaction(
      async (tx) => {
        // Level 2 Lock: serialize all item mutations on this parent template before reading items
        await lockTemplateRow(tx, templateId);

        const existingItems = await tx.checklistItem.findMany({
          where: { templateId },
          orderBy: ITEM_ORDER_BY,
          select: { id: true, sortOrder: true },
        });

        const hasExplicitOrder = payload.sortOrder !== undefined;
        const targetIndex = hasExplicitOrder
          ? Math.min(Math.max(0, payload.sortOrder), existingItems.length)
          : existingItems.length;

        const created = await tx.checklistItem.create({
          data: {
            templateId,
            title: payload.title,
            description: payload.description ?? null,
            acceptedFormats: payload.acceptedFormats,
            isMandatory: payload.isMandatory,
            sortOrder: targetIndex,
          },
        });

        // Re-sequence to guarantee strictly contiguous 0..n unique positions
        const orderedIds = existingItems.map((row) => row.id);
        orderedIds.splice(targetIndex, 0, created.id);
        await normalizeTemplateItemOrders(tx, templateId, orderedIds);

        const refreshed = (await tx.checklistItem.findUnique({ where: { id: created.id } })) || created;

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CHECKLIST_ITEM_ADDED',
          entityType: 'ChecklistItem',
          entityId: refreshed.id,
          ipAddress,
          userAgent,
          metadata: {
            templateId,
            title: refreshed.title,
            isMandatory: refreshed.isMandatory,
            sortOrder: refreshed.sortOrder,
          },
          tx,
        });

        return refreshed;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatChecklistItem(item);
  } catch (error) {
    handleChecklistConcurrencyError(
      error,
      'CONCURRENT_ITEM_UPDATE_CONFLICT',
      'Concurrent checklist item update detected. Please retry your request.'
    );
  }
}

export async function updateChecklistItem({ templateId, itemId, actor, payload, ipAddress, userAgent }) {
  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        // Level 2 Lock: lock parent template before reading or modifying checklist items
        await lockTemplateRow(tx, templateId);

        const existing = await tx.checklistItem.findUnique({
          where: { id: itemId },
        });

        if (!existing || existing.templateId !== templateId) {
          throw new AppError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Checklist item not found for this template');
        }

        const updateData = {};
        for (const field of ['title', 'description', 'acceptedFormats', 'isMandatory']) {
          if (payload[field] !== undefined) {
            updateData[field] = payload[field];
          }
        }

        if (Object.keys(updateData).length > 0) {
          await tx.checklistItem.update({
            where: { id: itemId },
            data: updateData,
          });
        }

        if (payload.sortOrder !== undefined) {
          const allItems = await tx.checklistItem.findMany({
            where: { templateId },
            orderBy: ITEM_ORDER_BY,
            select: { id: true },
          });
          const remainingIds = allItems.map((i) => i.id).filter((id) => id !== itemId);
          const boundedIdx = Math.min(Math.max(0, payload.sortOrder), remainingIds.length);
          remainingIds.splice(boundedIdx, 0, itemId);
          await normalizeTemplateItemOrders(tx, templateId, remainingIds);
        }

        const row = (await tx.checklistItem.findUnique({ where: { id: itemId } })) || existing;

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CHECKLIST_ITEM_UPDATED',
          entityType: 'ChecklistItem',
          entityId: row.id,
          ipAddress,
          userAgent,
          metadata: {
            templateId,
            updatedFields: Object.keys(payload),
          },
          tx,
        });

        return row;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatChecklistItem(updated);
  } catch (error) {
    handleChecklistConcurrencyError(
      error,
      'CONCURRENT_ITEM_UPDATE_CONFLICT',
      'Concurrent checklist item update detected. Please retry your request.'
    );
  }
}

export async function removeChecklistItem({ templateId, itemId, actor, ipAddress, userAgent }) {
  try {
    await prisma.$transaction(
      async (tx) => {
        // Level 2 Lock: lock parent template before verifying/deleting item & compacting order
        await lockTemplateRow(tx, templateId);

        const existing = await tx.checklistItem.findUnique({
          where: { id: itemId },
          select: { id: true, templateId: true, title: true },
        });

        if (!existing || existing.templateId !== templateId) {
          throw new AppError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Checklist item not found for this template');
        }

        // RequestItem.checklistItemId uses ON DELETE SET NULL so historical document requests remain intact
        await tx.checklistItem.delete({
          where: { id: itemId },
        });

        await normalizeTemplateItemOrders(tx, templateId);

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CHECKLIST_ITEM_REMOVED',
          entityType: 'ChecklistItem',
          entityId: existing.id,
          ipAddress,
          userAgent,
          metadata: {
            templateId,
            title: existing.title,
          },
          tx,
        });
      },
      { isolationLevel: 'Serializable' }
    );

    return { removed: true, id: itemId };
  } catch (error) {
    handleChecklistConcurrencyError(
      error,
      'CONCURRENT_ITEM_UPDATE_CONFLICT',
      'Concurrent checklist item update detected. Please retry your request.'
    );
  }
}

export async function reorderChecklistItems({ templateId, itemIds, actor, ipAddress, userAgent }) {
  try {
    const reordered = await prisma.$transaction(
      async (tx) => {
        // Level 2 Lock: serialize concurrent reorders and item list mutations on the parent template
        await lockTemplateRow(tx, templateId);

        const existingItems = await tx.checklistItem.findMany({
          where: { templateId },
          select: { id: true },
        });

        const existingIdSet = new Set(existingItems.map((i) => i.id));
        const submittedIdSet = new Set(itemIds);

        if (
          submittedIdSet.size !== itemIds.length ||
          itemIds.length !== existingItems.length ||
          !itemIds.every((id) => existingIdSet.has(id))
        ) {
          throw new AppError(
            400,
            'INVALID_REORDER_ITEMS',
            'Reorder request must include every checklist item belonging to this template exactly once'
          );
        }

        await normalizeTemplateItemOrders(tx, templateId, itemIds);

        const items = await tx.checklistItem.findMany({
          where: { templateId },
          orderBy: ITEM_ORDER_BY,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CHECKLIST_ITEMS_REORDERED',
          entityType: 'ChecklistTemplate',
          entityId: templateId,
          ipAddress,
          userAgent,
          metadata: {
            itemCount: items.length,
            orderedIds: itemIds,
          },
          tx,
        });

        return items;
      },
      { isolationLevel: 'Serializable' }
    );

    return reordered.map(formatChecklistItem);
  } catch (error) {
    handleChecklistConcurrencyError(
      error,
      'CONCURRENT_ITEM_UPDATE_CONFLICT',
      'Concurrent checklist item reorder detected. Please retry your request.'
    );
  }
}
