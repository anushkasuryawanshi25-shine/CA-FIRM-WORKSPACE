import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { assertClientAccess } from './clients.access.js';

function handleAssignmentMutationErrors(error) {
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_ASSIGNMENT_CONFLICT',
      'Concurrent client assignment modification detected. Please retry your request.'
    );
  }
  if (error?.code === 'P2002') {
    const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
    if (target.includes('clientId') && target.includes('staffProfileId')) {
      throw new AppError(409, 'DUPLICATE_ASSIGNMENT', 'This staff member is already assigned to this client');
    }
    throw new AppError(409, 'DUPLICATE_ASSIGNMENT', 'Client assignment already exists');
  }
  throw error;
}

function toUtcDateOrNull(dateStr) {
  if (dateStr === undefined) return undefined;
  if (dateStr === null) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function handleClientUniqueConstraint(error) {
  if (error?.code !== 'P2002') {
    throw error;
  }
  const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
  if (target.includes('clientCode')) {
    throw new AppError(409, 'DUPLICATE_CLIENT_CODE', 'A client with this client code already exists');
  }
  if (target.includes('pan')) {
    throw new AppError(409, 'DUPLICATE_PAN', 'A client with this PAN already exists');
  }
  if (target.includes('gstin')) {
    throw new AppError(409, 'DUPLICATE_GSTIN', 'A client with this GSTIN already exists');
  }
  throw new AppError(409, 'DUPLICATE_CLIENT', 'Client identifier already exists');
}

async function assertUniqueClientIdentifiers({ clientCode, pan, gstin, excludeClientId = null }, tx = prisma) {
  const orConditions = [];
  if (clientCode) orConditions.push({ clientCode });
  if (pan) orConditions.push({ pan });
  if (gstin) orConditions.push({ gstin });

  if (orConditions.length === 0) return;

  const existing = await tx.client.findFirst({
    where: {
      ...(excludeClientId ? { id: { not: excludeClientId } } : {}),
      OR: orConditions,
    },
    select: {
      id: true,
      clientCode: true,
      pan: true,
      gstin: true,
    },
  });

  if (!existing) return;
  if (clientCode && existing.clientCode === clientCode) {
    throw new AppError(409, 'DUPLICATE_CLIENT_CODE', 'A client with this client code already exists');
  }
  if (pan && existing.pan === pan) {
    throw new AppError(409, 'DUPLICATE_PAN', 'A client with this PAN already exists');
  }
  if (gstin && existing.gstin === gstin) {
    throw new AppError(409, 'DUPLICATE_GSTIN', 'A client with this GSTIN already exists');
  }
}

function formatClientUserItem(row) {
  return {
    id: row.id,
    clientId: row.clientId,
    userId: row.userId,
    designation: row.designation || null,
    isPrimaryContact: Boolean(row.isPrimaryContact),
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    user: row.user
      ? {
          id: row.user.id,
          fullName: row.user.fullName,
          email: row.user.email,
          phone: row.user.phone || null,
          role: row.user.role,
          status: row.user.status,
          lastLoginAt: row.user.lastLoginAt || null,
        }
      : null,
  };
}

function formatAssignmentItem(row) {
  return {
    id: row.id,
    clientId: row.clientId,
    staffProfileId: row.staffProfileId,
    assignmentRole: row.assignmentRole,
    isActive: Boolean(row.isActive),
    assignedAt: row.assignedAt,
    unassignedAt: row.unassignedAt || null,
    updatedAt: row.updatedAt,
    assignedBy: row.assignedBy
      ? {
          id: row.assignedBy.id,
          fullName: row.assignedBy.fullName,
          email: row.assignedBy.email,
        }
      : null,
    staff: row.staffProfile
      ? {
          id: row.staffProfile.id,
          userId: row.staffProfile.userId,
          employeeCode: row.staffProfile.employeeCode || null,
          designation: row.staffProfile.designation,
          department: row.staffProfile.department || null,
          isAvailable: Boolean(row.staffProfile.isAvailable),
          fullName: row.staffProfile.user?.fullName || null,
          email: row.staffProfile.user?.email || null,
          phone: row.staffProfile.user?.phone || null,
          status: row.staffProfile.user?.status || null,
        }
      : null,
  };
}

function formatBaseClient(client) {
  return {
    id: client.id,
    clientCode: client.clientCode,
    legalName: client.legalName,
    tradeName: client.tradeName || null,
    entityType: client.entityType,
    pan: client.pan || null,
    gstin: client.gstin || null,
    tan: client.tan || null,
    cin: client.cin || null,
    contactPerson: client.contactPerson || null,
    primaryEmail: client.primaryEmail || null,
    primaryPhone: client.primaryPhone || null,
    addressLine: client.addressLine || null,
    city: client.city || null,
    state: client.state || null,
    pincode: client.pincode || null,
    onboardingDate: client.onboardingDate ? client.onboardingDate.toISOString().slice(0, 10) : null,
    status: client.status,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

function formatClientListItemForRole(client, role) {
  const base = formatBaseClient(client);
  if (role === 'CLIENT') {
    const myLink = Array.isArray(client.clientUsers) ? client.clientUsers[0] || null : null;
    return {
      ...base,
      portalLink: myLink
        ? {
            id: myLink.id,
            designation: myLink.designation || null,
            isPrimaryContact: Boolean(myLink.isPrimaryContact),
            isActive: Boolean(myLink.isActive),
          }
        : null,
    };
  }

  const activeAssignments = Array.isArray(client.assignments) ? client.assignments : [];
  const activeUsers = Array.isArray(client.clientUsers) ? client.clientUsers : [];

  return {
    ...base,
    internalSummary: client.internalSummary || null,
    activeAssignmentsCount: activeAssignments.length,
    activePortalUsersCount: activeUsers.length,
    ...(role === 'STAFF'
      ? {
          myAssignmentRole: activeAssignments[0]?.assignmentRole || null,
        }
      : {}),
  };
}

export async function listClients({
  actor,
  page = 1,
  limit = 20,
  search = '',
  entityType = 'ALL',
  status = 'ALL',
  sortBy = 'createdAt',
  sortOrder = 'desc',
}) {
  const where = {};

  if (actor.role === 'STAFF') {
    where.assignments = {
      some: {
        isActive: true,
        staffProfile: {
          userId: actor.id,
          user: { status: 'ACTIVE' },
        },
      },
    };
    where.status = { not: 'INACTIVE' };
  } else if (actor.role === 'CLIENT') {
    where.clientUsers = {
      some: {
        userId: actor.id,
        isActive: true,
        user: { status: 'ACTIVE' },
      },
    };
    where.status = { not: 'INACTIVE' };
  }

  if (entityType && entityType !== 'ALL') {
    where.entityType = entityType;
  }

  if (status && status !== 'ALL') {
    if (actor.role === 'ADMIN') {
      where.status = status;
    } else if (status === 'INACTIVE') {
      return {
        clients: [],
        counts: { total: 0, ONBOARDING: 0, ACTIVE: 0, INACTIVE: 0 },
        pagination: { page, limit, total: 0, totalPages: 1 },
      };
    } else {
      where.status = status;
    }
  }

  if (search) {
    where.OR = [
      { clientCode: { contains: search } },
      { legalName: { contains: search } },
      { tradeName: { contains: search } },
      { pan: { contains: search } },
      { gstin: { contains: search } },
      { contactPerson: { contains: search } },
      { primaryEmail: { contains: search.toLowerCase() } },
    ];
  }

  const baseScopeWhere = {};
  if (actor.role === 'STAFF') {
    baseScopeWhere.assignments = where.assignments;
    baseScopeWhere.status = { not: 'INACTIVE' };
  } else if (actor.role === 'CLIENT') {
    baseScopeWhere.clientUsers = where.clientUsers;
    baseScopeWhere.status = { not: 'INACTIVE' };
  }

  const skip = (page - 1) * limit;

  const includeForRole =
    actor.role === 'CLIENT'
      ? {
          clientUsers: {
            where: { userId: actor.id, isActive: true },
            take: 1,
          },
        }
      : {
          assignments: {
            where:
              actor.role === 'STAFF'
                ? { isActive: true, staffProfile: { userId: actor.id } }
                : { isActive: true },
            select: { id: true, assignmentRole: true },
          },
          clientUsers: {
            where: { isActive: true },
            select: { id: true },
          },
        };

  const orderBy =
    sortBy === 'createdAt'
      ? [{ createdAt: sortOrder }]
      : [{ [sortBy]: sortOrder }, { createdAt: 'desc' }];

  const [total, rows, groupedCounts] = await Promise.all([
    prisma.client.count({ where }),
    prisma.client.findMany({
      where,
      include: includeForRole,
      orderBy,
      skip,
      take: limit,
    }),
    prisma.client.groupBy({
      by: ['status'],
      where: baseScopeWhere,
      _count: { _all: true },
    }),
  ]);

  const counts = { total: 0, ONBOARDING: 0, ACTIVE: 0, INACTIVE: 0 };
  for (const row of groupedCounts) {
    counts[row.status] = row._count._all;
    counts.total += row._count._all;
  }

  return {
    clients: rows.map((row) => formatClientListItemForRole(row, actor.role)),
    counts,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function createClient({ actor, payload, ipAddress, userAgent }) {
  const onboardingDate = toUtcDateOrNull(payload.onboardingDate);

  try {
    const created = await prisma.$transaction(async (tx) => {
      await assertUniqueClientIdentifiers(
        {
          clientCode: payload.clientCode,
          pan: payload.pan || null,
          gstin: payload.gstin || null,
        },
        tx
      );

      const client = await tx.client.create({
        data: {
          clientCode: payload.clientCode,
          legalName: payload.legalName,
          tradeName: payload.tradeName ?? null,
          entityType: payload.entityType,
          pan: payload.pan ?? null,
          gstin: payload.gstin ?? null,
          tan: payload.tan ?? null,
          cin: payload.cin ?? null,
          contactPerson: payload.contactPerson ?? null,
          primaryEmail: payload.primaryEmail ?? null,
          primaryPhone: payload.primaryPhone ?? null,
          addressLine: payload.addressLine ?? null,
          city: payload.city ?? null,
          state: payload.state ?? null,
          pincode: payload.pincode ?? null,
          onboardingDate: onboardingDate ?? null,
          status: payload.status || 'ONBOARDING',
          internalSummary: payload.internalSummary ?? null,
          createdById: actor.id,
        },
      });

      await recordAuditEvent({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'CLIENT_CREATED',
        entityType: 'Client',
        entityId: client.id,
        clientId: client.id,
        ipAddress,
        userAgent,
        metadata: {
          clientCode: client.clientCode,
          entityType: client.entityType,
          status: client.status,
        },
        tx,
      });

      return client;
    });

    return formatClientListItemForRole(created, actor.role);
  } catch (error) {
    handleClientUniqueConstraint(error);
  }
}

export async function getClientById({ clientId, actor }) {
  const { client, assignment, clientUser } = await assertClientAccess({
    clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  if (actor.role === 'CLIENT') {
    return {
      ...formatBaseClient(client),
      portalLink: {
        id: clientUser.id,
        designation: clientUser.designation || null,
        isPrimaryContact: Boolean(clientUser.isPrimaryContact),
        isActive: Boolean(clientUser.isActive),
        createdAt: clientUser.createdAt,
      },
    };
  }

  const [assignments, clientUsers, auditLogs, createdBy] = await Promise.all([
    prisma.clientAssignment.findMany({
      where: { clientId, ...(actor.role === 'STAFF' ? { isActive: true } : {}) },
      include: {
        assignedBy: { select: { id: true, fullName: true, email: true } },
        staffProfile: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: [{ isActive: 'desc' }, { assignedAt: 'desc' }],
    }),
    prisma.clientUser.findMany({
      where: { clientId, ...(actor.role === 'STAFF' ? { isActive: true } : {}) },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            role: true,
            status: true,
            lastLoginAt: true,
          },
        },
      },
      orderBy: [{ isPrimaryContact: 'desc' }, { createdAt: 'asc' }],
    }),
    actor.role === 'ADMIN'
      ? prisma.auditLog.findMany({
          where: { clientId },
          include: {
            actor: { select: { id: true, fullName: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        })
      : Promise.resolve([]),
    actor.role === 'ADMIN'
      ? prisma.user.findUnique({
          where: { id: client.createdById },
          select: { id: true, fullName: true, email: true },
        })
      : Promise.resolve(null),
  ]);

  return {
    ...formatBaseClient(client),
    internalSummary: client.internalSummary || null,
    myAssignmentRole: assignment?.assignmentRole || null,
    ...(actor.role === 'ADMIN' ? { createdBy } : {}),
    assignments: assignments.map(formatAssignmentItem),
    clientUsers: clientUsers.map(formatClientUserItem),
    ...(actor.role === 'ADMIN'
      ? {
          auditLogs: auditLogs.map((log) => ({
            id: log.id,
            action: log.action,
            entityType: log.entityType,
            entityId: log.entityId,
            actorRole: log.actorRole,
            actor: log.actor || null,
            metadata: log.metadata || null,
            createdAt: log.createdAt,
          })),
        }
      : {}),
  };
}

export async function updateClient({ clientId, actor, payload, ipAddress, userAgent }) {
  const existing = await prisma.client.findUnique({ where: { id: clientId } });
  if (!existing) {
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }

  const updateData = {};
  const fields = [
    'clientCode',
    'legalName',
    'tradeName',
    'entityType',
    'pan',
    'gstin',
    'tan',
    'cin',
    'contactPerson',
    'primaryEmail',
    'primaryPhone',
    'addressLine',
    'city',
    'state',
    'pincode',
    'internalSummary',
  ];

  for (const field of fields) {
    if (payload[field] !== undefined) {
      updateData[field] = payload[field];
    }
  }
  if (payload.onboardingDate !== undefined) {
    updateData.onboardingDate = toUtcDateOrNull(payload.onboardingDate);
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await assertUniqueClientIdentifiers(
        {
          clientCode: updateData.clientCode,
          pan: updateData.pan,
          gstin: updateData.gstin,
          excludeClientId: clientId,
        },
        tx
      );

      const client = await tx.client.update({
        where: { id: clientId },
        data: updateData,
      });

      await recordAuditEvent({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'CLIENT_UPDATED',
        entityType: 'Client',
        entityId: client.id,
        clientId: client.id,
        ipAddress,
        userAgent,
        metadata: {
          updatedFields: Object.keys(updateData),
        },
        tx,
      });

      return client;
    });

    return formatClientListItemForRole(updated, actor.role);
  } catch (error) {
    handleClientUniqueConstraint(error);
  }
}

export async function updateClientStatus({ clientId, actor, status, reason, ipAddress, userAgent }) {
  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        let rows;
        if (typeof tx.$queryRaw === 'function') {
          rows = await tx.$queryRaw`SELECT id, clientCode, status FROM clients WHERE id = ${clientId} FOR UPDATE`;
        } else {
          const found = await tx.client.findUnique({
            where: { id: clientId },
            select: { id: true, clientCode: true, status: true },
          });
          rows = found ? [found] : [];
        }
        const existing = Array.isArray(rows) ? rows[0] : null;

        if (!existing) {
          throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
        }

        if (existing.status === status) {
          throw new AppError(400, 'STATUS_UNCHANGED', `Client is already in ${status} status`);
        }

        const client = await tx.client.update({
          where: { id: clientId },
          data: { status },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CLIENT_STATUS_CHANGED',
          entityType: 'Client',
          entityId: client.id,
          clientId: client.id,
          ipAddress,
          userAgent,
          metadata: {
            previousStatus: existing.status,
            newStatus: status,
            reason: reason || null,
          },
          tx,
        });

        return client;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatClientListItemForRole(updated, actor.role);
  } catch (error) {
    if (isTransientMysqlLockError(error)) {
      throw new AppError(
        409,
        'CONCURRENT_CLIENT_CONFLICT',
        'Concurrent client status modification detected. Please retry your request.'
      );
    }
    throw error;
  }
}

export async function listClientPortalUsers({ clientId, actor }) {
  await assertClientAccess({
    clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'Client portal users cannot list all entity contacts');
  }

  const rows = await prisma.clientUser.findMany({
    where: {
      clientId,
      ...(actor.role === 'STAFF' ? { isActive: true } : {}),
    },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          lastLoginAt: true,
        },
      },
    },
    orderBy: [{ isPrimaryContact: 'desc' }, { createdAt: 'asc' }],
  });

  return rows.map(formatClientUserItem);
}

export async function listEligiblePortalUsers({ clientId }) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) {
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }

  const existingLinks = await prisma.clientUser.findMany({
    where: { clientId, isActive: true },
    select: { userId: true },
  });
  const linkedUserIds = existingLinks.map((row) => row.userId);

  const eligibleUsers = await prisma.user.findMany({
    where: {
      role: 'CLIENT',
      status: { in: ['ACTIVE', 'PENDING_ACTIVATION'] },
      ...(linkedUserIds.length > 0 ? { id: { notIn: linkedUserIds } } : {}),
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      status: true,
    },
    orderBy: [{ fullName: 'asc' }],
    take: 100,
  });

  return eligibleUsers;
}

