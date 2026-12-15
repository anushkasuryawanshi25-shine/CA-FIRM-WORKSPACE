import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { generateRandomToken, sha256Hex, signAccessToken } from '../../utils/tokens.js';
import { recordAuditEvent } from '../audit/audit.service.js';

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
    where: { isActive: true },
    select: {
      designation: true,
      isPrimaryContact: true,
      client: {
        select: {
          id: true,
          clientCode: true,
          legalName: true,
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
