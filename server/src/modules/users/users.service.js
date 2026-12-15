import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { generateRandomToken, sha256Hex } from '../../utils/tokens.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { revokeUserSessions } from '../auth/auth.service.js';
import { deliverActivationInvitation } from '../notifications/delivery.service.js';

const USER_LIST_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  staffProfile: {
    select: {
      id: true,
      employeeCode: true,
      designation: true,
      department: true,
      isAvailable: true,
    },
  },
  _count: {
    select: {
      clientUsers: true,
    },
  },
};

function formatUserRecord(user, latestPendingToken = null) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone || null,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    staffProfile: user.staffProfile || null,
    linkedClientsCount: user._count?.clientUsers || 0,
    pendingActivation: latestPendingToken
      ? {
          expiresAt: latestPendingToken.expiresAt,
          issuedAt: latestPendingToken.createdAt,
        }
      : null,
  };
}

export async function listUsers({ page = 1, limit = 20, search = '', role = 'ALL', status = 'ALL' }) {
  const where = {};

  if (role && role !== 'ALL') {
    where.role = role;
  }
  if (status && status !== 'ALL') {
    where.status = status;
  }
  if (search) {
    where.OR = [
      { fullName: { contains: search } },
      { email: { contains: search.toLowerCase() } },
    ];
  }

  const skip = (page - 1) * limit;
  const now = new Date();

  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        ...USER_LIST_SELECT,
        accountTokens: {
          where: {
            type: 'ACTIVATION',
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            expiresAt: true,
            createdAt: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: limit,
    }),
  ]);

  return {
    users: rows.map((row) => formatUserRecord(row, row.accountTokens?.[0] || null)),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getUserDetails(userId) {
  const now = new Date();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...USER_LIST_SELECT,
      accountTokens: {
        where: {
          type: 'ACTIVATION',
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          expiresAt: true,
          createdAt: true,
        },
      },
      _count: {
        select: {
          clientUsers: true,
          authSessions: {
            where: {
              revokedAt: null,
              expiresAt: { gt: now },
            },
          },
        },
      },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  return {
    ...formatUserRecord(user, user.accountTokens?.[0] || null),
    activeSessionsCount: user._count?.authSessions || 0,
  };
}

export async function provisionUser({ input, actorUserId, actorRole, ipAddress, userAgent }) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const rawToken = generateRandomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.ACTIVATION_TOKEN_EXPIRES_HOURS * 60 * 60 * 1000);

  const createdUser = await prisma.$transaction(async (tx) => {
    const existingEmail = await tx.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingEmail) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email address already exists');
    }

    if (input.role === 'STAFF' && input.employeeCode) {
      const existingCode = await tx.staffProfile.findUnique({
        where: { employeeCode: input.employeeCode },
        select: { id: true },
      });
      if (existingCode) {
        throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', 'This employee code is already assigned to another staff member');
      }
    }

    const user = await tx.user.create({
      data: {
        fullName: input.fullName.trim(),
        email: normalizedEmail,
        phone: input.phone ?? null,
        role: input.role,
        status: 'PENDING_ACTIVATION',
        passwordHash: null,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    let staffProfile = null;
    if (input.role === 'STAFF') {
      staffProfile = await tx.staffProfile.create({
        data: {
          userId: user.id,
          designation: input.designation.trim(),
          department: input.department ?? null,
          employeeCode: input.employeeCode ?? null,
        },
        select: {
          id: true,
          employeeCode: true,
          designation: true,
          department: true,
          isAvailable: true,
        },
      });
    }

    await tx.accountToken.create({
      data: {
        userId: user.id,
        type: 'ACTIVATION',
        tokenHash,
        expiresAt,
      },
    });

    await recordAuditEvent({
      actorUserId,
      actorRole,
      action: 'USER_PROVISIONED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: {
        provisionedRole: user.role,
        email: user.email,
      },
      tx,
    });

    await recordAuditEvent({
      actorUserId,
      actorRole,
      action: 'ACTIVATION_TOKEN_ISSUED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: {
        expiresAt: expiresAt.toISOString(),
      },
      tx,
    });

    return {
      ...user,
      staffProfile,
      _count: { clientUsers: 0 },
    };
  });

  const delivery = await deliverActivationInvitation({
    user: createdUser,
    rawToken,
    expiresAt,
  });

  return {
    user: formatUserRecord(createdUser, { expiresAt, createdAt: now }),
    invitation: {
      deliveryMode: delivery.deliveryMode,
      emailSent: delivery.emailSent,
      expiresAt,
      ...(delivery.devActionUrl ? { devActivationUrl: delivery.devActionUrl } : {}),
    },
  };
}

