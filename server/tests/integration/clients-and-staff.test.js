import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';
import { loginAccountLimiter } from '../../src/middleware/rateLimit.middleware.js';

function buildPhase3AStore(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map();
  const clientUsers = new Map();
  const clientAssignments = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];

  function matchStringFilter(actual, filter) {
    if (filter === undefined) return true;
    if (typeof filter === 'string') return actual === filter;
    if (filter?.contains) {
      return typeof actual === 'string' && actual.toLowerCase().includes(filter.contains.toLowerCase());
    }
    if (filter?.not !== undefined) {
      return actual !== filter.not;
    }
    if (Array.isArray(filter?.in)) {
      return filter.in.includes(actual);
    }
    if (Array.isArray(filter?.notIn)) {
      return !filter.notIn.includes(actual);
    }
    return true;
  }

  function matchClientWhere(client, where = {}) {
    if (where.id) {
      if (typeof where.id === 'string' && client.id !== where.id) return false;
      if (where.id?.not && client.id === where.id.not) return false;
    }
    if (where.entityType && client.entityType !== where.entityType) return false;
    if (!matchStringFilter(client.status, where.status)) return false;
    if (where.assignments?.some) {
      const some = where.assignments.some;
      const matchesAssignment = [...clientAssignments.values()].some((a) => {
        if (a.clientId !== client.id) return false;
        if (some.isActive !== undefined && a.isActive !== some.isActive) return false;
        if (some.staffProfile) {
          const sp = staffProfiles.get(a.staffProfileId);
          if (!sp) return false;
          if (some.staffProfile.userId && sp.userId !== some.staffProfile.userId) return false;
          if (some.staffProfile.user?.status) {
            const u = users.get(sp.userId);
            if (!u || u.status !== some.staffProfile.user.status) return false;
          }
        }
        return true;
      });
      if (!matchesAssignment) return false;
    }
    if (where.clientUsers?.some) {
      const some = where.clientUsers.some;
      const matchesCU = [...clientUsers.values()].some((cu) => {
        if (cu.clientId !== client.id) return false;
        if (some.userId && cu.userId !== some.userId) return false;
        if (some.isActive !== undefined && cu.isActive !== some.isActive) return false;
        if (some.user?.status) {
          const u = users.get(cu.userId);
          if (!u || u.status !== some.user.status) return false;
        }
        return true;
      });
      if (!matchesCU) return false;
    }
    if (where.OR) {
      const anyMatch = where.OR.some((clause) => {
        for (const [k, v] of Object.entries(clause)) {
          if (matchStringFilter(client[k], v)) {
            if (client[k] !== null && client[k] !== undefined) return true;
          }
        }
        return false;
      });
      if (!anyMatch) return false;
    }
    return true;
  }

  function hydrateClient(client, include) {
    if (!client) return null;
    const out = { ...client };
    if (include?.assignments) {
      const aWhere = include.assignments.where || {};
      out.assignments = [...clientAssignments.values()]
        .filter((a) => {
          if (a.clientId !== client.id) return false;
          if (aWhere.isActive !== undefined && a.isActive !== aWhere.isActive) return false;
          if (aWhere.staffProfile?.userId) {
            const sp = staffProfiles.get(a.staffProfileId);
            if (!sp || sp.userId !== aWhere.staffProfile.userId) return false;
          }
          return true;
        })
        .map((a) => {
          const sp = staffProfiles.get(a.staffProfileId);
          const spUser = sp ? users.get(sp.userId) : null;
          const byUser = users.get(a.assignedById);
          return {
            ...a,
            ...(include.assignments.include?.assignedBy ? { assignedBy: byUser ? { ...byUser } : null } : {}),
            ...(include.assignments.include?.staffProfile
              ? { staffProfile: sp ? { ...sp, user: spUser ? { ...spUser } : null } : null }
              : {}),
          };
        });
    }
    if (include?.clientUsers) {
      const cuWhere = include.clientUsers.where || {};
      out.clientUsers = [...clientUsers.values()]
        .filter((cu) => {
          if (cu.clientId !== client.id) return false;
          if (cuWhere.userId && cu.userId !== cuWhere.userId) return false;
          if (cuWhere.isActive !== undefined && cu.isActive !== cuWhere.isActive) return false;
          return true;
        })
        .map((cu) => {
          const u = users.get(cu.userId);
          return {
            ...cu,
            ...(include.clientUsers.include?.user ? { user: u ? { ...u } : null } : {}),
          };
        });
    }
    return out;
  }

  function attachUserRelations(u) {
    if (!u) return null;
    let staffProfile = null;
    for (const sp of staffProfiles.values()) {
      if (sp.userId === u.id) {
        staffProfile = { ...sp };
        break;
      }
    }
    const userClientLinks = [...clientUsers.values()]
      .filter((cu) => {
        if (cu.userId !== u.id || !cu.isActive) return false;
        const c = clients.get(cu.clientId);
        return c && c.status !== 'INACTIVE';
      })
      .map((cu) => {
        const c = clients.get(cu.clientId);
        return {
          designation: cu.designation,
          isPrimaryContact: cu.isPrimaryContact,
          client: { id: c.id, clientCode: c.clientCode, legalName: c.legalName, status: c.status },
        };
      });

    return {
      ...u,
      staffProfile,
      clientUsers: userClientLinks,
    };
  }

  const api = {
    user: {
      findUnique: async ({ where }) => {
        let user = null;
        if (where.id) user = users.get(where.id) || null;
        else if (where.email) {
          user = [...users.values()].find((u) => u.email === where.email) || null;
        }
        return attachUserRelations(user);
      },
      findMany: async ({ where = {} } = {}) => {
        return [...users.values()]
          .filter((u) => {
            if (where.role && u.role !== where.role) return false;
            if (where.status && !matchStringFilter(u.status, where.status)) return false;
            if (where.id?.notIn && where.id.notIn.includes(u.id)) return false;
            return true;
          })
          .map((u) => ({ ...u }));
      },
      update: async ({ where, data }) => {
        const current = users.get(where.id);
        if (!current) return null;
        const next = { ...current, ...data, updatedAt: new Date() };
        users.set(where.id, next);
        return { ...next };
      },
    },
    staffProfile: {
      count: async ({ where = {} } = {}) => {
        return (await api.staffProfile.findMany({ where })).length;
      },
      findUnique: async ({ where }) => {
        const sp = staffProfiles.get(where.id);
        if (!sp) return null;
        const u = users.get(sp.userId);
        const activeAssignments = [...clientAssignments.values()]
          .filter((a) => a.staffProfileId === sp.id && a.isActive)
          .map((a) => ({ ...a, client: clients.get(a.clientId) || null }));
        return { ...sp, user: u ? { ...u } : null, clientAssignments: activeAssignments };
      },
      findFirst: async ({ where = {} } = {}) => {
        for (const sp of staffProfiles.values()) {
          if (where.employeeCode && sp.employeeCode !== where.employeeCode) continue;
          if (where.id?.not && sp.id === where.id.not) continue;
          return { ...sp };
        }
        return null;
      },
      findMany: async ({ where = {}, skip = 0, take = 50 } = {}) => {
        const list = [...staffProfiles.values()].filter((sp) => {
          const u = users.get(sp.userId);
          if (!u) return false;
          if (where.user?.role && u.role !== where.user.role) return false;
          if (where.user?.status && u.status !== where.user.status) return false;
          if (where.isAvailable !== undefined && sp.isAvailable !== where.isAvailable) return false;
          if (where.OR) {
            const matched = where.OR.some((c) => {
              if (c.employeeCode?.contains && sp.employeeCode?.toLowerCase().includes(c.employeeCode.contains.toLowerCase())) return true;
              if (c.designation?.contains && sp.designation?.toLowerCase().includes(c.designation.contains.toLowerCase())) return true;
              if (c.department?.contains && sp.department?.toLowerCase().includes(c.department.contains.toLowerCase())) return true;
              if (c.user?.fullName?.contains && u.fullName.toLowerCase().includes(c.user.fullName.contains.toLowerCase())) return true;
              if (c.user?.email?.contains && u.email.toLowerCase().includes(c.user.email.contains.toLowerCase())) return true;
              return false;
            });
            if (!matched) return false;
          }
          return true;
        });
        return list.slice(skip, skip + take).map((sp) => {
          const u = users.get(sp.userId);
          const activeAssignments = [...clientAssignments.values()]
            .filter((a) => a.staffProfileId === sp.id && a.isActive)
            .map((a) => ({ ...a, client: clients.get(a.clientId) || null }));
          return { ...sp, user: { ...u }, clientAssignments: activeAssignments };
        });
      },
      update: async ({ where, data }) => {
        const current = staffProfiles.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date() };
        staffProfiles.set(where.id, next);
        return api.staffProfile.findUnique({ where: { id: where.id } });
      },
    },
    client: {
      count: async ({ where = {} } = {}) => {
        return [...clients.values()].filter((c) => matchClientWhere(c, where)).length;
      },
      groupBy: async ({ where = {} } = {}) => {
        const grouped = new Map();
        for (const c of clients.values()) {
          if (!matchClientWhere(c, where)) continue;
          grouped.set(c.status, (grouped.get(c.status) || 0) + 1);
        }
        return [...grouped.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
      },
      findMany: async ({ where = {}, include, orderBy, skip = 0, take = 20 } = {}) => {
        let rows = [...clients.values()].filter((c) => matchClientWhere(c, where));
        if (orderBy) {
          const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
          const toComparable = (val) => {
            if (val === null || val === undefined) return null;
            if (val instanceof Date) return val.getTime();
            return val;
          };
          rows.sort((a, b) => {
            for (const clause of clauses) {
              const [[field, dir]] = Object.entries(clause);
              const av = toComparable(a[field]);
              const bv = toComparable(b[field]);
              if (av === bv) continue;
              if (av === null) return dir === 'asc' ? -1 : 1;
              if (bv === null) return dir === 'asc' ? 1 : -1;
              if (av < bv) return dir === 'asc' ? -1 : 1;
              if (av > bv) return dir === 'asc' ? 1 : -1;
            }
            return 0;
          });
        }
        return rows.slice(skip, skip + take).map((c) => hydrateClient(c, include));
      },
      findFirst: async ({ where = {} } = {}) => {
        return [...clients.values()].find((c) => matchClientWhere(c, where)) || null;
      },
      findUnique: async ({ where }) => {
        const c = clients.get(where.id);
        return c ? { ...c } : null;
      },
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        clients.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const current = clients.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date() };
        clients.set(where.id, next);
        return { ...next };
      },
    },
    clientUser: {
      findFirst: async ({ where = {} } = {}) => {
        return (
          [...clientUsers.values()].find((cu) => {
            if (where.clientId && cu.clientId !== where.clientId) return false;
            if (where.userId && cu.userId !== where.userId) return false;
            if (where.isActive !== undefined && cu.isActive !== where.isActive) return false;
            if (where.user?.status) {
              const u = users.get(cu.userId);
              if (!u || u.status !== where.user.status) return false;
            }
            return true;
          }) || null
        );
      },
      findUnique: async ({ where }) => {
        let found = null;
        if (where.id) found = clientUsers.get(where.id) || null;
        else if (where.clientId_userId) {
          found =
            [...clientUsers.values()].find(
              (cu) =>
                cu.clientId === where.clientId_userId.clientId && cu.userId === where.clientId_userId.userId
            ) || null;
        }
        if (!found) return null;
        return {
          ...found,
          client: clients.get(found.clientId) || null,
          user: users.get(found.userId) || null,
        };
      },
      findMany: async ({ where = {} } = {}) => {
        return [...clientUsers.values()]
          .filter((cu) => {
            if (where.clientId && cu.clientId !== where.clientId) return false;
            if (where.isActive !== undefined && cu.isActive !== where.isActive) return false;
            return true;
          })
          .map((cu) => ({ ...cu, user: users.get(cu.userId) || null }));
      },
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        clientUsers.set(row.id, row);
        return { ...row, user: users.get(row.userId) || null };
      },
      update: async ({ where, data }) => {
        const current = clientUsers.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date() };
        clientUsers.set(where.id, next);
        return { ...next, user: users.get(next.userId) || null };
      },
      updateMany: async ({ where = {}, data = {} }) => {
        let count = 0;
        for (const [id, cu] of clientUsers.entries()) {
          if (where.clientId && cu.clientId !== where.clientId) continue;
          if (where.id?.not && cu.id === where.id.not) continue;
          if (where.isPrimaryContact !== undefined && cu.isPrimaryContact !== where.isPrimaryContact) continue;
          clientUsers.set(id, { ...cu, ...data, updatedAt: new Date() });
          count++;
        }
        return { count };
      },
      delete: async ({ where }) => {
        const existing = clientUsers.get(where.id);
        clientUsers.delete(where.id);
        return existing;
      },
    },
    clientAssignment: {
      findFirst: async ({ where = {} } = {}) => {
        for (const a of clientAssignments.values()) {
          if (where.clientId && a.clientId !== where.clientId) continue;
          if (where.isActive !== undefined && a.isActive !== where.isActive) continue;
          const sp = staffProfiles.get(a.staffProfileId);
          if (where.staffProfile) {
            if (!sp) continue;
            if (where.staffProfile.userId && sp.userId !== where.staffProfile.userId) continue;
            if (where.staffProfile.user?.status) {
              const u = users.get(sp.userId);
              if (!u || u.status !== where.staffProfile.user.status) continue;
            }
          }
          return { ...a, staffProfile: sp ? { ...sp } : null };
        }
        return null;
      },
      findUnique: async ({ where }) => {
        let found = null;
        if (where.id) found = clientAssignments.get(where.id) || null;
        else if (where.clientId_staffProfileId) {
          found =
            [...clientAssignments.values()].find(
              (a) =>
                a.clientId === where.clientId_staffProfileId.clientId &&
                a.staffProfileId === where.clientId_staffProfileId.staffProfileId
            ) || null;
        }
        if (!found) return null;
        const sp = staffProfiles.get(found.staffProfileId);
        return {
          ...found,
          client: clients.get(found.clientId) || null,
          assignedBy: users.get(found.assignedById) || null,
          staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null,
        };
      },
      findMany: async ({ where = {} } = {}) => {
        return [...clientAssignments.values()]
          .filter((a) => {
            if (where.clientId && a.clientId !== where.clientId) return false;
            if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
            return true;
          })
          .map((a) => {
            const sp = staffProfiles.get(a.staffProfileId);
            return {
              ...a,
              assignedBy: users.get(a.assignedById) || null,
              staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null,
            };
          });
      },
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          unassignedAt: null,
          updatedAt: new Date(),
          ...data,
        };
        clientAssignments.set(row.id, row);
        const sp = staffProfiles.get(row.staffProfileId);
        return {
          ...row,
          assignedBy: users.get(row.assignedById) || null,
          staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null,
        };
      },
      update: async ({ where, data }) => {
        const current = clientAssignments.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date() };
        clientAssignments.set(where.id, next);
        const sp = staffProfiles.get(next.staffProfileId);
        return {
          ...next,
          assignedBy: users.get(next.assignedById) || null,
          staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null,
        };
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        const s = where.id
          ? sessions.get(where.id)
          : [...sessions.values()].find((item) => item.jti === where.jti) || null;
        if (!s) return null;
        return { ...s, user: users.get(s.userId) || null };
      },
      create: async ({ data }) => {
        const row = { id: data.id || crypto.randomUUID(), revokedAt: null, lastUsedAt: null, createdAt: new Date(), ...data };
        sessions.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const current = sessions.get(where.id);
        if (!current) return null;
        const next = { ...current, ...data };
        sessions.set(where.id, next);
        return { ...next };
      },
      updateMany: async ({ where = {}, data = {} }) => {
        let count = 0;
        for (const [id, s] of sessions.entries()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          sessions.set(id, { ...s, ...data });
          count++;
        }
        return { count };
      },
    },
    authRefreshToken: {
      create: async ({ data }) => {
        const row = { id: data.id || crypto.randomUUID(), usedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        refreshTokens.set(row.id, row);
        return { ...row };
      },
      updateMany: async ({ where = {}, data = {} }) => {
        let count = 0;
        for (const [id, rt] of refreshTokens.entries()) {
          if (where.sessionId && rt.sessionId !== where.sessionId) continue;
          if (where.revokedAt === null && rt.revokedAt !== null) continue;
          refreshTokens.set(id, { ...rt, ...data });
          count++;
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        auditLogs.unshift(row);
        return { ...row };
      },
      findMany: async ({ where = {}, take = 25 } = {}) => {
        return auditLogs
          .filter((l) => !where.clientId || l.clientId === where.clientId)
          .slice(0, take)
          .map((l) => ({ ...l, actor: l.actorUserId ? users.get(l.actorUserId) || null : null }));
      },
    },
    $transaction: async (cb) => cb(api),
    _auditLogs: auditLogs,
    _users: users,
  };

  return api;
}

