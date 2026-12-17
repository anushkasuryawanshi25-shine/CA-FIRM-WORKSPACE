import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { generateRandomToken, sha256Hex, signAccessToken } from '../../utils/tokens.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import {
  deliverPasswordResetInstructions,
} from '../notifications/delivery.service.js';

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone || null,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
    ...(user.staffProfile
      ? {
          staffProfile: {
            id: user.staffProfile.id,
            employeeCode: user.staffProfile.employeeCode,
            designation: user.staffProfile.designation,
            department: user.staffProfile.department,
          },
        }
      : {}),
    ...(Array.isArray(user.clientUsers)
      ? {
          clients: user.clientUsers.map((cu) => ({
            id: cu.client.id,
            clientCode: cu.client.clientCode,
            legalName: cu.client.legalName,
            status: cu.client.status,
            designation: cu.designation,
            isPrimaryContact: cu.isPrimaryContact,
          })),
        }
      : {}),
  };
}

const USER_PROFILE_INCLUDE = {
  staffProfile: {
    select: {
      id: true,
      employeeCode: true,
      designation: true,
      department: true,
    },
  },
  clientUsers: {
    where: {
      isActive: true,
      client: { status: { not: 'INACTIVE' } },
    },
    select: {
      designation: true,
      isPrimaryContact: true,
      client: {
        select: {
          id: true,
          clientCode: true,
          legalName: true,
          status: true,
        },
      },
    },
  },
};

export async function loginUser({ email, password, ipAddress, userAgent }) {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: USER_PROFILE_INCLUDE,
  });

  if (!user || !user.passwordHash) {
    await recordAuditEvent({
      actorUserId: user?.id || null,
      actorRole: user?.role || null,
      action: 'USER_LOGIN_FAILED',
      entityType: 'User',
      entityId: user?.id || null,
      ipAddress,
      userAgent,
      metadata: { email: normalizedEmail, reason: 'INVALID_CREDENTIALS' },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const passwordValid = await verifyPassword(password, user.passwordHash);
  if (!passwordValid) {
    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: { email: normalizedEmail, reason: 'INVALID_CREDENTIALS' },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.status !== 'ACTIVE') {
    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: { email: normalizedEmail, reason: 'ACCOUNT_NOT_ACTIVE', accountStatus: user.status },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const sessionId = crypto.randomUUID();
  const accessJti = generateRandomToken(24);
  const rawRefreshToken = generateRandomToken(48);
  const refreshTokenHash = sha256Hex(rawRefreshToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.REFRESH_TOKEN_EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000);

  const updatedUser = await prisma.$transaction(async (tx) => {
    await tx.authSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        jti: accessJti,
        ipAddress: ipAddress ? String(ipAddress).slice(0, 64) : null,
        userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
        expiresAt,
        lastUsedAt: now,
      },
    });

    await tx.authRefreshToken.create({
      data: {
        sessionId,
        tokenHash: refreshTokenHash,
        expiresAt,
      },
    });

    const freshUser = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
      include: USER_PROFILE_INCLUDE,
    });

    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN_SUCCESS',
      entityType: 'AuthSession',
      entityId: sessionId,
      ipAddress,
      userAgent,
      metadata: { sessionId },
      tx,
    });

    return freshUser;
  });

  const accessToken = signAccessToken({
    userId: updatedUser.id,
    role: updatedUser.role,
    sessionId,
    jti: accessJti,
  });

  return {
    user: sanitizeUser(updatedUser),
    accessToken,
    rawRefreshToken,
    sessionId,
  };
}