export async function linkClientPortalUser({ clientId, actor, payload, ipAddress, userAgent }) {
  const { userId, designation, isPrimaryContact } = payload;

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, status: true, clientCode: true },
  });
  if (!client) {
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }
  if (client.status === 'INACTIVE') {
    throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot link portal accounts to an inactive client profile');
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, role: true, status: true },
  });
  if (!targetUser) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Target user account not found');
  }
  if (targetUser.role !== 'CLIENT') {
    throw new AppError(400, 'INVALID_PORTAL_USER_ROLE', 'Only CLIENT-role accounts can be linked to a client profile');
  }
  if (!['ACTIVE', 'PENDING_ACTIVATION'].includes(targetUser.status)) {
    throw new AppError(409, 'USER_INACTIVE', 'Suspended or inactive user accounts cannot be linked to a client');
  }

  const linked = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientUser.findUnique({
      where: { clientId_userId: { clientId, userId } },
    });

    if (existing && existing.isActive) {
      throw new AppError(409, 'DUPLICATE_CLIENT_USER', 'This portal account is already linked to this client');
    }

    if (isPrimaryContact) {
      await tx.clientUser.updateMany({
        where: { clientId, isPrimaryContact: true },
        data: { isPrimaryContact: false },
      });
    }

    const row = existing
      ? await tx.clientUser.update({
          where: { id: existing.id },
          data: {
            isActive: true,
            designation: designation !== undefined ? designation : existing.designation,
            isPrimaryContact: Boolean(isPrimaryContact),
          },
          include: {
            user: {
              select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, lastLoginAt: true },
            },
          },
        })
      : await tx.clientUser.create({
          data: {
            clientId,
            userId,
            designation: designation ?? null,
            isPrimaryContact: Boolean(isPrimaryContact),
            isActive: true,
          },
          include: {
            user: {
              select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, lastLoginAt: true },
            },
          },
        });

    await recordAuditEvent({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLIENT_USER_LINKED',
      entityType: 'ClientUser',
      entityId: row.id,
      clientId,
      ipAddress,
      userAgent,
      metadata: {
        userId: targetUser.id,
        userEmail: targetUser.email,
        userStatus: targetUser.status,
        isPrimaryContact: row.isPrimaryContact,
      },
      tx,
    });

    return row;
  });

  return formatClientUserItem(linked);
}