export async function updateUserDetails({ targetUserId, input, actorUserId, actorRole, ipAddress, userAgent }) {
  const existing = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      role: true,
      status: true,
      staffProfile: {
        select: { id: true, employeeCode: true },
      },
    },
  });

  if (!existing) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (existing.role === 'ADMIN') {
    throw new AppError(403, 'PROTECTED_ADMIN_ACCOUNT', 'Protected Admin accounts cannot be modified from User Management');
  }

  const hasStaffOnlyFields =
    input.designation !== undefined ||
    input.department !== undefined ||
    input.employeeCode !== undefined ||
    input.isAvailable !== undefined;

  if (existing.role !== 'STAFF' && hasStaffOnlyFields) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Staff profile fields can only be updated on STAFF accounts');
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (existing.role === 'STAFF' && input.employeeCode && input.employeeCode !== existing.staffProfile?.employeeCode) {
      const conflict = await tx.staffProfile.findUnique({
        where: { employeeCode: input.employeeCode },
        select: { id: true },
      });
      if (conflict) {
        throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', 'This employee code is already assigned to another staff member');
      }
    }

    const userData = {};
    if (input.fullName !== undefined) userData.fullName = input.fullName.trim();
    if (input.phone !== undefined) userData.phone = input.phone;

    if (Object.keys(userData).length > 0) {
      await tx.user.update({
        where: { id: targetUserId },
        data: userData,
      });
    }

    if (existing.role === 'STAFF') {
      const staffData = {};
      if (input.designation !== undefined) staffData.designation = input.designation.trim();
      if (input.department !== undefined) staffData.department = input.department;
      if (input.employeeCode !== undefined) staffData.employeeCode = input.employeeCode;
      if (input.isAvailable !== undefined) staffData.isAvailable = input.isAvailable;

      if (Object.keys(staffData).length > 0 && existing.staffProfile) {
        await tx.staffProfile.update({
          where: { id: existing.staffProfile.id },
          data: staffData,
        });
      }
    }

    await recordAuditEvent({
      actorUserId,
      actorRole,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: targetUserId,
      ipAddress,
      userAgent,
      metadata: {
        updatedFields: Object.keys(input),
      },
      tx,
    });

    return tx.user.findUnique({
      where: { id: targetUserId },
      select: USER_LIST_SELECT,
    });
  });

  return {
    user: formatUserRecord(updated),
  };
}

export async function updateUserAccountStatus({
  targetUserId,
  status,
  reason,
  actorUserId,
  actorRole,
  ipAddress,
  userAgent,
}) {
  if (targetUserId === actorUserId) {
    throw new AppError(400, 'SELF_MODIFICATION_FORBIDDEN', 'You cannot disable or change the status of your own account');
  }

  const existing = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
    },
  });

  if (!existing) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (existing.role === 'ADMIN') {
    throw new AppError(403, 'PROTECTED_ADMIN_ACCOUNT', 'Protected Admin account status cannot be changed here');
  }

  if (existing.status === 'PENDING_ACTIVATION' && status === 'ACTIVE') {
    throw new AppError(
      400,
      'PENDING_ACTIVATION_REQUIRED',
      'Pending accounts can only become active after the user completes activation and sets a password'
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const updatedUser = await tx.user.update({
      where: { id: targetUserId },
      data: { status },
      select: USER_LIST_SELECT,
    });

    let revokedSessionsCount = 0;
    if (status === 'SUSPENDED' || status === 'INACTIVE') {
      revokedSessionsCount = await revokeUserSessions(targetUserId, 'ACCOUNT_DISABLED', tx, {
        actorRole,
        ipAddress,
        userAgent,
      });
    }

    await recordAuditEvent({
      actorUserId,
      actorRole,
      action: 'USER_STATUS_CHANGED',
      entityType: 'User',
      entityId: targetUserId,
      ipAddress,
      userAgent,
      metadata: {
        previousStatus: existing.status,
        newStatus: status,
        reason: reason || null,
        revokedSessionsCount,
      },
      tx,
    });

    return { updatedUser, revokedSessionsCount };
  });

  return {
    user: formatUserRecord(result.updatedUser),
    revokedSessionsCount: result.revokedSessionsCount,
  };
}

export async function resendUserActivation({ targetUserId, actorUserId, actorRole, ipAddress, userAgent }) {
  const user = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: USER_LIST_SELECT,
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (user.role === 'ADMIN') {
    throw new AppError(403, 'PROTECTED_ADMIN_ACCOUNT', 'Protected Admin accounts cannot use activation resend');
  }

  if (user.status !== 'PENDING_ACTIVATION') {
    throw new AppError(
      409,
      'ACCOUNT_NOT_PENDING',
      'Activation invitations can only be generated for accounts in PENDING_ACTIVATION status'
    );
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.ACTIVATION_TOKEN_EXPIRES_HOURS * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.accountToken.updateMany({
      where: {
        userId: user.id,
        type: 'ACTIVATION',
        usedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await tx.accountToken.create({
      data: {
        userId: user.id,
        type: 'ACTIVATION',
        tokenHash,
        expiresAt,
      },
    });

    await recordAuditEvent({
      actorUserId,
      actorRole,
      action: 'ACTIVATION_TOKEN_RESENT',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: {
        expiresAt: expiresAt.toISOString(),
      },
      tx,
    });
  });

  const delivery = await deliverActivationInvitation({
    user,
    rawToken,
    expiresAt,
  });

  return {
    user: formatUserRecord(user, { expiresAt, createdAt: now }),
    invitation: {
      deliveryMode: delivery.deliveryMode,
      emailSent: delivery.emailSent,
      expiresAt,
      ...(delivery.devActionUrl ? { devActivationUrl: delivery.devActionUrl } : {}),
    },
  };
}
