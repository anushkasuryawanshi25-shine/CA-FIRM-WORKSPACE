import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';
import { loginAccountLimiter } from '../../src/middleware/rateLimit.middleware.js';
import * as deliveryService from '../../src/modules/notifications/delivery.service.js';

function buildFullInMemoryStore(seedUsers = []) {
  const users = new Map(seedUsers.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map();
  const accountTokens = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];

  function attachRelations(u) {
    if (!u) return null;
    let staffProfile = null;
    for (const sp of staffProfiles.values()) {
      if (sp.userId === u.id) {
        staffProfile = { ...sp };
        break;
      }
    }
    const now = new Date();
    const pendingTokens = [...accountTokens.values()]
      .filter((t) => t.userId === u.id && t.type === 'ACTIVATION' && !t.usedAt && !t.revokedAt && t.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt);
    const activeSessions = [...sessions.values()].filter((s) => s.userId === u.id && !s.revokedAt && s.expiresAt > now);

    return {
      ...u,
      staffProfile,
      clientUsers: [],
      accountTokens: pendingTokens.slice(0, 1).map((t) => ({ expiresAt: t.expiresAt, createdAt: t.createdAt })),
      _count: {
        clientUsers: 0,
        authSessions: activeSessions.length,
      },
    };
  }

  function filterUsers(where = {}) {
    return [...users.values()].filter((u) => {
      if (where.role && u.role !== where.role) return false;
      if (where.status && u.status !== where.status) return false;
      if (where.OR) {
        const matched = where.OR.some((clause) => {
          if (clause.fullName?.contains) {
            return u.fullName.toLowerCase().includes(clause.fullName.contains.toLowerCase());
          }
          if (clause.email?.contains) {
            return u.email.toLowerCase().includes(clause.email.contains.toLowerCase());
          }
          return false;
        });
        if (!matched) return false;
      }
      return true;
    });
  }

  const api = {
    user: {
      findUnique: async ({ where }) => {
        let user = null;
        if (where.id) user = users.get(where.id) || null;
        else if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) {
              user = u;
              break;
            }
          }
        }
        return attachRelations(user);
      },
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          phone: null,
          lastLoginAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        users.set(row.id, row);
        return attachRelations(row);
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        if (!u) throw new Error('User not found');
        Object.assign(u, data, { updatedAt: new Date() });
        return attachRelations(u);
      },
      count: async ({ where } = {}) => filterUsers(where).length,
      findMany: async ({ where, skip = 0, take = 20 } = {}) => {
        return filterUsers(where)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(skip, skip + take)
          .map(attachRelations);
      },
    },
    staffProfile: {
      findUnique: async ({ where }) => {
        for (const sp of staffProfiles.values()) {
          if ((where.id && sp.id === where.id) || (where.employeeCode && sp.employeeCode === where.employeeCode)) {
            return { ...sp };
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const row = {
          id: crypto.randomUUID(),
          employeeCode: null,
          department: null,
          maxActiveFilings: 20,
          isAvailable: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        staffProfiles.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const sp = staffProfiles.get(where.id);
        if (!sp) throw new Error('StaffProfile not found');
        Object.assign(sp, data, { updatedAt: new Date() });
        return { ...sp };
      },
    },
    accountToken: {
      create: async ({ data }) => {
        const row = {
          id: crypto.randomUUID(),
          usedAt: null,
          revokedAt: null,
          createdAt: new Date(),
          ...data,
        };
        accountTokens.set(row.id, row);
        return { ...row };
      },
      findUnique: async ({ where }) => {
        for (const t of accountTokens.values()) {
          if (t.tokenHash === where.tokenHash) {
            return {
              ...t,
              user: users.get(t.userId) ? { ...users.get(t.userId) } : null,
            };
          }
        }
        return null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const t of accountTokens.values()) {
          const idOk = where.id ? t.id === where.id : true;
          const userOk = where.userId ? t.userId === where.userId : true;
          const typeOk = where.type ? t.type === where.type : true;
          const usedOk = where.usedAt === null ? t.usedAt === null : true;
          const revOk = where.revokedAt === null ? t.revokedAt === null : true;
          if (idOk && userOk && typeOk && usedOk && revOk) {
            Object.assign(t, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    authSession: {
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          revokedAt: null,
          revocationReason: null,
          lastUsedAt: null,
          createdAt: new Date(),
          ...data,
        };
        sessions.set(row.id, row);
        return { ...row };
      },
      findUnique: async ({ where, include }) => {
        const s = sessions.get(where.id) || null;
        if (!s) return null;
        const out = { ...s };
        if (include?.user) out.user = users.get(s.userId) ? { ...users.get(s.userId) } : null;
        return out;
      },
      findMany: async ({ where }) =>
        [...sessions.values()]
          .filter((s) => s.userId === where.userId && (where.revokedAt === null ? s.revokedAt === null : true))
          .map((s) => ({ ...s })),
      update: async ({ where, data }) => {
        const s = sessions.get(where.id);
        Object.assign(s, data);
        return { ...s };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of sessions.values()) {
          const idMatch = where.id?.in ? where.id.in.includes(s.id) : where.id ? s.id === where.id : true;
          const revokedMatch = where.revokedAt === null ? s.revokedAt === null : true;
          if (idMatch && revokedMatch) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    authRefreshToken: {
      create: async ({ data }) => {
        const row = {
          id: crypto.randomUUID(),
          usedAt: null,
          revokedAt: null,
          createdAt: new Date(),
          ...data,
        };
        refreshTokens.set(row.id, row);
        return { ...row };
      },
      findUnique: async ({ where }) => {
        for (const t of refreshTokens.values()) {
          if (t.tokenHash === where.tokenHash) {
            const s = sessions.get(t.sessionId);
            return {
              ...t,
              session: s ? { ...s, user: attachRelations(users.get(s.userId)) } : null,
            };
          }
        }
        return null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const t of refreshTokens.values()) {
          const idMatch = where.id ? t.id === where.id : true;
          const sessionMatch = where.sessionId?.in
            ? where.sessionId.in.includes(t.sessionId)
            : where.sessionId
              ? t.sessionId === where.sessionId
              : true;
          const usedMatch = where.usedAt === null ? t.usedAt === null : true;
          const revMatch = where.revokedAt === null ? t.revokedAt === null : true;
          if (idMatch && sessionMatch && usedMatch && revMatch) {
            Object.assign(t, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
  };

  return { users, staffProfiles, accountTokens, sessions, refreshTokens, auditLogs, api };
}

function parseCookies(headers = []) {
  const jar = {};
  for (const header of headers) {
    const [pair] = header.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

describe('Phase 2B User Provisioning, Account Activation & Password Recovery', () => {
  const app = createApp();
  const basePwd = 'FirmUser#2026!';
  let store;
  let capturedInvitations;
  let capturedResets;

  beforeEach(async () => {
    loginAccountLimiter.clearAll();
    capturedInvitations = [];
    capturedResets = [];
    const hash = await bcrypt.hash(basePwd, 10);

    store = buildFullInMemoryStore([
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@firm.test',
        fullName: 'Managing Partner',
        role: 'ADMIN',
        status: 'ACTIVE',
        passwordHash: hash,
        createdAt: new Date(),
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'active.staff@firm.test',
        fullName: 'Active Staff',
        role: 'STAFF',
        status: 'ACTIVE',
        passwordHash: hash,
        createdAt: new Date(),
      },
    ]);

    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn) => fn(store.api));
    for (const model of ['user', 'staffProfile', 'accountToken', 'authSession', 'authRefreshToken', 'auditLog']) {
      for (const [method, impl] of Object.entries(store.api[model])) {
        vi.spyOn(prisma[model], method).mockImplementation(impl);
      }
    }

    vi.spyOn(deliveryService, 'deliverActivationInvitation').mockImplementation(async ({ user, rawToken, expiresAt }) => {
      const url = `${env.clientBaseUrl}/activate?token=${rawToken}`;
      capturedInvitations.push({ email: user.email, rawToken, url, expiresAt });
      return { deliveryMode: 'DEV_OUTBOX', emailSent: false, devActionUrl: url };
    });

    vi.spyOn(deliveryService, 'deliverPasswordResetInstructions').mockImplementation(
      async ({ user, rawToken, expiresAt }) => {
        const url = `${env.clientBaseUrl}/reset-password?token=${rawToken}`;
        capturedResets.push({ email: user.email, rawToken, url, expiresAt });
        return { deliveryMode: 'DEV_OUTBOX', emailSent: false, devActionUrl: null };
      }
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function csrfAndLogin(email, password = basePwd) {
    const csrfRes = await request(app).get('/api/v1/auth/csrf-token');
    const jar = parseCookies(csrfRes.headers['set-cookie']);
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', cookieHeader(jar))
      .set('X-CSRF-Token', jar[env.CSRF_COOKIE_NAME])
      .send({ email, password });
    const nextJar = { ...jar, ...parseCookies(loginRes.headers['set-cookie']) };
    return { loginRes, jar: nextJar, csrf: nextJar[env.CSRF_COOKIE_NAME] };
  }

  it('allows ADMIN to provision STAFF and CLIENT accounts, prevents duplicates, and blocks privilege escalation', async () => {
    const admin = await csrfAndLogin('admin@firm.test');

    // Provision STAFF -> creates User + StaffProfile + hashed AccountToken
    const staffRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({
        role: 'STAFF',
        fullName: 'Rohan Mehta',
        email: 'rohan@firm.test',
        designation: 'Audit Executive',
        department: 'GST',
        employeeCode: 'EMP-101',
      });

    expect(staffRes.status).toBe(201);
    expect(staffRes.body.data.user.status).toBe('PENDING_ACTIVATION');
    expect(staffRes.body.data.user.staffProfile.designation).toBe('Audit Executive');
    expect(staffRes.body.data.user).not.toHaveProperty('passwordHash');
    expect(staffRes.body.data.invitation.emailSent).toBe(false);
    expect(store.staffProfiles.size).toBe(1);
    expect(capturedInvitations.length).toBe(1);

    // Provision CLIENT -> creates User only (no fake Client record)
    const clientRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({
        role: 'CLIENT',
        fullName: 'Meera Kapoor',
        email: 'meera@client.test',
      });
    expect(clientRes.status).toBe(201);
    expect(clientRes.body.data.user.role).toBe('CLIENT');
    expect(clientRes.body.data.user.status).toBe('PENDING_ACTIVATION');

    // Duplicate email rejected
    const dupRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({
        role: 'CLIENT',
        fullName: 'Duplicate',
        email: 'ROHAN@firm.test',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EMAIL_EXISTS');

    // Privilege escalation: cannot create ADMIN or self-deactivate or modify ADMIN
    const createAdmin = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ role: 'ADMIN', fullName: 'Rogue', email: 'rogue@firm.test' });
    expect(createAdmin.status).toBe(400);

    const selfDisable = await request(app)
      .patch('/api/v1/users/11111111-1111-4111-8111-111111111111/status')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ status: 'SUSPENDED' });
    expect(selfDisable.status).toBe(400);
    expect(selfDisable.body.error.code).toBe('SELF_MODIFICATION_FORBIDDEN');

    const editStaffRole = await request(app)
      .patch(`/api/v1/users/${staffRes.body.data.user.id}`)
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ role: 'ADMIN' });
    expect(editStaffRole.status).toBe(400);

    // Non-admin STAFF cannot list or provision users
    const staff = await csrfAndLogin('active.staff@firm.test');
    const forbiddenList = await request(app).get('/api/v1/users').set('Cookie', cookieHeader(staff.jar));
    expect(forbiddenList.status).toBe(403);

    const forbiddenCreate = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(staff.jar))
      .set('X-CSRF-Token', staff.csrf)
      .send({ role: 'CLIENT', fullName: 'Hack', email: 'hack@test.com' });
    expect(forbiddenCreate.status).toBe(403);
  });

  it('activates pending account once, invalidates superseded tokens on resend, and prevents concurrent reuse', async () => {
    const admin = await csrfAndLogin('admin@firm.test');
    const created = await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({
        role: 'STAFF',
        fullName: 'Priya Nair',
        email: 'priya@firm.test',
        designation: 'Tax Associate',
      });
    const firstToken = capturedInvitations[0].rawToken;

    // Pending user cannot sign in before activation
    const pendingLogin = await csrfAndLogin('priya@firm.test', 'AnyPass#2026!');
    expect(pendingLogin.loginRes.status).toBe(401);

    // Admin cannot force-activate pending user directly without password setup
    const forceActive = await request(app)
      .patch(`/api/v1/users/${created.body.data.user.id}/status`)
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ status: 'ACTIVE' });
    expect(forceActive.status).toBe(400);
    expect(forceActive.body.error.code).toBe('PENDING_ACTIVATION_REQUIRED');

    // Resend invitation -> revokes firstToken
    const resendRes = await request(app)
      .post(`/api/v1/users/${created.body.data.user.id}/resend-activation`)
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({});
    expect(resendRes.status).toBe(200);
    const secondToken = capturedInvitations[1].rawToken;

    const validateFirst = await request(app).get('/api/v1/auth/activate/validate').query({ token: firstToken });
    expect(validateFirst.body.data.valid).toBe(false);
    expect(validateFirst.body.data.status).toBe('REVOKED');

    const validateSecond = await request(app).get('/api/v1/auth/activate/validate').query({ token: secondToken });
    expect(validateSecond.body.data.valid).toBe(true);
    expect(validateSecond.body.data.account.role).toBe('STAFF');

    // Activate with valid secondToken
    const csrfRes = await request(app).get('/api/v1/auth/csrf-token');
    const pubJar = parseCookies(csrfRes.headers['set-cookie']);
    const actRes = await request(app)
      .post('/api/v1/auth/activate')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({
        token: secondToken,
        password: 'PriyaStrong#2026!',
        confirmPassword: 'PriyaStrong#2026!',
      });
    expect(actRes.status).toBe(200);
    expect(actRes.body.data.activated).toBe(true);

    // Reusing secondToken fails with 409 TOKEN_ALREADY_USED
    const reuseRes = await request(app)
      .post('/api/v1/auth/activate')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({
        token: secondToken,
        password: 'PriyaStrong#2026!',
        confirmPassword: 'PriyaStrong#2026!',
      });
    expect(reuseRes.status).toBe(409);
    expect(reuseRes.body.error.code).toBe('TOKEN_ALREADY_USED');

    // Now Priya can sign in!
    const activeLogin = await csrfAndLogin('priya@firm.test', 'PriyaStrong#2026!');
    expect(activeLogin.loginRes.status).toBe(200);
    expect(activeLogin.loginRes.body.data.user.role).toBe('STAFF');
  });

  it('rejects expired and invalid activation tokens cleanly', async () => {
    const admin = await csrfAndLogin('admin@firm.test');
    await request(app)
      .post('/api/v1/users')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ role: 'CLIENT', fullName: 'Expired Client', email: 'exp@client.test' });

    const token = capturedInvitations[0].rawToken;
    for (const rec of store.accountTokens.values()) {
      rec.expiresAt = new Date(Date.now() - 60_000);
    }

    const checkExp = await request(app).get('/api/v1/auth/activate/validate').query({ token });
    expect(checkExp.body.data.valid).toBe(false);
    expect(checkExp.body.data.status).toBe('EXPIRED');

    const checkBad = await request(app)
      .get('/api/v1/auth/activate/validate')
      .query({ token: '0123456789abcdef0123456789abcdef' });
    expect(checkBad.body.data.valid).toBe(false);
    expect(checkBad.body.data.status).toBe('INVALID');
  });

  it('disables user account, revokes active sessions, and keeps sessions revoked after re-enable', async () => {
    const admin = await csrfAndLogin('admin@firm.test');
    const staff = await csrfAndLogin('active.staff@firm.test');

    // Staff session currently works
    const meBefore = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(staff.jar));
    expect(meBefore.status).toBe(200);

    // Admin disables staff
    const disableRes = await request(app)
      .patch('/api/v1/users/22222222-2222-4222-8222-222222222222/status')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ status: 'SUSPENDED', reason: 'Leave of absence' });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.revokedSessionsCount).toBe(1);

    // Existing staff session fails immediately
    const meAfterDisable = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(staff.jar));
    expect(meAfterDisable.status).toBe(401);
    expect(meAfterDisable.body.error.code).toBe('SESSION_REVOKED');

    // Re-enable staff -> old session stays revoked!
    const enableRes = await request(app)
      .patch('/api/v1/users/22222222-2222-4222-8222-222222222222/status')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ status: 'ACTIVE' });
    expect(enableRes.status).toBe(200);

    const oldSessionStillRevoked = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(staff.jar));
    expect(oldSessionStillRevoked.status).toBe(401);

    // Fresh login succeeds
    const freshLogin = await csrfAndLogin('active.staff@firm.test');
    expect(freshLogin.loginRes.status).toBe(200);
  });

  it('handles forgot-password generically without exposing tokens, resets password, revokes sessions, and blocks disabled accounts', async () => {
    const staffSession = await csrfAndLogin('active.staff@firm.test');
    const csrfRes = await request(app).get('/api/v1/auth/csrf-token');
    const pubJar = parseCookies(csrfRes.headers['set-cookie']);

    // Unknown email returns identical generic 200 without token
    const unknownRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({ email: 'nobody@firm.test' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data).not.toHaveProperty('token');
    expect(unknownRes.body.data).not.toHaveProperty('resetUrl');
    expect(capturedResets.length).toBe(0);

    // Active staff request creates token & invalidates prior reset token when requested twice
    const req1 = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({ email: 'active.staff@firm.test' });
    expect(req1.status).toBe(200);
    expect(req1.body.data.message).toBe(unknownRes.body.data.message);
    expect(capturedResets.length).toBe(1);

    await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({ email: 'active.staff@firm.test' });
    expect(capturedResets.length).toBe(2);

    const oldResetToken = capturedResets[0].rawToken;
    const latestResetToken = capturedResets[1].rawToken;

    const oldCheck = await request(app).get('/api/v1/auth/reset-password/validate').query({ token: oldResetToken });
    expect(oldCheck.body.data.valid).toBe(false);
    expect(oldCheck.body.data.status).toBe('REVOKED');

    // Audit metadata must never contain raw reset tokens
    for (const log of store.auditLogs) {
      expect(JSON.stringify(log.metadata || {})).not.toContain(latestResetToken);
    }

    // Perform password reset
    const newStaffPass = 'StaffRecovered#2027!';
    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({
        token: latestResetToken,
        newPassword: newStaffPass,
        confirmPassword: newStaffPass,
      });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.revokedSessionsCount).toBe(1);

    // Existing staff session revoked!
    const meRevoked = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(staffSession.jar));
    expect(meRevoked.status).toBe(401);

    // Reusing reset token fails
    const reuseReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({
        token: latestResetToken,
        newPassword: newStaffPass,
        confirmPassword: newStaffPass,
      });
    expect(reuseReset.status).toBe(409);

    // Disabled account cannot recover or use reset
    const admin = await csrfAndLogin('admin@firm.test');
    await request(app)
      .patch('/api/v1/users/22222222-2222-4222-8222-222222222222/status')
      .set('Cookie', cookieHeader(admin.jar))
      .set('X-CSRF-Token', admin.csrf)
      .send({ status: 'INACTIVE' });

    const beforeCount = capturedResets.length;
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', cookieHeader(pubJar))
      .set('X-CSRF-Token', pubJar[env.CSRF_COOKIE_NAME])
      .send({ email: 'active.staff@firm.test' });
    expect(capturedResets.length).toBe(beforeCount);
  });
});