async function createSignedInAgent(app, email, password) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf-token').set('Origin', env.CORS_ORIGIN);
  const csrfToken = csrfRes.body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('Origin', env.CORS_ORIGIN)
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password });
  expect(loginRes.status).toBe(200);
  const csrfCookieHeader = loginRes.headers['set-cookie']?.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
  const nextCsrf = csrfCookieHeader ? csrfCookieHeader.split('=')[1].split(';')[0] : csrfToken;
  return { agent, csrfToken: nextCsrf };
}

describe('Phase 3A Client Management, Staff Assignments & Access Control (In-Memory Prisma)', () => {
  let app;
  let store;
  const ids = {
    adminId: '11111111-1111-4111-8111-111111111101',
    staffOneUserId: '11111111-1111-4111-8111-111111111102',
    staffTwoUserId: '11111111-1111-4111-8111-111111111103',
    suspendedStaffUserId: '11111111-1111-4111-8111-111111111104',
    clientOneUserId: '11111111-1111-4111-8111-111111111105',
    clientTwoUserId: '11111111-1111-4111-8111-111111111106',
    suspendedClientUserId: '11111111-1111-4111-8111-111111111107',
    staffOneProfileId: '22222222-2222-4222-8222-222222222201',
    staffTwoProfileId: '22222222-2222-4222-8222-222222222202',
    suspendedStaffProfileId: '22222222-2222-4222-8222-222222222203',
  };
  const password = 'ValidPassword#2026!';

  beforeEach(async () => {
    loginAccountLimiter.resetAll?.();
    const hash = await bcrypt.hash(password, 4);
    store = buildPhase3AStore({
      users: [
        { id: ids.adminId, email: 'admin@firm.test', fullName: 'CA Admin', phone: null, role: 'ADMIN', status: 'ACTIVE', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.staffOneUserId, email: 'staff1@firm.test', fullName: 'Staff One', phone: null, role: 'STAFF', status: 'ACTIVE', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.staffTwoUserId, email: 'staff2@firm.test', fullName: 'Staff Two', phone: null, role: 'STAFF', status: 'ACTIVE', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.suspendedStaffUserId, email: 'suspendedstaff@firm.test', fullName: 'Suspended Staff', phone: null, role: 'STAFF', status: 'SUSPENDED', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.clientOneUserId, email: 'client1@portal.test', fullName: 'Client User One', phone: null, role: 'CLIENT', status: 'ACTIVE', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.clientTwoUserId, email: 'client2@portal.test', fullName: 'Client User Two', phone: null, role: 'CLIENT', status: 'ACTIVE', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.suspendedClientUserId, email: 'suspendedclient@portal.test', fullName: 'Suspended Client', phone: null, role: 'CLIENT', status: 'SUSPENDED', passwordHash: hash, lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() },
      ],
      staffProfiles: [
        { id: ids.staffOneProfileId, userId: ids.staffOneUserId, employeeCode: 'EMP-001', designation: 'Senior Audit Manager', department: 'Direct Tax', maxActiveFilings: 20, isAvailable: true, joinedAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.staffTwoProfileId, userId: ids.staffTwoUserId, employeeCode: 'EMP-002', designation: 'GST Associate', department: 'Indirect Tax', maxActiveFilings: 15, isAvailable: true, joinedAt: null, createdAt: new Date(), updatedAt: new Date() },
        { id: ids.suspendedStaffProfileId, userId: ids.suspendedStaffUserId, employeeCode: 'EMP-003', designation: 'Article', department: 'Audit', maxActiveFilings: 10, isAvailable: false, joinedAt: null, createdAt: new Date(), updatedAt: new Date() },
      ],
    });

    for (const model of ['user', 'staffProfile', 'client', 'clientUser', 'clientAssignment', 'authSession', 'authRefreshToken', 'auditLog']) {
      for (const [fn, impl] of Object.entries(store[model])) {
        vi.spyOn(prisma[model], fn).mockImplementation(impl);
      }
    }
    vi.spyOn(prisma, '$transaction').mockImplementation(store.$transaction);

    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates validated clients with optional GSTIN, enforces duplicate code/PAN/GSTIN, and records audit logs', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);

    const createBiz = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'cli-apex-01',
        legalName: 'Apex Precision Pvt Ltd',
        entityType: 'PRIVATE_LIMITED',
        pan: 'aabca1234f',
        gstin: '27aabca1234f1z5',
        contactPerson: 'Rohan Mehta',
        primaryEmail: 'accounts@shared-group.example',
        primaryPhone: '+91 9820011223',
        pincode: '400001',
        onboardingDate: '2026-04-01',
        internalSummary: 'Partner-only confidential tax note',
      });
    expect(createBiz.status).toBe(201);
    expect(createBiz.body.data.client.clientCode).toBe('CLI-APEX-01');
    expect(createBiz.body.data.client.pan).toBe('AABCA1234F');
    expect(createBiz.body.data.client.onboardingDate).toBe('2026-04-01');

    // Individual client without GSTIN sharing group contact email/phone
    const createIndiv = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-IND-02',
        legalName: 'Asha Deshmukh',
        entityType: 'INDIVIDUAL',
        primaryEmail: 'accounts@shared-group.example',
        primaryPhone: '+91 9820011223',
      });
    expect(createIndiv.status).toBe(201);
    expect(createIndiv.body.data.client.gstin).toBeNull();

    // Invalid PAN rejected
    const invalidPan = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-BAD-03',
        legalName: 'Invalid Tax ID Corp',
        entityType: 'LLP',
        pan: 'BADPAN',
      });
    expect(invalidPan.status).toBe(400);

    // Duplicate clientCode and PAN rejected with 409
    const dupCode = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-APEX-01',
        legalName: 'Duplicate Code Co',
        entityType: 'LLP',
      });
    expect(dupCode.status).toBe(409);

    const dupPan = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-UNIQ-04',
        legalName: 'Duplicate PAN Co',
        entityType: 'LLP',
        pan: 'AABCA1234F',
      });
    expect(dupPan.status).toBe(409);

    // Pagination + filter
    const page1 = await admin.agent.get('/api/v1/clients?page=1&limit=1&sortBy=clientCode&sortOrder=asc');
    expect(page1.status).toBe(200);
    expect(page1.body.data.clients).toHaveLength(1);
    expect(page1.body.data.pagination.total).toBe(2);
    expect(page1.body.data.pagination.totalPages).toBe(2);
    expect(page1.body.data.counts.ONBOARDING).toBe(2);

    const filtered = await admin.agent.get('/api/v1/clients?entityType=INDIVIDUAL&search=Asha');
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.clients).toHaveLength(1);

    // Onboarding date sorting (nullable dates: desc puts latest non-null first, nulls last; asc puts nulls first, earliest non-null next)
    const createLater = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-LATE-05',
        legalName: 'Later Onboarded Co',
        entityType: 'LLP',
        onboardingDate: '2026-09-15',
      });
    expect(createLater.status).toBe(201);

    const sortOnboardDesc = await admin.agent.get('/api/v1/clients?sortBy=onboardingDate&sortOrder=desc');
    expect(sortOnboardDesc.status).toBe(200);
    expect(sortOnboardDesc.body.data.clients.map((c) => c.clientCode)).toEqual([
      'CLI-LATE-05',
      'CLI-APEX-01',
      'CLI-IND-02',
    ]);

    const sortOnboardAsc = await admin.agent.get('/api/v1/clients?sortBy=onboardingDate&sortOrder=asc');
    expect(sortOnboardAsc.status).toBe(200);
    expect(sortOnboardAsc.body.data.clients.map((c) => c.clientCode)).toEqual([
      'CLI-IND-02',
      'CLI-APEX-01',
      'CLI-LATE-05',
    ]);

    expect(store._auditLogs.some((l) => l.action === 'CLIENT_CREATED')).toBe(true);
  });

  it('enforces client portal account linking, prevents invalid/duplicate links, hides internal remarks, and revokes on unlink', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);
    const clientUser1 = await createSignedInAgent(app, 'client1@portal.test', password);
    const clientUser2 = await createSignedInAgent(app, 'client2@portal.test', password);

    const c1Res = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-001',
        legalName: 'Alpha Holdings Pvt Ltd',
        entityType: 'PRIVATE_LIMITED',
        status: 'ACTIVE',
        internalSummary: 'CONFIDENTIAL_INTERNAL_REMARK',
      });
    const c1Id = c1Res.body.data.client.id;

    const c2Res = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-002',
        legalName: 'Beta Ventures LLP',
        entityType: 'LLP',
        status: 'ACTIVE',
      });
    const c2Id = c2Res.body.data.client.id;

    // Invalid role mapping rejected
    const linkStaffFail = await admin.agent
      .post(`/api/v1/clients/${c1Id}/users`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ userId: ids.staffOneUserId });
    expect(linkStaffFail.status).toBe(400);

    // Suspended client user rejected
    const linkSuspendedFail = await admin.agent
      .post(`/api/v1/clients/${c1Id}/users`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ userId: ids.suspendedClientUserId });
    expect(linkSuspendedFail.status).toBe(409);

    // Valid link for clientUser1 -> c1
    const linkOk = await admin.agent
      .post(`/api/v1/clients/${c1Id}/users`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ userId: ids.clientOneUserId, designation: 'Director', isPrimaryContact: true });
    expect(linkOk.status).toBe(201);
    const mappingId = linkOk.body.data.clientUser.id;

    // Duplicate mapping rejected
    const linkDup = await admin.agent
      .post(`/api/v1/clients/${c1Id}/users`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ userId: ids.clientOneUserId });
    expect(linkDup.status).toBe(409);

    // Client1 views c1 cleanly WITHOUT internalSummary or auditLogs
    const c1View = await clientUser1.agent.get(`/api/v1/clients/${c1Id}`);
    expect(c1View.status).toBe(200);
    expect(c1View.body.data.client.legalName).toBe('Alpha Holdings Pvt Ltd');
    expect(c1View.body.data.client.internalSummary).toBeUndefined();
    expect(c1View.body.data.client.auditLogs).toBeUndefined();
    expect(c1View.body.data.client.assignments).toBeUndefined();

    // Cross-client access denied
    const crossClient1 = await clientUser1.agent.get(`/api/v1/clients/${c2Id}`);
    expect(crossClient1.status).toBe(403);
    const crossClient2 = await clientUser2.agent.get(`/api/v1/clients/${c1Id}`);
    expect(crossClient2.status).toBe(403);

    // Client cannot call assignment or user mapping endpoints
    const forbiddenClientAssign = await clientUser1.agent
      .post(`/api/v1/clients/${c1Id}/assignments`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', clientUser1.csrfToken)
      .send({ staffProfileId: ids.staffOneProfileId });
    expect(forbiddenClientAssign.status).toBe(403);

    // Unlink immediately revokes client access
    const unlinkRes = await admin.agent
      .delete(`/api/v1/clients/${c1Id}/users/${mappingId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken);
    expect(unlinkRes.status).toBe(200);

    const afterUnlink = await clientUser1.agent.get(`/api/v1/clients/${c1Id}`);
    expect(afterUnlink.status).toBe(403);
    expect(store._auditLogs.some((l) => l.action === 'CLIENT_USER_UNLINKED')).toBe(true);
  });

  it('manages staff directory, assignments, reassignment, immediate revocation, inactive clients, and suspended staff', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);
    const staff1 = await createSignedInAgent(app, 'staff1@firm.test', password);
    const staff2 = await createSignedInAgent(app, 'staff2@firm.test', password);

    const cRes = await admin.agent
      .post('/api/v1/clients')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        clientCode: 'CLI-STF-01',
        legalName: 'Orion Manufacturing Co',
        entityType: 'PARTNERSHIP',
        status: 'ACTIVE',
      });
    const clientId = cRes.body.data.client.id;

    // Unassigned staff cannot view client
    const beforeAssign = await staff1.agent.get(`/api/v1/clients/${clientId}`);
    expect(beforeAssign.status).toBe(403);

    // Staff cannot access firm-wide staff directory or other staff profiles
    expect((await staff1.agent.get('/api/v1/staff')).status).toBe(403);
    expect((await staff1.agent.get(`/api/v1/staff/${ids.staffTwoProfileId}`)).status).toBe(403);
    expect((await staff1.agent.get(`/api/v1/staff/${ids.staffOneProfileId}`)).status).toBe(200);

    // Suspended staff cannot be assigned
    const suspendedAssign = await admin.agent
      .post(`/api/v1/clients/${clientId}/assignments`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ staffProfileId: ids.suspendedStaffProfileId, assignmentRole: 'PRIMARY' });
    expect(suspendedAssign.status).toBe(409);

    // Assign staff1
    const assign1 = await admin.agent
      .post(`/api/v1/clients/${clientId}/assignments`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ staffProfileId: ids.staffOneProfileId, assignmentRole: 'PRIMARY' });
    expect(assign1.status).toBe(201);
    const assignmentId = assign1.body.data.assignment.id;

    // Duplicate assignment rejected
    const dupAssign = await admin.agent
      .post(`/api/v1/clients/${clientId}/assignments`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ staffProfileId: ids.staffOneProfileId, assignmentRole: 'REVIEWER' });
    expect(dupAssign.status).toBe(409);

    // Staff1 now views client, cannot edit client or modify assignments
    const staff1View = await staff1.agent.get(`/api/v1/clients/${clientId}`);
    expect(staff1View.status).toBe(200);
    expect(staff1View.body.data.client.myAssignmentRole).toBe('PRIMARY');

    const staffEditBlocked = await staff1.agent
      .patch(`/api/v1/clients/${clientId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({ legalName: 'Tampered Name' });
    expect(staffEditBlocked.status).toBe(403);

    // Staff directory reflects genuine assignedClientsCount = 1 for staff1
    const staffDir = await admin.agent.get('/api/v1/staff?search=EMP-001');
    expect(staffDir.status).toBe(200);
    expect(staffDir.body.data.staff[0].assignedClientsCount).toBe(1);

    // Atomic reassignment from staff1 -> staff2
    const reassign = await admin.agent
      .patch(`/api/v1/clients/${clientId}/assignments/${assignmentId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ reassignToStaffProfileId: ids.staffTwoProfileId, assignmentRole: 'PRIMARY' });
    expect(reassign.status).toBe(200);
    const newAssignmentId = reassign.body.data.assignment.id;

    // Staff1 immediately revoked, Staff2 immediately allowed
    expect((await staff1.agent.get(`/api/v1/clients/${clientId}`)).status).toBe(403);
    expect((await staff2.agent.get(`/api/v1/clients/${clientId}`)).status).toBe(200);

    // Removing assignment revokes Staff2 immediately
    const removeRes = await admin.agent
      .delete(`/api/v1/clients/${clientId}/assignments/${newAssignmentId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken);
    expect(removeRes.status).toBe(200);
    expect((await staff2.agent.get(`/api/v1/clients/${clientId}`)).status).toBe(403);

    // Assign Staff2 again, then test INACTIVE client status restriction & suspended staff restriction
    const reassignAgain = await admin.agent
      .post(`/api/v1/clients/${clientId}/assignments`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ staffProfileId: ids.staffTwoProfileId, assignmentRole: 'REVIEWER' });
    expect(reassignAgain.status).toBe(201);

    const statusInactive = await admin.agent
      .patch(`/api/v1/clients/${clientId}/status`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'INACTIVE', reason: 'Engagement closed' });
    expect(statusInactive.status).toBe(200);

    // Inactive client blocks staff access
    expect((await staff2.agent.get(`/api/v1/clients/${clientId}`)).status).toBe(403);

    // Suspended staff user blocked cleanly by requireAuth (403 ACCOUNT_INACTIVE when active status is lost)
    store._users.get(ids.staffTwoUserId).status = 'SUSPENDED';
    const suspendedRes = await staff2.agent.get('/api/v1/clients');
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.error.code).toBe('ACCOUNT_INACTIVE');

    expect(store._auditLogs.some((l) => l.action === 'CLIENT_ASSIGNMENT_REASSIGNED')).toBe(true);
    expect(store._auditLogs.some((l) => l.action === 'CLIENT_STATUS_CHANGED')).toBe(true);
  });
});
