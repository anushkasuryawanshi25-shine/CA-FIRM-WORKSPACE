import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';
import { loginAccountLimiter } from '../../src/middleware/rateLimit.middleware.js';

function buildInMemoryStore(seedUsers = []) {
  const users = new Map(seedUsers.map((u) => [u.id, { ...u }]));
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];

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
        return user ? { ...user, staffProfile: null, clientUsers: [] } : null;
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        if (!u) throw new Error('User not found');
        Object.assign(u, data);
        return { ...u, staffProfile: null, clientUsers: [] };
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
        if (include?.user) {
          const u = users.get(s.userId);
          out.user = u ? { ...u } : null;
        }
        return out;
      },
      findMany: async ({ where }) => {
        return [...sessions.values()]
          .filter((s) => s.userId === where.userId && (where.revokedAt === null ? s.revokedAt === null : true))
          .map((s) => ({ ...s }));
      },
      update: async ({ where, data }) => {
        const s = sessions.get(where.id);
        if (!s) throw new Error('Session not found');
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
        let found = null;
        for (const t of refreshTokens.values()) {
          if (t.tokenHash === where.tokenHash) {
            found = t;
            break;
          }
        }
        if (!found) return null;
        const s = sessions.get(found.sessionId);
        const u = s ? users.get(s.userId) : null;
        return {
          ...found,
          session: s ? { ...s, user: u ? { ...u, staffProfile: null, clientUsers: [] } : null } : null,
        };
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
          const revokedMatch = where.revokedAt === null ? t.revokedAt === null : true;
          if (idMatch && sessionMatch && usedMatch && revokedMatch) {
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
    $queryRaw: async () => [{ 1: 1 }],
  };

  return { users, sessions, refreshTokens, auditLogs, api };
}

function parseCookies(setCookieHeaders = []) {
  const jar = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      jar[pair.slice(0, eqIdx).trim()] = pair.slice(eqIdx + 1).trim();
    }
  }
  return jar;
}

function buildCookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