export async function refreshUserSession({ rawRefreshToken, ipAddress, userAgent }) {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    throw new AppError(401, 'REFRESH_TOKEN_MISSING', 'Refresh token is required');
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const now = new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    const tokenRecord = await tx.authRefreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          include: {
            user: {
              include: USER_PROFILE_INCLUDE,
            },
          },
        },
      },
    });

    if (!tokenRecord) {
      await recordAuditEvent({
        action: 'REFRESH_TOKEN_INVALID',
        entityType: 'AuthSession',
        ipAddress,
        userAgent,
        metadata: { reason: 'TOKEN_NOT_FOUND' },
        tx,
      });
      return {
        ok: false,
        statusCode: 401,
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid refresh token',
      };
    }

    const { session } = tokenRecord;
    const { user } = session;

    // Reuse or already-revoked token detection -> revoke entire session family permanently
    if (tokenRecord.usedAt !== null || tokenRecord.revokedAt !== null || session.revokedAt !== null) {
      await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: {
          revokedAt: now,
          revocationReason: 'REFRESH_TOKEN_REUSE_DETECTED',
        },
      });
      await tx.authRefreshToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await recordAuditEvent({
        actorUserId: user?.id || session.userId,
        actorRole: user?.role || null,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'AuthSession',
        entityId: session.id,
        ipAddress,
        userAgent,
        metadata: {
          sessionId: session.id,
          tokenId: tokenRecord.id,
          previouslyUsedAt: tokenRecord.usedAt,
          sessionAlreadyRevoked: Boolean(session.revokedAt),
        },
        tx,
      });

      return {
        ok: false,
        statusCode: 401,
        code: 'SESSION_REVOKED',
        message: 'Session is invalid or revoked. Please sign in again.',
      };
    }

    if (tokenRecord.expiresAt <= now || session.expiresAt <= now) {
      await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: 'SESSION_EXPIRED' },
      });
      await tx.authRefreshToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      return {
        ok: false,
        statusCode: 401,
        code: 'SESSION_EXPIRED',
        message: 'Session has expired. Please sign in again.',
      };
    }

    if (!user || user.status !== 'ACTIVE') {
      await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: 'ACCOUNT_INACTIVE' },
      });
      await tx.authRefreshToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await recordAuditEvent({
        actorUserId: user?.id || session.userId,
        actorRole: user?.role || null,
        action: 'SESSION_REVOKED',
        entityType: 'AuthSession',
        entityId: session.id,
        ipAddress,
        userAgent,
        metadata: { reason: 'ACCOUNT_INACTIVE', status: user?.status || 'UNKNOWN' },
        tx,
      });

      return {
        ok: false,
        statusCode: 403,
        code: 'ACCOUNT_INACTIVE',
        message: 'Account is not active',
      };
    }

    // Atomic compare-and-set to prevent concurrent double rotation
    const claim = await tx.authRefreshToken.updateMany({
      where: {
        id: tokenRecord.id,
        usedAt: null,
        revokedAt: null,
      },
      data: { usedAt: now },
    });

    if (claim.count === 0) {
      await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: {
          revokedAt: now,
          revocationReason: 'CONCURRENT_REFRESH_REUSE',
        },
      });
      await tx.authRefreshToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await recordAuditEvent({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'AuthSession',
        entityId: session.id,
        ipAddress,
        userAgent,
        metadata: { sessionId: session.id, reason: 'CONCURRENT_REFRESH_RACE' },
        tx,
      });

      return {
        ok: false,
        statusCode: 401,
        code: 'SESSION_REVOKED',
        message: 'Session is invalid or revoked. Please sign in again.',
      };
    }

    const newRawRefreshToken = generateRandomToken(48);
    const newRefreshHash = sha256Hex(newRawRefreshToken);
    const newJti = generateRandomToken(24);

    await tx.authRefreshToken.create({
      data: {
        sessionId: session.id,
        tokenHash: newRefreshHash,
        expiresAt: session.expiresAt,
      },
    });

    await tx.authSession.update({
      where: { id: session.id },
      data: {
        jti: newJti,
        lastUsedAt: now,
        ipAddress: ipAddress ? String(ipAddress).slice(0, 64) : session.ipAddress,
        userAgent: userAgent ? String(userAgent).slice(0, 500) : session.userAgent,
      },
    });

    const accessToken = signAccessToken({
      userId: user.id,
      role: user.role,
      sessionId: session.id,
      jti: newJti,
    });

    return {
      ok: true,
      user: sanitizeUser(user),
      accessToken,
      rawRefreshToken: newRawRefreshToken,
    };
  });

  if (!txResult.ok) {
    throw new AppError(txResult.statusCode, txResult.code, txResult.message);
  }

  return txResult;
}

export async function revokeUserSessions(userId, reason, txClient = prisma, auditMeta = {}) {
  const now = new Date();
  const activeSessions = await txClient.authSession.findMany({
    where: { userId, revokedAt: null },
    select: { id: true },
  });

  if (activeSessions.length === 0) {
    return 0;
  }

  const sessionIds = activeSessions.map((s) => s.id);
  await txClient.authSession.updateMany({
    where: { id: { in: sessionIds }, revokedAt: null },
    data: { revokedAt: now, revocationReason: reason },
  });

  await txClient.authRefreshToken.updateMany({
    where: { sessionId: { in: sessionIds }, revokedAt: null },
    data: { revokedAt: now },
  });

  await recordAuditEvent({
    actorUserId: userId,
    actorRole: auditMeta.actorRole || null,
    action: 'SESSION_REVOKED',
    entityType: 'User',
    entityId: userId,
    ipAddress: auditMeta.ipAddress || null,
    userAgent: auditMeta.userAgent || null,
    metadata: {
      reason,
      revokedSessionsCount: sessionIds.length,
    },
    tx: txClient,
  });

  return sessionIds.length;
}

