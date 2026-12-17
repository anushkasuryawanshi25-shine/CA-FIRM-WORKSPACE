import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { recordAuditEvent } from '../audit/audit.service.js';

function formatStaffItem(profile) {
  const activeAssignments = Array.isArray(profile.clientAssignments) ? profile.clientAssignments : [];
  return {
    id: profile.id,
    userId: profile.userId,
    employeeCode: profile.employeeCode || null,
    designation: profile.designation,
    department: profile.department || null,
    maxActiveFilings: profile.maxActiveFilings,
    isAvailable: Boolean(profile.isAvailable),
    joinedAt: profile.joinedAt ? profile.joinedAt.toISOString().slice(0, 10) : null,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    user: profile.user
      ? {
          id: profile.user.id,
          fullName: profile.user.fullName,
          email: profile.user.email,
          phone: profile.user.phone || null,
          role: profile.user.role,
          status: profile.user.status,
          lastLoginAt: profile.user.lastLoginAt || null,
        }
      : null,
    assignedClientsCount: activeAssignments.length,
    assignedClients: activeAssignments.map((a) => ({
      assignmentId: a.id,
      assignmentRole: a.assignmentRole,
      assignedAt: a.assignedAt,
      client: a.client
        ? {
            id: a.client.id,
            clientCode: a.client.clientCode,
            legalName: a.client.legalName,
            entityType: a.client.entityType,
            status: a.client.status,
          }
        : null,
    })),
  };
}

export async function listStaff({
  page = 1,
  limit = 20,
  search = '',
  status = 'ALL',
  isAvailable = 'ALL',
  assignableOnly = false,
}) {
  const userWhere = { role: 'STAFF' };
  if (assignableOnly) {
    userWhere.status = 'ACTIVE';
  } else if (status && status !== 'ALL') {
    userWhere.status = status;
  }

  const where = {
    user: userWhere,
  };

  if (isAvailable === 'true') {
    where.isAvailable = true;
  } else if (isAvailable === 'false') {
    where.isAvailable = false;
  }

  if (search) {
    where.OR = [
      { employeeCode: { contains: search } },
      { designation: { contains: search } },
      { department: { contains: search } },
      { user: { fullName: { contains: search } } },
      { user: { email: { contains: search.toLowerCase() } } },
    ];
  }

  const skip = (page - 1) * limit;

  const [total, rows, activeStaffCount, availableStaffCount] = await Promise.all([
    prisma.staffProfile.count({ where }),
    prisma.staffProfile.findMany({
      where,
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
        clientAssignments: {
          where: { isActive: true },
          include: {
            client: {
              select: {
                id: true,
                clientCode: true,
                legalName: true,
                entityType: true,
                status: true,
              },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.staffProfile.count({
      where: { user: { role: 'STAFF', status: 'ACTIVE' } },
    }),
    prisma.staffProfile.count({
      where: { isAvailable: true, user: { role: 'STAFF', status: 'ACTIVE' } },
    }),
  ]);

  return {
    staff: rows.map(formatStaffItem),
    counts: {
      totalStaff: total,
      activeStaff: activeStaffCount,
      availableStaff: availableStaffCount,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getStaffById({ staffProfileId, actor }) {
  const profile = await prisma.staffProfile.findUnique({
    where: { id: staffProfileId },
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
      clientAssignments: {
        where: { isActive: true },
        include: {
          client: {
            select: {
              id: true,
              clientCode: true,
              legalName: true,
              entityType: true,
              status: true,
            },
          },
        },
        orderBy: { assignedAt: 'desc' },
      },
    },
  });

  if (!profile || !profile.user || profile.user.role !== 'STAFF') {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff profile not found');
  }

  if (actor.role === 'STAFF' && profile.userId !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'You can only view your own staff profile');
  }

  if (actor.role === 'STAFF' && Array.isArray(profile.clientAssignments)) {
    profile.clientAssignments = profile.clientAssignments.filter(
      (assignment) => assignment.client && assignment.client.status !== 'INACTIVE'
    );
  }

  return formatStaffItem(profile);
}

export async function updateStaffProfile({ staffProfileId, actor, payload, ipAddress, userAgent }) {
  const existing = await prisma.staffProfile.findUnique({
    where: { id: staffProfileId },
    include: {
      user: { select: { id: true, email: true, role: true } },
    },
  });

  if (!existing || !existing.user || existing.user.role !== 'STAFF') {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff profile not found');
  }

  if (payload.employeeCode) {
    const duplicate = await prisma.staffProfile.findFirst({
      where: {
        employeeCode: payload.employeeCode,
        id: { not: staffProfileId },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(409, 'DUPLICATE_EMPLOYEE_CODE', 'Another staff member already uses this employee code');
    }
  }

  const updateData = {};
  if (payload.employeeCode !== undefined) updateData.employeeCode = payload.employeeCode;
  if (payload.designation !== undefined) updateData.designation = payload.designation;
  if (payload.department !== undefined) updateData.department = payload.department;
  if (payload.maxActiveFilings !== undefined) updateData.maxActiveFilings = payload.maxActiveFilings;
  if (payload.isAvailable !== undefined) updateData.isAvailable = payload.isAvailable;
  if (payload.joinedAt !== undefined) {
    updateData.joinedAt = payload.joinedAt ? new Date(`${payload.joinedAt}T00:00:00.000Z`) : null;
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const profile = await tx.staffProfile.update({
        where: { id: staffProfileId },
        data: updateData,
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
          clientAssignments: {
            where: { isActive: true },
            include: {
              client: {
                select: {
                  id: true,
                  clientCode: true,
                  legalName: true,
                  entityType: true,
                  status: true,
                },
              },
            },
            orderBy: { assignedAt: 'desc' },
          },
        },
      });

      await recordAuditEvent({
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'STAFF_PROFILE_UPDATED',
        entityType: 'StaffProfile',
        entityId: profile.id,
        ipAddress,
        userAgent,
        metadata: {
          targetUserId: existing.userId,
          targetEmail: existing.user.email,
          updatedFields: Object.keys(updateData),
        },
        tx,
      });

      return profile;
    });

    return formatStaffItem(updated);
  } catch (error) {
    if (error?.code === 'P2002') {
      throw new AppError(409, 'DUPLICATE_EMPLOYEE_CODE', 'Another staff member already uses this employee code');
    }
    throw error;
  }
}
