import { describe, it, expect, vi } from 'vitest';
import { createInitialAdmin } from '../../src/scripts/initAdmin.js';

describe('Initial Admin CLI Logic (createInitialAdmin)', () => {
  function buildMockPrisma({ existingAdmins = 0, existingEmail = null } = {}) {
    const auditLogs = [];
    const tx = {
      user: {
        count: vi.fn().mockResolvedValue(existingAdmins),
        findUnique: vi.fn().mockResolvedValue(existingEmail),
        create: vi.fn().mockImplementation(async ({ data }) => ({
          id: 'admin-uuid-1',
          fullName: data.fullName,
          email: data.email,
          role: data.role,
          status: data.status,
          createdAt: new Date('2026-12-15T10:00:00Z'),
        })),
      },
      auditLog: {
        create: vi.fn().mockImplementation(async ({ data }) => {
          auditLogs.push(data);
          return { id: 'audit-1', ...data };
        }),
      },
    };
    return {
      auditLogs,
      tx,
      $transaction: vi.fn(async (fn) => fn(tx)),
    };
  }

  it('creates the first ADMIN with hashed password and audit log when none exists', async () => {
    const mockPrisma = buildMockPrisma({ existingAdmins: 0 });
    const admin = await createInitialAdmin(
      {
        fullName: 'Managing Partner',
        email: 'Partner@Firm.example',
        password: 'Partner#Strong2026!',
      },
      mockPrisma
    );

    expect(admin.email).toBe('partner@firm.example');
    expect(admin.role).toBe('ADMIN');
    expect(admin.status).toBe('ACTIVE');
    expect(mockPrisma.tx.user.create).toHaveBeenCalledTimes(1);
    const createdArgs = mockPrisma.tx.user.create.mock.calls[0][0].data;
    expect(createdArgs.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(createdArgs.passwordHash).not.toContain('Partner#Strong2026!');
    expect(mockPrisma.auditLogs[0].action).toBe('INITIAL_ADMIN_CREATED');
  });

  it('rejects repeated initialization when an ADMIN already exists', async () => {
    const mockPrisma = buildMockPrisma({ existingAdmins: 1 });

    await expect(
      createInitialAdmin(
        {
          fullName: 'Second Admin',
          email: 'second@firm.example',
          password: 'Partner#Strong2026!',
        },
        mockPrisma
      )
    ).rejects.toThrow(/already exists/i);
    expect(mockPrisma.tx.user.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate email even if role count were zero', async () => {
    const mockPrisma = buildMockPrisma({ existingAdmins: 0, existingEmail: { id: 'existing-u1' } });

    await expect(
      createInitialAdmin(
        {
          fullName: 'Duplicate Email',
          email: 'staff@firm.example',
          password: 'Partner#Strong2026!',
        },
        mockPrisma
      )
    ).rejects.toThrow(/email already exists/i);
  });

  it('rejects weak passwords before opening a transaction', async () => {
    const mockPrisma = buildMockPrisma({ existingAdmins: 0 });

    await expect(
      createInitialAdmin(
        {
          fullName: 'Weak Admin',
          email: 'weak@firm.example',
          password: 'password123',
        },
        mockPrisma
      )
    ).rejects.toThrow();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});