export async function logoutSession({ rawRefreshToken, accessToken, ipAddress, userAgent }) {
  let sessionId = null;
  let userId = null;
  let userRole = null;

  if (rawRefreshToken && typeof rawRefreshToken === 'string') {
    const tokenHash = sha256Hex(rawRefreshToken);
    const record = await prisma.authRefreshToken.findUnique({
      where: { tokenHash },
      select: {
        sessionId: true,
        session: {
          select: {
            userId: true,
            user: { select: { role: true } },
          },
        },
      },
    });
    if (record) {
      sessionId = record.sessionId;
      userId = record.session.userId;
      userRole = record.session.user?.role || null;
    }
  }

  if (!sessionId && accessToken && typeof accessToken === 'string') {
    try {
      const payload = jwt.verify(accessToken, env.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        ignoreExpiration: true,
      });
      if (payload?.sid && payload?.sub) {
        sessionId = payload.sid;
        userId = payload.sub;
        userRole = payload.role || null;
      }
    } catch {
      // Ignore invalid token on logout; cookies will still be cleared.
    }
  }

  if (!sessionId) {
    return { revoked: false };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revocationReason: 'USER_LOGOUT' },
    });

    await tx.authRefreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: now },
    });

    if (updated.count > 0) {
      await recordAuditEvent({
        actorUserId: userId,
        actorRole: userRole,
        action: 'USER_LOGOUT',
        entityType: 'AuthSession',
        entityId: sessionId,
        ipAddress,
        userAgent,
        metadata: { sessionId },
        tx,
      });
    }
  });

  return { revoked: true };
}

export async function logoutAllSessions({ userId, actorRole, ipAddress, userAgent }) {
  const count = await prisma.$transaction((tx) =>
    revokeUserSessions(userId, 'USER_LOGOUT_ALL', tx, { actorRole, ipAddress, userAgent })
  );
  return { revokedCount: count };
}

export async function getCurrentUserProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: USER_PROFILE_INCLUDE,
  });

  if (!user || user.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }

  return sanitizeUser(user);
}

export async function changeUserPassword({ userId, currentPassword, newPassword, ipAddress, userAgent }) {
  if (currentPassword === newPassword) {
    throw new AppError(400, 'PASSWORD_UNCHANGED', 'New password must be different from your current password');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      status: true,
      passwordHash: true,
    },
  });

  if (!user || user.status !== 'ACTIVE' || !user.passwordHash) {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }

  const matches = await verifyPassword(currentPassword, user.passwordHash);
  if (!matches) {
    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_CHANGE_FAILED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: { reason: 'CURRENT_PASSWORD_INCORRECT' },
    });
    throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
  }

  const newHash = await hashPassword(newPassword);

  const revokedSessionsCount = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    const revoked = await revokeUserSessions(user.id, 'PASSWORD_CHANGED', tx, {
      actorRole: user.role,
      ipAddress,
      userAgent,
    });

    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
      userAgent,
      metadata: { revokedSessionsCount: revoked },
      tx,
    });

    return revoked;
  });

  return {
    changed: true,
    revokedSessionsCount,
  };
}

