import bcrypt from 'bcryptjs';
import { describe, it, expect } from 'vitest';
import { recoverAdminPassword } from '../../src/scripts/recoverAdminPassword.js';

function createMockPrisma({ userRecord = null, activeSessions = [], openResetTokensCount = 2 } = {}) {
  let updatedPasswordHash = null;
  let revokedSessionIds = [];
  let revokedRefreshCount = 0;
  let revokedTokensWhere = null;
  const auditEvents = [];

  const tx = {
    user: {
      findUnique: async ({ where }) => {
        if (!userRecord || where.email !== userRecord.email) {
          return null;
        }
        return { ...userRecord };
      },
      update: async ({ where, data }) => {
        if (!userRecord || where.id !== userRecord.id) {
          throw new Error('Unexpected user update');
        }
        updatedPasswordHash = data.passwordHash;
        return { ...userRecord, passwordHash: updatedPasswordHash };
      },
    },
    authSession: {
      findMany: async ({ where }) => {
        if (where.userId === userRecord?.id) {
          return activeSessions.map((id) => ({ id }));
        }
        return [];
      },
      updateMany: async ({ where }) => {
        revokedSessionIds = where.id?.in || [];
        return { count: revokedSessionIds.length };
      },
    },
    authRefreshToken: {
      updateMany: async ({ where }) => {
        revokedRefreshCount = (where.sessionId?.in || []).length;
        return { count: revokedRefreshCount };
      },
    },
    accountToken: {
      updateMany: async ({ where }) => {
        revokedTokensWhere = where;
        return { count: openResetTokensCount };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        auditEvents.push(data);
        return { id: 'audit-cli-1', ...data };
      },
    },
  };

  return {
    $transaction: async (cb, opts) => {
      expect(opts?.isolationLevel).toBe('Serializable');
      return cb(tx);
    },
    getUpdatedPasswordHash: () => updatedPasswordHash,
    getRevokedSessionIds: () => revokedSessionIds,
    getRevokedTokensWhere: () => revokedTokensWhere,
    getAuditEvents: () => auditEvents,
  };
}

describe('Local CLI Admin Password Recovery (recoverAdminPassword)', () => {
  const validNewPassword = 'RecoveredPartner#2026!';

  it('recovers existing ACTIVE ADMIN password, preserves ID/role, revokes sessions & reset tokens, and writes secret-free audit log', async () => {
    const adminUser = {
      id: 'admin-uuid-1',
      email: 'partner@firm.test',
      fullName: 'Managing Partner',
      role: 'ADMIN',
      status: 'ACTIVE',
    };
    const mockPrisma = createMockPrisma({
      userRecord: adminUser,
      activeSessions: ['sess-1', 'sess-2'],
      openResetTokensCount: 1,
    });

    const result = await recoverAdminPassword(
      { email: '  PARTNER@FIRM.TEST ', newPassword: validNewPassword },
      mockPrisma
    );

    expect(result).toEqual({
      id: 'admin-uuid-1',
      email: 'partner@firm.test',
      fullName: 'Managing Partner',
      role: 'ADMIN',
      status: 'ACTIVE',
      revokedSessionsCount: 2,
      revokedResetTokensCount: 1,
    });

    const newHash = mockPrisma.getUpdatedPasswordHash();
    expect(newHash).toBeTruthy();
    expect(newHash).not.toBe(validNewPassword);
    expect(await bcrypt.compare(validNewPassword, newHash)).toBe(true);

    expect(mockPrisma.getRevokedSessionIds()).toEqual(['sess-1', 'sess-2']);
    expect(mockPrisma.getRevokedTokensWhere()).toMatchObject({
      userId: 'admin-uuid-1',
      type: 'PASSWORD_RESET',
      usedAt: null,
      revokedAt: null,
    });

    const logs = mockPrisma.getAuditEvents();
    expect(logs.some((e) => e.action === 'SESSION_REVOKED')).toBe(true);
    const cliLog = logs.find((e) => e.action === 'ADMIN_PASSWORD_RECOVERED_CLI');
    expect(cliLog).toBeTruthy();
    expect(cliLog.actorUserId).toBe('admin-uuid-1');
    expect(cliLog.actorRole).toBe('ADMIN');
    expect(JSON.stringify(cliLog)).not.toContain(validNewPassword);
  });

  it('rejects unknown email without creating a duplicate account', async () => {
    const mockPrisma = createMockPrisma({ userRecord: null });

    await expect(
      recoverAdminPassword({ email: 'missing@firm.test', newPassword: validNewPassword }, mockPrisma)
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'ADMIN_NOT_FOUND',
    });
    expect(mockPrisma.getUpdatedPasswordHash()).toBeNull();
  });

  it('rejects non-ADMIN accounts cleanly', async () => {
    const mockPrisma = createMockPrisma({
      userRecord: {
        id: 'staff-1',
        email: 'staff@firm.test',
        fullName: 'Audit Staff',
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });

    await expect(
      recoverAdminPassword({ email: 'staff@firm.test', newPassword: validNewPassword }, mockPrisma)
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_ADMIN_ACCOUNT',
    });
    expect(mockPrisma.getUpdatedPasswordHash()).toBeNull();
  });

  it('rejects SUSPENDED or INACTIVE ADMIN accounts cleanly', async () => {
    const mockPrisma = createMockPrisma({
      userRecord: {
        id: 'admin-2',
        email: 'disabled-admin@firm.test',
        fullName: 'Disabled Admin',
        role: 'ADMIN',
        status: 'SUSPENDED',
      },
    });

    await expect(
      recoverAdminPassword({ email: 'disabled-admin@firm.test', newPassword: validNewPassword }, mockPrisma)
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_INACTIVE',
    });
    expect(mockPrisma.getUpdatedPasswordHash()).toBeNull();
  });

  it('rejects weak passwords and passwords exceeding 72 UTF-8 bytes without touching DB', async () => {
    const mockPrisma = createMockPrisma({
      userRecord: {
        id: 'admin-1',
        email: 'partner@firm.test',
        fullName: 'Managing Partner',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });

    await expect(
      recoverAdminPassword({ email: 'partner@firm.test', newPassword: 'weak' }, mockPrisma)
    ).rejects.toMatchObject({ statusCode: 400 });

    const tooLong = `Aa1!${'€'.repeat(24)}`;
    await expect(
      recoverAdminPassword({ email: 'partner@firm.test', newPassword: tooLong }, mockPrisma)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.getUpdatedPasswordHash()).toBeNull();
  });
});