describe('Phase 2A Authentication, Session & Security Integration Tests', () => {
  const app = createApp();
  const validPassword = 'FirmUser#2026!';
  let passwordHash;
  let store;

  beforeEach(async () => {
    loginAccountLimiter.clearAll();
    passwordHash = await bcrypt.hash(validPassword, 10);
    store = buildInMemoryStore([
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@firm.test',
        fullName: 'CA Admin',
        phone: null,
        role: 'ADMIN',
        status: 'ACTIVE',
        passwordHash,
        lastLoginAt: null,
        createdAt: new Date(),
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'staff@firm.test',
        fullName: 'Audit Staff',
        phone: null,
        role: 'STAFF',
        status: 'ACTIVE',
        passwordHash,
        lastLoginAt: null,
        createdAt: new Date(),
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        email: 'client@firm.test',
        fullName: 'Client Contact',
        phone: null,
        role: 'CLIENT',
        status: 'ACTIVE',
        passwordHash,
        lastLoginAt: null,
        createdAt: new Date(),
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        email: 'disabled@firm.test',
        fullName: 'Disabled User',
        phone: null,
        role: 'STAFF',
        status: 'SUSPENDED',
        passwordHash,
        lastLoginAt: null,
        createdAt: new Date(),
      },
    ]);

    vi.spyOn(prisma, '$transaction').mockImplementation(async (fn) => fn(store.api));
    vi.spyOn(prisma.user, 'findUnique').mockImplementation(store.api.user.findUnique);
    vi.spyOn(prisma.user, 'update').mockImplementation(store.api.user.update);
    vi.spyOn(prisma.authSession, 'create').mockImplementation(store.api.authSession.create);
    vi.spyOn(prisma.authSession, 'findUnique').mockImplementation(store.api.authSession.findUnique);
    vi.spyOn(prisma.authSession, 'findMany').mockImplementation(store.api.authSession.findMany);
    vi.spyOn(prisma.authSession, 'update').mockImplementation(store.api.authSession.update);
    vi.spyOn(prisma.authSession, 'updateMany').mockImplementation(store.api.authSession.updateMany);
    vi.spyOn(prisma.authRefreshToken, 'create').mockImplementation(store.api.authRefreshToken.create);
    vi.spyOn(prisma.authRefreshToken, 'findUnique').mockImplementation(store.api.authRefreshToken.findUnique);
    vi.spyOn(prisma.authRefreshToken, 'updateMany').mockImplementation(store.api.authRefreshToken.updateMany);
    vi.spyOn(prisma.auditLog, 'create').mockImplementation(store.api.auditLog.create);
    vi.spyOn(prisma, '$queryRaw').mockImplementation(store.api.$queryRaw);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function obtainCsrf() {
    const res = await request(app).get('/api/v1/auth/csrf-token');
    const cookies = parseCookies(res.headers['set-cookie']);
    return { csrfToken: cookies[env.CSRF_COOKIE_NAME], cookies };
  }

  async function signInAs(email, password = validPassword) {
    const { csrfToken, cookies } = await obtainCsrf();
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .send({ email, password });
    const updatedCookies = { ...cookies, ...parseCookies(res.headers['set-cookie']) };
    return { res, cookies: updatedCookies, csrfToken: updatedCookies[env.CSRF_COOKIE_NAME] };
  }

  it('rejects state-changing auth requests without valid CSRF token or trusted Origin', async () => {
    const resMissing = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@firm.test', password: validPassword });
    expect(resMissing.status).toBe(403);
    expect(resMissing.body.error.code).toBe('CSRF_TOKEN_INVALID');

    const { csrfToken, cookies } = await obtainCsrf();
    const resBadOrigin = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://attacker.example')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'admin@firm.test', password: validPassword });
    expect(resBadOrigin.status).toBe(403);
  });

  it('logs in valid active user, sets HttpOnly cookies, updates lastLoginAt, and omits passwordHash', async () => {
    const { res, cookies } = await signInAs('Admin@Firm.Test');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('admin@firm.test');
    expect(res.body.data.user.role).toBe('ADMIN');
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data).not.toHaveProperty('accessToken');
    expect(res.body.data).not.toHaveProperty('rawRefreshToken');
    expect(cookies[env.AUTH_COOKIE_NAME]).toBeTruthy();
    expect(cookies[env.REFRESH_COOKIE_NAME]).toBeTruthy();

    const setCookieStr = (res.headers['set-cookie'] || []).join(' | ');
    expect(setCookieStr).toContain(`${env.AUTH_COOKIE_NAME}=`);
    expect(setCookieStr).toContain('HttpOnly');

    const adminUser = store.users.get('11111111-1111-4111-8111-111111111111');
    expect(adminUser.lastLoginAt).toBeInstanceOf(Date);
    expect(store.auditLogs.some((a) => a.action === 'USER_LOGIN_SUCCESS')).toBe(true);
  });

  it('returns generic 401 for wrong password, unknown email, and disabled account', async () => {
    const wrongPwd = await signInAs('admin@firm.test', 'WrongPass#2026!');
    expect(wrongPwd.res.status).toBe(401);
    expect(wrongPwd.res.body.error.message).toBe('Invalid email or password');

    const unknown = await signInAs('nobody@firm.test', validPassword);
    expect(unknown.res.status).toBe(401);
    expect(unknown.res.body.error.message).toBe('Invalid email or password');

    const disabled = await signInAs('disabled@firm.test', validPassword);
    expect(disabled.res.status).toBe(401);
    expect(disabled.res.body.error.message).toBe('Invalid email or password');

    const failedAudits = store.auditLogs.filter((a) => a.action === 'USER_LOGIN_FAILED');
    expect(failedAudits.length).toBe(3);
  });

  it('validates invalid inputs (400) and rejects oversized JSON bodies (413)', async () => {
    const { csrfToken, cookies } = await obtainCsrf();

    const invalidInput = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'not-an-email', password: 'x'.repeat(75) });
    expect(invalidInput.status).toBe(400);
    expect(invalidInput.body.error.code).toBe('VALIDATION_ERROR');

    const oversized = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'admin@firm.test', password: validPassword, pad: 'a'.repeat(120 * 1024) }));
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('enforces authentication and backend role-based authorization on protected routes', async () => {
    const unauthMe = await request(app).get('/api/v1/auth/me');
    expect(unauthMe.status).toBe(401);

    const unauthDiag = await request(app).get('/api/v1/system/diagnostics');
    expect(unauthDiag.status).toBe(401);

    const staff = await signInAs('staff@firm.test');
    const staffDiag = await request(app)
      .get('/api/v1/system/diagnostics')
      .set('Cookie', buildCookieHeader(staff.cookies));
    expect(staffDiag.status).toBe(403);
    expect(staffDiag.body.error.code).toBe('FORBIDDEN');

    const client = await signInAs('client@firm.test');
    const clientDiag = await request(app)
      .get('/api/v1/system/diagnostics')
      .set('Cookie', buildCookieHeader(client.cookies));
    expect(clientDiag.status).toBe(403);

    const admin = await signInAs('admin@firm.test');
    const adminDiag = await request(app)
      .get('/api/v1/system/diagnostics')
      .set('Cookie', buildCookieHeader(admin.cookies));
    expect(adminDiag.status).toBe(200);
    expect(adminDiag.body.data.readiness.database).toBe('connected');
  });

  it('rejects expired and invalid JWTs, and rejects sessions after account is disabled', async () => {
    const admin = await signInAs('admin@firm.test');

    const badJwtRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.AUTH_COOKIE_NAME}=invalid.jwt.token`);
    expect(badJwtRes.status).toBe(401);
    expect(badJwtRes.body.error.code).toBe('INVALID_TOKEN');

    const expiredJwt = jwt.sign(
      { sub: '11111111-1111-4111-8111-111111111111', role: 'ADMIN', sid: 's1', jti: 'j1', type: 'access' },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.AUTH_COOKIE_NAME}=${expiredJwt}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('ACCESS_TOKEN_EXPIRED');

    // Disable account after login -> /me must reject with 403 ACCOUNT_INACTIVE
    store.users.get('11111111-1111-4111-8111-111111111111').status = 'SUSPENDED';
    const disabledMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(admin.cookies));
    expect(disabledMe.status).toBe(403);
    expect(disabledMe.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('rotates refresh tokens atomically and revokes entire session on refresh-token reuse', async () => {
    const initial = await signInAs('admin@firm.test');
    const firstRefreshToken = initial.cookies[env.REFRESH_COOKIE_NAME];

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(initial.cookies))
      .set('X-CSRF-Token', initial.csrfToken)
      .send({});

    expect(refreshRes.status).toBe(200);
    const rotatedCookies = { ...initial.cookies, ...parseCookies(refreshRes.headers['set-cookie']) };
    const secondRefreshToken = rotatedCookies[env.REFRESH_COOKIE_NAME];
    expect(secondRefreshToken).toBeTruthy();
    expect(secondRefreshToken).not.toBe(firstRefreshToken);

    // New access token works
    const meOk = await request(app).get('/api/v1/auth/me').set('Cookie', buildCookieHeader(rotatedCookies));
    expect(meOk.status).toBe(200);

    // Replay the OLD (already rotated) refresh token -> REUSE DETECTED
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(initial.cookies))
      .set('X-CSRF-Token', initial.csrfToken)
      .send({});
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('SESSION_REVOKED');

    expect(store.auditLogs.some((a) => a.action === 'REFRESH_TOKEN_REUSE_DETECTED')).toBe(true);

    // Even the previously valid rotated access token must now fail because the session was revoked
    const meRevoked = await request(app).get('/api/v1/auth/me').set('Cookie', buildCookieHeader(rotatedCookies));
    expect(meRevoked.status).toBe(401);
    expect(meRevoked.body.error.code).toBe('SESSION_REVOKED');
  });

  it('revokes session on logout and rejects subsequent authenticated requests', async () => {
    const session = await signInAs('staff@firm.test');

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', buildCookieHeader(session.cookies))
      .set('X-CSRF-Token', session.csrfToken)
      .send({});
    expect(logoutRes.status).toBe(200);
    expect(store.auditLogs.some((a) => a.action === 'USER_LOGOUT')).toBe(true);

    const meAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(session.cookies));
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.body.error.code).toBe('SESSION_REVOKED');
  });

  it('changes password, invalidates all active sessions, and logs password change', async () => {
    const session1 = await signInAs('admin@firm.test');
    const session2 = await signInAs('admin@firm.test');
    const newPassword = 'NewFirmAdmin#2027!';

    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', buildCookieHeader(session1.cookies))
      .set('X-CSRF-Token', session1.csrfToken)
      .send({
        currentPassword: validPassword,
        newPassword,
        confirmPassword: newPassword,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.changed).toBe(true);
    expect(changeRes.body.data.revokedSessionsCount).toBe(2);
    expect(store.auditLogs.some((a) => a.action === 'PASSWORD_CHANGED')).toBe(true);

    // Session 2 must be revoked immediately
    const me2 = await request(app).get('/api/v1/auth/me').set('Cookie', buildCookieHeader(session2.cookies));
    expect(me2.status).toBe(401);
    expect(me2.body.error.code).toBe('SESSION_REVOKED');

    // Old password rejected, new password succeeds
    const oldLogin = await signInAs('admin@firm.test', validPassword);
    expect(oldLogin.res.status).toBe(401);

    const newLogin = await signInAs('admin@firm.test', newPassword);
    expect(newLogin.res.status).toBe(200);
  });

  it('throttles repeated failed login attempts with 429 and Retry-After', async () => {
    const { csrfToken, cookies } = await obtainCsrf();

    for (let i = 0; i < 8; i += 1) {
      const failRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Cookie', buildCookieHeader(cookies))
        .set('X-CSRF-Token', csrfToken)
        .send({ email: 'admin@firm.test', password: 'WrongPassword#1' });
      expect(failRes.status).toBe(401);
    }

    const throttled = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'admin@firm.test', password: 'WrongPassword#1' });

    expect(throttled.status).toBe(429);
    expect(throttled.body.error.code).toBe('LOGIN_THROTTLED');
    expect(throttled.headers['retry-after']).toBeDefined();
  });
});