function maskEmail(email) {
  if (!email || typeof email !== 'string') return '';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}***`;
  return `${visible}@${domain}`;
}

async function inspectAccountToken(rawToken, expectedType) {
  if (!rawToken || typeof rawToken !== 'string') {
    return { valid: false, status: 'INVALID', message: 'Token is missing or malformed.' };
  }

  const tokenHash = sha256Hex(rawToken.trim());
  const record = await prisma.accountToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          status: true,
        },
      },
    },
  });

  if (!record || record.type !== expectedType) {
    return { valid: false, status: 'INVALID', message: 'This link is invalid or unrecognized.' };
  }

  if (record.usedAt !== null) {
    return { valid: false, status: 'ALREADY_USED', message: 'This link has already been used.' };
  }

  if (record.revokedAt !== null) {
    return {
      valid: false,
      status: 'REVOKED',
      message: 'This link is no longer valid because a newer link was issued.',
    };
  }

  if (record.expiresAt <= new Date()) {
    return { valid: false, status: 'EXPIRED', message: 'This link has expired. Please request a new one.' };
  }

  if (expectedType === 'ACTIVATION' && record.user.status !== 'PENDING_ACTIVATION') {
    return {
      valid: false,
      status: 'INELIGIBLE',
      message: 'This account is not eligible for activation.',
    };
  }

  if (expectedType === 'PASSWORD_RESET' && record.user.status !== 'ACTIVE') {
    return {
      valid: false,
      status: 'INELIGIBLE',
      message: 'This account is not eligible for password recovery.',
    };
  }

  return {
    valid: true,
    status: 'VALID',
    record,
    account: {
      fullName: record.user.fullName,
      maskedEmail: maskEmail(record.user.email),
      role: record.user.role,
    },
  };
}

export async function validateActivationToken(rawToken) {
  const result = await inspectAccountToken(rawToken, 'ACTIVATION');
  return {
    valid: result.valid,
    status: result.status,
    ...(result.message ? { message: result.message } : {}),
    ...(result.account ? { account: result.account } : {}),
  };
}

export async function activateAccount({ rawToken, password, ipAddress, userAgent }) {
  const newHash = await hashPassword(password);
  const tokenHash = sha256Hex(rawToken.trim());
  const now = new Date();

  let txResult;
  try {
    txResult = await prisma.$transaction(
      async (tx) => {
        const tokenRecord = await tx.accountToken.findUnique({
          where: { tokenHash },
          include: {
            user: {
              select: {
                id: true,
                email: true,
                fullName: true,
                role: true,
                status: true,
              },
            },
          },
        });

        if (!tokenRecord || tokenRecord.type !== 'ACTIVATION') {
          return { ok: false, statusCode: 400, code: 'INVALID_TOKEN', message: 'Invalid activation token' };
        }

        if (tokenRecord.usedAt !== null) {
          return {
            ok: false,
            statusCode: 409,
            code: 'TOKEN_ALREADY_USED',
            message: 'This activation link has already been used',
          };
        }

        if (tokenRecord.revokedAt !== null) {
          return {
            ok: false,
            statusCode: 400,
            code: 'TOKEN_REVOKED',
            message: 'This activation link has been superseded by a newer invitation',
          };
        }

        if (tokenRecord.expiresAt <= now) {
          return {
            ok: false,
            statusCode: 400,
            code: 'TOKEN_EXPIRED',
            message: 'This activation link has expired. Ask your administrator to resend an invitation.',
          };
        }

        let lockedUser = tokenRecord.user;
        if (typeof tx.$queryRaw === 'function') {
          const rows = await tx.$queryRaw`SELECT id, email, fullName, role, status FROM users WHERE id = ${tokenRecord.userId} FOR UPDATE`;
          if (Array.isArray(rows) && rows[0]) {
            lockedUser = rows[0];
          }
        }

        if (!lockedUser || lockedUser.status !== 'PENDING_ACTIVATION') {
          return {
            ok: false,
            statusCode: 409,
            code: 'ACCOUNT_INELIGIBLE',
            message: 'Account is not eligible for activation',
          };
        }

        // Atomic single-use claim to prevent concurrent double activation
        const claim = await tx.accountToken.updateMany({
          where: {
            id: tokenRecord.id,
            usedAt: null,
            revokedAt: null,
          },
          data: { usedAt: now },
        });

        if (claim.count === 0) {
          return {
            ok: false,
            statusCode: 409,
            code: 'TOKEN_ALREADY_USED',
            message: 'This activation link has already been used',
          };
        }

        await tx.accountToken.updateMany({
          where: {
            userId: tokenRecord.userId,
            type: 'ACTIVATION',
            usedAt: null,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        await tx.user.update({
          where: { id: tokenRecord.userId },
          data: {
            passwordHash: newHash,
            status: 'ACTIVE',
          },
        });

        await recordAuditEvent({
          actorUserId: tokenRecord.userId,
          actorRole: lockedUser.role,
          action: 'ACCOUNT_ACTIVATED',
          entityType: 'User',
          entityId: tokenRecord.userId,
          ipAddress,
          userAgent,
          metadata: {
            email: lockedUser.email,
          },
          tx,
        });

        return {
          ok: true,
          email: lockedUser.email,
          role: lockedUser.role,
        };
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    if (isTransientMysqlLockError(error)) {
      throw new AppError(
        409,
        'CONCURRENT_ACTIVATION_CONFLICT',
        'Concurrent account update detected while activating. Please retry.'
      );
    }
    throw error;
  }

  if (!txResult.ok) {
    throw new AppError(txResult.statusCode, txResult.code, txResult.message);
  }

  return {
    activated: true,
    role: txResult.role,
  };
}

export async function requestPasswordReset({ email, ipAddress, userAgent }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      status: true,
      passwordHash: true,
    },
  });

  if (!user || user.status !== 'ACTIVE' || !user.passwordHash) {
    await recordAuditEvent({
      actorUserId: user?.id || null,
      actorRole: user?.role || null,
      action: 'PASSWORD_RESET_IGNORED',
      entityType: 'User',
      entityId: user?.id || null,
      ipAddress,
      userAgent,
      metadata: {
        reason: user ? `INELIGIBLE_STATUS_${user.status}` : 'UNKNOWN_EMAIL',
      },
    });

    return {
      accepted: true,
      message:
        'If an eligible active account matches that email address, password recovery instructions have been prepared.',
    };
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.RESET_TOKEN_EXPIRES_MINUTES * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.accountToken.updateMany({
      where: {
        userId: user.id,
        type: 'PASSWORD_RESET',
        usedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await tx.accountToken.create({
      data: {
        userId: user.id,
        type: 'PASSWORD_RESET',
        tokenHash,
        expiresAt,
      },
    });

    await recordAuditEvent({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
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

  await deliverPasswordResetInstructions({ user, rawToken, expiresAt });

  return {
    accepted: true,
    message:
      'If an eligible active account matches that email address, password recovery instructions have been prepared.',
  };
}

export async function validateResetToken(rawToken) {
  const result = await inspectAccountToken(rawToken, 'PASSWORD_RESET');
  return {
    valid: result.valid,
    status: result.status,
    ...(result.message ? { message: result.message } : {}),
    ...(result.account ? { account: result.account } : {}),
  };
}

export async function resetPasswordWithToken({ rawToken, newPassword, ipAddress, userAgent }) {
  const newHash = await hashPassword(newPassword);
  const tokenHash = sha256Hex(rawToken.trim());
  const now = new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    const tokenRecord = await tx.accountToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (!tokenRecord || tokenRecord.type !== 'PASSWORD_RESET') {
      return { ok: false, statusCode: 400, code: 'INVALID_TOKEN', message: 'Invalid password reset token' };
    }

    if (tokenRecord.usedAt !== null) {
      return {
        ok: false,
        statusCode: 409,
        code: 'TOKEN_ALREADY_USED',
        message: 'This password reset link has already been used',
      };
    }

    if (tokenRecord.revokedAt !== null) {
      return {
        ok: false,
        statusCode: 400,
        code: 'TOKEN_REVOKED',
        message: 'This password reset link is no longer valid because a newer request was made',
      };
    }

    if (tokenRecord.expiresAt <= now) {
      return {
        ok: false,
        statusCode: 400,
        code: 'TOKEN_EXPIRED',
        message: 'This password reset link has expired. Please request a new reset link.',
      };
    }

    if (tokenRecord.user.status !== 'ACTIVE') {
      return {
        ok: false,
        statusCode: 403,
        code: 'ACCOUNT_INACTIVE',
        message: 'Account is disabled or ineligible for password recovery',
      };
    }

    // Atomic single-use claim
    const claim = await tx.accountToken.updateMany({
      where: {
        id: tokenRecord.id,
        usedAt: null,
        revokedAt: null,
      },
      data: { usedAt: now },
    });

    if (claim.count === 0) {
      return {
        ok: false,
        statusCode: 409,
        code: 'TOKEN_ALREADY_USED',
        message: 'This password reset link has already been used',
      };
    }

    await tx.accountToken.updateMany({
      where: {
        userId: tokenRecord.userId,
        type: 'PASSWORD_RESET',
        usedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await tx.user.update({
      where: { id: tokenRecord.userId },
      data: { passwordHash: newHash },
    });

    const revokedSessionsCount = await revokeUserSessions(tokenRecord.userId, 'PASSWORD_RESET', tx, {
      actorRole: tokenRecord.user.role,
      ipAddress,
      userAgent,
    });

    await recordAuditEvent({
      actorUserId: tokenRecord.userId,
      actorRole: tokenRecord.user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: tokenRecord.userId,
      ipAddress,
      userAgent,
      metadata: { revokedSessionsCount },
      tx,
    });

    return {
      ok: true,
      revokedSessionsCount,
    };
  });

  if (!txResult.ok) {
    throw new AppError(txResult.statusCode, txResult.code, txResult.message);
  }

  return {
    reset: true,
    revokedSessionsCount: txResult.revokedSessionsCount,
  };
}