export async function updateClientPortalUser({ clientId, clientUserId, actor, payload, ipAddress, userAgent }) {
  const existing = await prisma.clientUser.findUnique({
    where: { id: clientUserId },
    include: {
      client: { select: { id: true, status: true } },
      user: { select: { id: true, email: true, fullName: true, role: true, status: true } },
    },
  });

  if (!existing || existing.clientId !== clientId) {
    throw new AppError(404, 'CLIENT_USER_NOT_FOUND', 'Client portal mapping not found');
  }

  if (payload.isActive === true) {
    if (existing.client?.status === 'INACTIVE') {
      throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot activate portal mappings for an inactive client');
    }
    if (!['ACTIVE', 'PENDING_ACTIVATION'].includes(existing.user?.status)) {
      throw new AppError(409, 'USER_INACTIVE', 'Suspended or inactive user accounts cannot be reactivated on a client');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (payload.isPrimaryContact === true) {
      await tx.clientUser.updateMany({
        where: { clientId, id: { not: clientUserId }, isPrimaryContact: true },
        data: { isPrimaryContact: false },
      });
    }

    const row = await tx.clientUser.update({
      where: { id: clientUserId },
      data: {
        ...(payload.designation !== undefined ? { designation: payload.designation } : {}),
        ...(payload.isPrimaryContact !== undefined ? { isPrimaryContact: payload.isPrimaryContact } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
      },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, lastLoginAt: true },
        },
      },
    });

    await recordAuditEvent({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: payload.isActive === false ? 'CLIENT_USER_REVOKED' : 'CLIENT_USER_UPDATED',
      entityType: 'ClientUser',
      entityId: row.id,
      clientId,
      ipAddress,
      userAgent,
      metadata: {
        userId: existing.userId,
        userEmail: existing.user?.email || null,
        isPrimaryContact: row.isPrimaryContact,
        isActive: row.isActive,
      },
      tx,
    });

    return row;
  });

  return formatClientUserItem(updated);
}

export async function unlinkClientPortalUser({ clientId, clientUserId, actor, ipAddress, userAgent }) {
  const existing = await prisma.clientUser.findUnique({
    where: { id: clientUserId },
    include: {
      user: { select: { id: true, email: true } },
    },
  });

  if (!existing || existing.clientId !== clientId) {
    throw new AppError(404, 'CLIENT_USER_NOT_FOUND', 'Client portal mapping not found');
  }

  await prisma.$transaction(async (tx) => {
    await tx.clientUser.delete({
      where: { id: clientUserId },
    });

    await recordAuditEvent({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'CLIENT_USER_UNLINKED',
      entityType: 'ClientUser',
      entityId: existing.id,
      clientId,
      ipAddress,
      userAgent,
      metadata: {
        userId: existing.userId,
        userEmail: existing.user?.email || null,
      },
      tx,
    });
  });

  return { removed: true, id: clientUserId };
}

export async function listClientAssignments({ clientId, actor, includeInactive = false }) {
  await assertClientAccess({
    clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  if (actor.role === 'CLIENT') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view staff assignments');
  }

  const showInactive = actor.role === 'ADMIN' && includeInactive;

  const rows = await prisma.clientAssignment.findMany({
    where: {
      clientId,
      ...(showInactive ? {} : { isActive: true }),
    },
    include: {
      assignedBy: { select: { id: true, fullName: true, email: true } },
      staffProfile: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: [{ isActive: 'desc' }, { assignedAt: 'desc' }],
  });

  return rows.map(formatAssignmentItem);
}

export async function assignStaffToClient({ clientId, actor, payload, ipAddress, userAgent }) {
  const { staffProfileId, assignmentRole } = payload;

  const preStaff = await prisma.staffProfile.findUnique({
    where: { id: staffProfileId },
    select: { id: true, userId: true },
  });
  if (!preStaff) {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff profile not found');
  }

  try {
    const assignment = await prisma.$transaction(
      async (tx) => {
        // Canonical top-down hierarchy: Client (L1 FOR SHARE) -> User (L5 FOR SHARE) -> StaffProfile (L5 FOR SHARE) -> ClientAssignment (L5 FOR UPDATE)
        let client;
        if (typeof tx.$queryRaw === 'function') {
          const clientRows = await tx.$queryRaw`SELECT id, status, clientCode FROM clients WHERE id = ${clientId} FOR SHARE`;
          client = Array.isArray(clientRows) ? clientRows[0] || null : null;
        } else {
          client = await tx.client.findUnique({
            where: { id: clientId },
            select: { id: true, status: true, clientCode: true },
          });
        }
        if (!client) {
          throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
        }
        if (client.status === 'INACTIVE') {
          throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot assign staff to an inactive client profile');
        }

        let staffUser;
        if (typeof tx.$queryRaw === 'function') {
          const userRows = await tx.$queryRaw`SELECT id, fullName, email, role, status FROM users WHERE id = ${preStaff.userId} FOR SHARE`;
          staffUser = Array.isArray(userRows) ? userRows[0] || null : null;
        } else {
          const sp = await tx.staffProfile.findUnique({
            where: { id: staffProfileId },
            include: { user: { select: { id: true, fullName: true, email: true, role: true, status: true } } },
          });
          staffUser = sp?.user || null;
        }
        if (!staffUser) {
          throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff profile not found');
        }
        if (staffUser.role !== 'STAFF') {
          throw new AppError(400, 'INVALID_STAFF_ROLE', 'Only STAFF accounts can be assigned to clients');
        }
        if (staffUser.status !== 'ACTIVE') {
          throw new AppError(
            409,
            'STAFF_ACCOUNT_NOT_ACTIVE',
            'Only ACTIVE staff accounts can be assigned to clients'
          );
        }

        if (typeof tx.$queryRaw === 'function') {
          const spRows = await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE id = ${staffProfileId} FOR SHARE`;
          if (!Array.isArray(spRows) || !spRows[0]) {
            throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff profile not found');
          }
          await tx.$queryRaw`SELECT id FROM client_assignments WHERE clientId = ${clientId} AND staffProfileId = ${staffProfileId} FOR UPDATE`;
        }

        const existing = await tx.clientAssignment.findUnique({
          where: { clientId_staffProfileId: { clientId, staffProfileId } },
        });

        if (existing && existing.isActive) {
          throw new AppError(409, 'DUPLICATE_ASSIGNMENT', 'This staff member is already actively assigned to this client');
        }

        const now = new Date();
        const record = existing
          ? await tx.clientAssignment.update({
              where: { id: existing.id },
              data: {
                assignmentRole,
                isActive: true,
                assignedById: actor.id,
                assignedAt: now,
                unassignedAt: null,
              },
              include: {
                assignedBy: { select: { id: true, fullName: true, email: true } },
                staffProfile: {
                  include: {
                    user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
                  },
                },
              },
            })
          : await tx.clientAssignment.create({
              data: {
                clientId,
                staffProfileId,
                assignmentRole,
                isActive: true,
                assignedById: actor.id,
                assignedAt: now,
              },
              include: {
                assignedBy: { select: { id: true, fullName: true, email: true } },
                staffProfile: {
                  include: {
                    user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
                  },
                },
              },
            });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CLIENT_ASSIGNMENT_CREATED',
          entityType: 'ClientAssignment',
          entityId: record.id,
          clientId,
          ipAddress,
          userAgent,
          metadata: {
            staffProfileId,
            staffEmail: staffUser.email,
            assignmentRole: record.assignmentRole,
            reactivated: Boolean(existing),
          },
          tx,
        });

        return record;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatAssignmentItem(assignment);
  } catch (error) {
    handleAssignmentMutationErrors(error);
  }
}

export async function updateClientAssignment({
  clientId,
  assignmentId,
  actor,
  payload,
  ipAddress,
  userAgent,
}) {
  const preExisting = await prisma.clientAssignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      clientId: true,
      staffProfileId: true,
      staffProfile: { select: { id: true, userId: true } },
    },
  });

  if (!preExisting || preExisting.clientId !== clientId) {
    throw new AppError(404, 'ASSIGNMENT_NOT_FOUND', 'Client assignment not found');
  }

  let preTargetStaff = null;
  if (payload.reassignToStaffProfileId) {
    if (payload.reassignToStaffProfileId === preExisting.staffProfileId) {
      throw new AppError(400, 'INVALID_REASSIGNMENT', 'Target staff member is already assigned on this record');
    }
    preTargetStaff = await prisma.staffProfile.findUnique({
      where: { id: payload.reassignToStaffProfileId },
      select: { id: true, userId: true },
    });
    if (!preTargetStaff) {
      throw new AppError(404, 'STAFF_NOT_FOUND', 'Target staff profile not found');
    }
  }

  try {
    const updatedRow = await prisma.$transaction(
      async (tx) => {
        // Canonical top-down hierarchy: Client (L1) -> Users (sorted L5) -> StaffProfiles (sorted L5) -> ClientAssignment (L5)
        let clientStatus = null;
        if (typeof tx.$queryRaw === 'function') {
          const clientRows = await tx.$queryRaw`SELECT id, status FROM clients WHERE id = ${clientId} FOR SHARE`;
          clientStatus = Array.isArray(clientRows) && clientRows[0] ? clientRows[0].status : null;
        } else {
          const c = await tx.client.findUnique({ where: { id: clientId }, select: { id: true, status: true } });
          clientStatus = c?.status || null;
        }
        if (!clientStatus) {
          throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
        }

        const userIdsToLock = [...new Set([preExisting.staffProfile?.userId, preTargetStaff?.userId].filter(Boolean))].sort();
        const lockedUsers = new Map();
        for (const uid of userIdsToLock) {
          if (typeof tx.$queryRaw === 'function') {
            const rows = await tx.$queryRaw`SELECT id, email, fullName, role, status FROM users WHERE id = ${uid} FOR SHARE`;
            if (Array.isArray(rows) && rows[0]) lockedUsers.set(uid, rows[0]);
          } else {
            const u = await tx.user.findUnique({
              where: { id: uid },
              select: { id: true, email: true, fullName: true, role: true, status: true },
            });
            if (u) lockedUsers.set(uid, u);
          }
        }

        const spIdsToLock = [...new Set([preExisting.staffProfileId, preTargetStaff?.id].filter(Boolean))].sort();
        for (const spId of spIdsToLock) {
          if (typeof tx.$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE id = ${spId} FOR SHARE`;
          }
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id, clientId, staffProfileId, assignmentRole, isActive FROM client_assignments WHERE id = ${assignmentId} FOR UPDATE`;
          if (preTargetStaff) {
            await tx.$queryRaw`SELECT id FROM client_assignments WHERE clientId = ${clientId} AND staffProfileId = ${preTargetStaff.id} FOR UPDATE`;
          }
        }

        const existing = await tx.clientAssignment.findUnique({
          where: { id: assignmentId },
          include: {
            client: { select: { id: true, status: true } },
            staffProfile: {
              include: { user: { select: { id: true, email: true, fullName: true, role: true, status: true } } },
            },
          },
        });
        if (!existing || existing.clientId !== clientId || existing.staffProfileId !== preExisting.staffProfileId) {
          throw new AppError(
            409,
            'CONCURRENT_ASSIGNMENT_CONFLICT',
            'Client assignment changed concurrently. Please refresh and retry.'
          );
        }

        if (payload.reassignToStaffProfileId || payload.isActive === true) {
          if (clientStatus === 'INACTIVE') {
            throw new AppError(409, 'CLIENT_INACTIVE', 'Cannot assign or reactivate staff for an inactive client');
          }
        }

        if (!payload.reassignToStaffProfileId && payload.isActive === true) {
          const existingStaffUser = lockedUsers.get(existing.staffProfile?.userId) || existing.staffProfile?.user;
          if (!existingStaffUser || existingStaffUser.role !== 'STAFF' || existingStaffUser.status !== 'ACTIVE') {
            throw new AppError(
              409,
              'STAFF_ACCOUNT_NOT_ACTIVE',
              'Only ACTIVE staff accounts can be assigned or reactivated on clients'
            );
          }
        }

        if (payload.reassignToStaffProfileId) {
          const targetStaffId = payload.reassignToStaffProfileId;
          if (targetStaffId === existing.staffProfileId) {
            throw new AppError(400, 'INVALID_REASSIGNMENT', 'Target staff member is already assigned on this record');
          }

          const targetUser = lockedUsers.get(preTargetStaff.userId);
          if (!targetUser) {
            throw new AppError(404, 'STAFF_NOT_FOUND', 'Target staff profile not found');
          }
          if (targetUser.role !== 'STAFF') {
            throw new AppError(400, 'INVALID_STAFF_ROLE', 'Only STAFF accounts can be assigned to clients');
          }
          if (targetUser.status !== 'ACTIVE') {
            throw new AppError(409, 'STAFF_ACCOUNT_NOT_ACTIVE', 'Only ACTIVE staff accounts can receive reassignments');
          }

          const now = new Date();
          const targetExisting = await tx.clientAssignment.findUnique({
            where: { clientId_staffProfileId: { clientId, staffProfileId: targetStaffId } },
          });
          if (targetExisting && targetExisting.isActive) {
            throw new AppError(409, 'DUPLICATE_ASSIGNMENT', 'Target staff member already has an active assignment for this client');
          }

          await tx.clientAssignment.update({
            where: { id: existing.id },
            data: {
              isActive: false,
              unassignedAt: now,
            },
          });

          const nextRole = payload.assignmentRole || existing.assignmentRole;
          const createdOrUpdated = targetExisting
            ? await tx.clientAssignment.update({
                where: { id: targetExisting.id },
                data: {
                  assignmentRole: nextRole,
                  isActive: true,
                  assignedById: actor.id,
                  assignedAt: now,
                  unassignedAt: null,
                },
                include: {
                  assignedBy: { select: { id: true, fullName: true, email: true } },
                  staffProfile: {
                    include: {
                      user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
                    },
                  },
                },
              })
            : await tx.clientAssignment.create({
                data: {
                  clientId,
                  staffProfileId: targetStaffId,
                  assignmentRole: nextRole,
                  isActive: true,
                  assignedById: actor.id,
                  assignedAt: now,
                },
                include: {
                  assignedBy: { select: { id: true, fullName: true, email: true } },
                  staffProfile: {
                    include: {
                      user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
                    },
                  },
                },
              });

          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'CLIENT_ASSIGNMENT_REASSIGNED',
            entityType: 'ClientAssignment',
            entityId: createdOrUpdated.id,
            clientId,
            ipAddress,
            userAgent,
            metadata: {
              previousAssignmentId: existing.id,
              fromStaffProfileId: existing.staffProfileId,
              toStaffProfileId: targetStaffId,
              toStaffEmail: targetUser.email,
              assignmentRole: nextRole,
            },
            tx,
          });

          return createdOrUpdated;
        }

        const now = new Date();
        const updateData = {};
        if (payload.assignmentRole !== undefined) {
          updateData.assignmentRole = payload.assignmentRole;
        }
        if (payload.isActive !== undefined) {
          updateData.isActive = payload.isActive;
          updateData.unassignedAt = payload.isActive ? null : now;
          if (payload.isActive) {
            updateData.assignedById = actor.id;
            updateData.assignedAt = now;
          }
        }

        const row = await tx.clientAssignment.update({
          where: { id: assignmentId },
          data: updateData,
          include: {
            assignedBy: { select: { id: true, fullName: true, email: true } },
            staffProfile: {
              include: {
                user: { select: { id: true, fullName: true, email: true, phone: true, status: true } },
              },
            },
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: payload.isActive === false ? 'CLIENT_ASSIGNMENT_REMOVED' : 'CLIENT_ASSIGNMENT_UPDATED',
          entityType: 'ClientAssignment',
          entityId: row.id,
          clientId,
          ipAddress,
          userAgent,
          metadata: {
            staffProfileId: existing.staffProfileId,
            staffEmail: existing.staffProfile?.user?.email || null,
            assignmentRole: row.assignmentRole,
            isActive: row.isActive,
          },
          tx,
        });

        return row;
      },
      { isolationLevel: 'Serializable' }
    );

    return formatAssignmentItem(updatedRow);
  } catch (error) {
    handleAssignmentMutationErrors(error);
  }
}

export async function removeClientAssignment({ clientId, assignmentId, actor, ipAddress, userAgent }) {
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id FROM client_assignments WHERE id = ${assignmentId} FOR UPDATE`;
        }

        const existing = await tx.clientAssignment.findUnique({
          where: { id: assignmentId },
          include: {
            staffProfile: {
              include: { user: { select: { id: true, email: true } } },
            },
          },
        });

        if (!existing || existing.clientId !== clientId) {
          throw new AppError(404, 'ASSIGNMENT_NOT_FOUND', 'Client assignment not found');
        }

        if (!existing.isActive) {
          return { removed: true, id: assignmentId };
        }

        await tx.clientAssignment.update({
          where: { id: assignmentId },
          data: {
            isActive: false,
            unassignedAt: new Date(),
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'CLIENT_ASSIGNMENT_REMOVED',
          entityType: 'ClientAssignment',
          entityId: existing.id,
          clientId,
          ipAddress,
          userAgent,
          metadata: {
            staffProfileId: existing.staffProfileId,
            staffEmail: existing.staffProfile?.user?.email || null,
          },
          tx,
        });

        return { removed: true, id: assignmentId };
      },
      { isolationLevel: 'Serializable' }
    );

    return result;
  } catch (error) {
    handleAssignmentMutationErrors(error);
  }
}
