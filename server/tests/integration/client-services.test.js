import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';
import { loginAccountLimiter } from '../../src/middleware/rateLimit.middleware.js';

function createDuplicateError(targetField) {
  const err = new Error(`Unique constraint failed on ${targetField}`);
  err.code = 'P2002';
  err.meta = { target: [targetField] };
  return err;
}

function buildPhase3BBatch2Store(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map(seedData.clients.map((c) => [c.id, { ...c }]));
  const clientUsers = new Map(seedData.clientUsers.map((cu) => [cu.id, { ...cu }]));
  const clientAssignments = new Map(seedData.clientAssignments.map((ca) => [ca.id, { ...ca }]));
  const services = new Map(seedData.services.map((s) => [s.id, { ...s }]));
  const checklistTemplates = new Map(seedData.checklistTemplates.map((t) => [t.id, { ...t }]));
  const clientServices = new Map();
  const recurrenceRules = new Map();
  const filings = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];
  let seq = 0;

  function matchString(val, filter) {
    if (filter === undefined) return true;
    if (typeof filter === 'string') return val === filter;
    if (filter?.contains) return typeof val === 'string' && val.toLowerCase().includes(filter.contains.toLowerCase());
    if (filter?.not !== undefined) return val !== filter.not;
    return true;
  }

  function matchEnrollmentWhere(cs, where = {}) {
    if (where.id && cs.id !== where.id) return false;
    if (where.clientId && cs.clientId !== where.clientId) return false;
    if (where.serviceId && cs.serviceId !== where.serviceId) return false;
    if (where.status && cs.status !== where.status) return false;

    const client = clients.get(cs.clientId);
    const service = services.get(cs.serviceId);
    const tpl = cs.checklistTemplateId ? checklistTemplates.get(cs.checklistTemplateId) : null;
    const rule = [...recurrenceRules.values()].find((r) => r.clientServiceId === cs.id) || null;

    if (where.client) {
      if (where.client.status && !matchString(client?.status, where.client.status)) return false;
      if (where.client.clientCode && !matchString(client?.clientCode, where.client.clientCode)) return false;
      if (where.client.legalName && !matchString(client?.legalName, where.client.legalName)) return false;
      if (where.client.assignments?.some) {
        const some = where.client.assignments.some;
        const ok = [...clientAssignments.values()].some((a) => {
          if (a.clientId !== cs.clientId) return false;
          if (some.isActive !== undefined && a.isActive !== some.isActive) return false;
          const sp = staffProfiles.get(a.staffProfileId);
          if (!sp) return false;
          if (some.staffProfile?.userId && sp.userId !== some.staffProfile.userId) return false;
          const u = users.get(sp.userId);
          if (some.staffProfile?.user?.status && u?.status !== some.staffProfile.user.status) return false;
          return true;
        });
        if (!ok) return false;
      }
    }

    if (where.service) {
      if (where.service.code && !matchString(service?.code, where.service.code)) return false;
      if (where.service.name && !matchString(service?.name, where.service.name)) return false;
      if (where.service.defaultFrequency && service?.defaultFrequency !== where.service.defaultFrequency) return false;
    }

    if (where.checklistTemplate?.is) {
      if (!tpl || !matchString(tpl.name, where.checklistTemplate.is.name)) return false;
    }

    if (where.recurrenceRule) {
      if (where.recurrenceRule.is === null && rule !== null) return false;
      if (where.recurrenceRule.is && where.recurrenceRule.is !== null) {
        if (!rule) return false;
        if (where.recurrenceRule.is.frequency && rule.frequency !== where.recurrenceRule.is.frequency) return false;
      }
    }

    if (where.AND) {
      for (const c of where.AND) {
        if (!matchEnrollmentWhere(cs, c)) return false;
      }
    }
    if (where.OR) {
      const any = where.OR.some((c) => matchEnrollmentWhere(cs, c));
      if (!any) return false;
    }
    return true;
  }

  function hydrateEnrollment(cs, include) {
    if (!cs) return null;
    const out = { ...cs };
    if (include?.client) out.client = clients.get(cs.clientId) ? { ...clients.get(cs.clientId) } : null;
    if (include?.service) out.service = services.get(cs.serviceId) ? { ...services.get(cs.serviceId) } : null;
    if (include?.checklistTemplate) {
      out.checklistTemplate = cs.checklistTemplateId
        ? { ...(checklistTemplates.get(cs.checklistTemplateId) || null) }
        : null;
    }
    if (include?.recurrenceRule) {
      const rule = [...recurrenceRules.values()].find((r) => r.clientServiceId === cs.id) || null;
      out.recurrenceRule = rule ? { ...rule } : null;
    }
    if (include?._count) {
      out._count = {
        filings: [...filings.values()].filter((f) => f.clientServiceId === cs.id).length,
      };
    }
    return out;
  }

  const api = {
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) ? { ...users.get(where.id) } : null;
        if (where.email) return [...users.values()].find((u) => u.email === where.email) || null;
        return null;
      },
      update: async ({ where, data }) => {
        const next = { ...users.get(where.id), ...data, updatedAt: new Date() };
        users.set(where.id, next);
        return { ...next };
      },
    },
    staffProfile: {
      findUnique: async ({ where }) => staffProfiles.get(where.id) || null,
    },
    client: {
      findUnique: async ({ where }) => (clients.get(where.id) ? { ...clients.get(where.id) } : null),
    },
    clientAssignment: {
      findFirst: async ({ where = {}, include } = {}) => {
        const found = [...clientAssignments.values()].find((a) => {
          if (where.clientId && a.clientId !== where.clientId) return false;
          if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
          const sp = staffProfiles.get(a.staffProfileId);
          if (where.staffProfile?.userId && sp?.userId !== where.staffProfile.userId) return false;
          if (where.staffProfile?.user?.status && users.get(sp?.userId)?.status !== where.staffProfile.user.status) {
            return false;
          }
          return true;
        });
        if (!found) return null;
        return { ...found, ...(include?.staffProfile ? { staffProfile: staffProfiles.get(found.staffProfileId) } : {}) };
      },
    },
    clientUser: {
      findFirst: async ({ where = {} } = {}) => {
        return (
          [...clientUsers.values()].find((cu) => {
            if (where.clientId && cu.clientId !== where.clientId) return false;
            if (where.userId && cu.userId !== where.userId) return false;
            if (where.isActive !== undefined && cu.isActive !== where.isActive) return false;
            if (where.user?.status && users.get(cu.userId)?.status !== where.user.status) return false;
            return true;
          }) || null
        );
      },
    },
    service: {
      findUnique: async ({ where }) => {
        const svc = where.id ? services.get(where.id) : [...services.values()].find((s) => s.code === where.code);
        return svc ? { ...svc } : null;
      },
      update: async ({ where, data }) => {
        const next = { ...services.get(where.id), ...data, updatedAt: new Date() };
        services.set(where.id, next);
        return { ...next };
      },
    },
    checklistTemplate: {
      findUnique: async ({ where }) => (checklistTemplates.get(where.id) ? { ...checklistTemplates.get(where.id) } : null),
      findFirst: async ({ where = {} } = {}) => {
        return (
          [...checklistTemplates.values()].find((t) => {
            if (where.serviceId !== undefined && t.serviceId !== where.serviceId) return false;
            if (where.isDefaultForService !== undefined && t.isDefaultForService !== where.isDefaultForService) return false;
            if (where.isActive !== undefined && t.isActive !== where.isActive) return false;
            return true;
          }) || null
        );
      },
      update: async ({ where, data }) => {
        const next = { ...checklistTemplates.get(where.id), ...data, updatedAt: new Date() };
        checklistTemplates.set(where.id, next);
        return { ...next };
      },
      updateMany: async ({ where = {}, data = {} }) => {
        let count = 0;
        for (const [id, t] of checklistTemplates.entries()) {
          if (where.serviceId && t.serviceId !== where.serviceId) continue;
          if (where.id?.not && t.id === where.id.not) continue;
          if (where.isDefaultForService !== undefined && t.isDefaultForService !== where.isDefaultForService) continue;
          checklistTemplates.set(id, { ...t, ...data });
          count++;
        }
        return { count };
      },
    },
    clientService: {
      count: async ({ where = {} } = {}) => [...clientServices.values()].filter((cs) => matchEnrollmentWhere(cs, where)).length,
      groupBy: async ({ where = {} } = {}) => {
        const map = new Map();
        for (const cs of clientServices.values()) {
          if (!matchEnrollmentWhere(cs, where)) continue;
          map.set(cs.status, (map.get(cs.status) || 0) + 1);
        }
        return [...map.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
      },
      findMany: async ({ where = {}, include, skip = 0, take = 15 } = {}) => {
        const rows = [...clientServices.values()].filter((cs) => matchEnrollmentWhere(cs, where));
        return rows.slice(skip, skip + take).map((cs) => hydrateEnrollment(cs, include));
      },
      findFirst: async ({ where = {} } = {}) => {
        return [...clientServices.values()].find((cs) => matchEnrollmentWhere(cs, where)) || null;
      },
      findUnique: async ({ where, include }) => {
        const cs = clientServices.get(where.id) || null;
        return hydrateEnrollment(cs, include);
      },
      create: async ({ data, include }) => {
        const dup = [...clientServices.values()].some(
          (cs) => cs.clientId === data.clientId && cs.serviceId === data.serviceId
        );
        if (dup) throw createDuplicateError('clientId_serviceId');
        const id = data.id || crypto.randomUUID();
        const now = new Date(Date.now() + ++seq);
        const { recurrenceRule: rrCreate, ...scalar } = data;
        const row = {
          id,
          checklistTemplateId: null,
          status: 'ACTIVE',
          isActive: true,
          endDate: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
          ...scalar,
        };
        clientServices.set(id, row);
        if (rrCreate?.create) {
          const rrId = crypto.randomUUID();
          recurrenceRules.set(rrId, {
            id: rrId,
            clientServiceId: id,
            generationDayOfMonth: 1,
            internalDueDayOffset: 10,
            statutoryDueDayOffset: 20,
            isActive: true,
            lastGeneratedPeriodKey: null,
            lastRunAt: null,
            createdAt: now,
            updatedAt: now,
            ...rrCreate.create,
          });
        }
        return hydrateEnrollment(row, include);
      },
      update: async ({ where, data, include }) => {
        const next = { ...clientServices.get(where.id), ...data, updatedAt: new Date(Date.now() + ++seq) };
        clientServices.set(where.id, next);
        return hydrateEnrollment(next, include);
      },
    },
    recurrenceRule: {
      findUnique: async ({ where }) => {
        if (where.id) return recurrenceRules.get(where.id) || null;
        if (where.clientServiceId) {
          return [...recurrenceRules.values()].find((r) => r.clientServiceId === where.clientServiceId) || null;
        }
        return null;
      },
      create: async ({ data }) => {
        const rrId = crypto.randomUUID();
        const row = {
          id: rrId,
          lastGeneratedPeriodKey: null,
          lastRunAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        recurrenceRules.set(rrId, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const next = { ...recurrenceRules.get(where.id), ...data, updatedAt: new Date() };
        recurrenceRules.set(where.id, next);
        return { ...next };
      },
      delete: async ({ where }) => {
        recurrenceRules.delete(where.id);
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        const s = where.id
          ? sessions.get(where.id)
          : [...sessions.values()].find((item) => item.jti === where.jti) || null;
        return s ? { ...s, user: users.get(s.userId) || null } : null;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), revokedAt: null, lastUsedAt: null, createdAt: new Date(), ...data };
        sessions.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const next = { ...sessions.get(where.id), ...data };
        sessions.set(where.id, next);
        return { ...next };
      },
    },
    authRefreshToken: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), usedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        refreshTokens.set(row.id, row);
        return { ...row };
      },
      updateMany: async () => ({ count: 0 }),
    },
    auditLog: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        auditLogs.unshift(row);
        return { ...row };
      },
    },
    $queryRaw: async (strings, paramId) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings || '');
      if (sql.includes('FROM clients')) return clients.get(paramId) ? [{ ...clients.get(paramId) }] : [];
      if (sql.includes('FROM services')) return services.get(paramId) ? [{ ...services.get(paramId) }] : [];
      if (sql.includes('FROM checklist_templates')) {
        return checklistTemplates.get(paramId) ? [{ ...checklistTemplates.get(paramId) }] : [];
      }
      if (sql.includes('FROM client_services')) {
        return clientServices.get(paramId) ? [{ ...clientServices.get(paramId) }] : [];
      }
      return [];
    },
    $transaction: async (cb) => cb(api),
    _clientAssignments: clientAssignments,
    _clientUsers: clientUsers,
    _services: services,
    _checklistTemplates: checklistTemplates,
    _recurrenceRules: recurrenceRules,
    _filings: filings,
    _auditLogs: auditLogs,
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
  const csrfCookie = loginRes.headers['set-cookie']?.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
  const nextCsrf = csrfCookie ? csrfCookie.split('=')[1].split(';')[0] : csrfToken;
  return { agent, csrfToken: nextCsrf };
}

describe('Phase 3B Batch 2 — Client-Service Enrollment Integration Tests (In-Memory Prisma)', () => {
  let app;
  let store;
  const password = 'ValidPassword#2026!';
  const ids = {
    adminId: '11111111-1111-4111-8111-111111111101',
    staffId: '11111111-1111-4111-8111-111111111102',
    clientOneUserId: '11111111-1111-4111-8111-111111111103',
    clientTwoUserId: '11111111-1111-4111-8111-111111111104',
    staffProfileId: '22222222-2222-4222-8222-222222222201',
    activeClientId: '33333333-3333-4333-8333-333333333301',
    unassignedClientId: '33333333-3333-4333-8333-333333333302',
    inactiveClientId: '33333333-3333-4333-8333-333333333303',
    gstServiceId: '44444444-4444-4444-8444-444444444401',
    oneTimeServiceId: '44444444-4444-4444-8444-444444444402',
    inactiveServiceId: '44444444-4444-4444-8444-444444444403',
    gstDefaultTplId: '55555555-5555-4555-8555-555555555501',
    gstAltTplId: '55555555-5555-4555-8555-555555555502',
    genericTplId: '55555555-5555-4555-8555-555555555503',
    unrelatedTplId: '55555555-5555-4555-8555-555555555504',
    inactiveTplId: '55555555-5555-4555-8555-555555555505',
  };

  beforeEach(async () => {
    loginAccountLimiter.resetAll?.();
    const passwordHash = await bcrypt.hash(password, 4);
    store = buildPhase3BBatch2Store({
      users: [
        { id: ids.adminId, fullName: 'Partner Admin', email: 'admin@firm.test', passwordHash, role: 'ADMIN', status: 'ACTIVE', lastLoginAt: null },
        { id: ids.staffId, fullName: 'Audit Staff', email: 'staff@firm.test', passwordHash, role: 'STAFF', status: 'ACTIVE', lastLoginAt: null },
        { id: ids.clientOneUserId, fullName: 'Client One', email: 'client1@corp.test', passwordHash, role: 'CLIENT', status: 'ACTIVE', lastLoginAt: null },
        { id: ids.clientTwoUserId, fullName: 'Client Two', email: 'client2@corp.test', passwordHash, role: 'CLIENT', status: 'ACTIVE', lastLoginAt: null },
      ],
      staffProfiles: [
        { id: ids.staffProfileId, userId: ids.staffId, employeeCode: 'EMP01', designation: 'Senior', department: 'GST', isAvailable: true },
      ],
      clients: [
        { id: ids.activeClientId, clientCode: 'CLI-ACT', legalName: 'Active Manufacturing LLP', entityType: 'LLP', status: 'ACTIVE' },
        { id: ids.unassignedClientId, clientCode: 'CLI-UNA', legalName: 'Unassigned Retail Pvt Ltd', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
        { id: ids.inactiveClientId, clientCode: 'CLI-INA', legalName: 'Archived Old Co', entityType: 'PROPRIETORSHIP', status: 'INACTIVE' },
      ],
      clientAssignments: [
        { id: 'assign-1', clientId: ids.activeClientId, staffProfileId: ids.staffProfileId, assignmentRole: 'PRIMARY', isActive: true },
      ],
      clientUsers: [
        { id: 'cu-1', clientId: ids.activeClientId, userId: ids.clientOneUserId, isPrimaryContact: true, isActive: true },
        { id: 'cu-2', clientId: ids.unassignedClientId, userId: ids.clientTwoUserId, isPrimaryContact: true, isActive: true },
      ],
      services: [
        { id: ids.gstServiceId, code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
        { id: ids.oneTimeServiceId, code: 'GST_REG', name: 'New GST Registration', category: 'GST', defaultFrequency: 'ONE_TIME', requiresReceiptFile: false, isActive: true },
        { id: ids.inactiveServiceId, code: 'OLD_SVC', name: 'Legacy Service', category: 'OTHER', defaultFrequency: 'ANNUAL', requiresReceiptFile: true, isActive: false },
      ],
      checklistTemplates: [
        { id: ids.gstDefaultTplId, serviceId: ids.gstServiceId, name: 'GSTR-3B Default Pack', isDefaultForService: true, isActive: true },
        { id: ids.gstAltTplId, serviceId: ids.gstServiceId, name: 'GSTR-3B E-Commerce Pack', isDefaultForService: false, isActive: true },
        { id: ids.genericTplId, serviceId: null, name: 'Generic Mandate Pack', isDefaultForService: false, isActive: true },
        { id: ids.unrelatedTplId, serviceId: ids.oneTimeServiceId, name: 'Registration Docs', isDefaultForService: true, isActive: true },
        { id: ids.inactiveTplId, serviceId: ids.gstServiceId, name: 'Deprecated GST Pack', isDefaultForService: false, isActive: false },
      ],
    });

    for (const model of [
      'user',
      'staffProfile',
      'client',
      'clientAssignment',
      'clientUser',
      'service',
      'checklistTemplate',
      'clientService',
      'recurrenceRule',
      'authSession',
      'authRefreshToken',
      'auditLog',
    ]) {
      for (const [fn, impl] of Object.entries(store[model])) {
        vi.spyOn(prisma[model], fn).mockImplementation(impl);
      }
    }
    vi.spyOn(prisma, '$queryRaw').mockImplementation(store.$queryRaw);
    vi.spyOn(prisma, '$transaction').mockImplementation(store.$transaction);

    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces eligibility, default checklist auto-selection, alternative/generic selection, and blocks duplicates', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);

    // Reject inactive client & inactive service
    const inactClient = await admin.agent
      .post(`/api/v1/clients/${ids.inactiveClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.gstServiceId, startDate: '2026-12-01' });
    expect(inactClient.status).toBe(409);
    expect(inactClient.body.error.code).toBe('CLIENT_INACTIVE');

    const inactSvc = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.inactiveServiceId, startDate: '2026-12-01' });
    expect(inactSvc.status).toBe(409);
    expect(inactSvc.body.error.code).toBe('SERVICE_INACTIVE');

    // Reject cross-service and inactive checklist templates
    const wrongTpl = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.gstServiceId, checklistTemplateId: ids.unrelatedTplId, startDate: '2026-12-01' });
    expect(wrongTpl.status).toBe(400);
    expect(wrongTpl.body.error.code).toBe('INVALID_CHECKLIST_FOR_SERVICE');

    const inactTpl = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.gstServiceId, checklistTemplateId: ids.inactiveTplId, startDate: '2026-12-01' });
    expect(inactTpl.status).toBe(409);
    expect(inactTpl.body.error.code).toBe('CHECKLIST_INACTIVE');

    // Auto-suggest active default checklist when checklistTemplateId is omitted
    const enrollGst = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.gstServiceId, startDate: '2026-12-01', notes: 'Primary GST mandate' });
    expect(enrollGst.status).toBe(201);
    expect(enrollGst.body.data.enrollment.checklistTemplateId).toBe(ids.gstDefaultTplId);
    expect(enrollGst.body.data.enrollment.recurrenceRule.frequency).toBe('MONTHLY');

    // Duplicate enrollment rejected cleanly
    const dupEnroll = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.gstServiceId, startDate: '2026-12-05' });
    expect(dupEnroll.status).toBe(409);
    expect(dupEnroll.body.error.code).toBe('DUPLICATE_CLIENT_SERVICE');

    // ONE_TIME service without RecurrenceRule + explicit null checklist
    const enrollOneTime = await admin.agent
      .post(`/api/v1/clients/${ids.activeClientId}/services`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ serviceId: ids.oneTimeServiceId, checklistTemplateId: null, startDate: '2026-12-01' });
    expect(enrollOneTime.status).toBe(201);
    expect(enrollOneTime.body.data.enrollment.checklistTemplateId).toBeNull();
    expect(enrollOneTime.body.data.enrollment.recurrenceRule).toBeNull();

    // Changing service default checklist does NOT alter existing enrollment selection
    store._checklistTemplates.get(ids.gstDefaultTplId).isDefaultForService = false;
    store._checklistTemplates.get(ids.gstAltTplId).isDefaultForService = true;
    const fetchedAfter = await admin.agent.get(`/api/v1/client-services/${enrollGst.body.data.enrollment.id}`);
    expect(fetchedAfter.body.data.enrollment.checklistTemplateId).toBe(ids.gstDefaultTplId);
  });

  it('manages pause/resume/discontinue/reactivation, preserves lastGeneratedPeriodKey & filings, and revalidates inactive checklists', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);

    const created = (
      await admin.agent
        .post(`/api/v1/clients/${ids.activeClientId}/services`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({ serviceId: ids.gstServiceId, checklistTemplateId: ids.gstDefaultTplId, startDate: '2026-12-01' })
    ).body.data.enrollment;

    // Simulate historical filing & recurrence run metadata
    const rule = [...store._recurrenceRules.values()].find((r) => r.clientServiceId === created.id);
    rule.lastGeneratedPeriodKey = '2026-12';
    rule.lastRunAt = new Date('2026-12-01T01:00:00.000Z');
    store._filings.set('f-1', { id: 'f-1', clientServiceId: created.id });

    // Edit recurrence preserves lastGeneratedPeriodKey & lastRunAt
    const editRes = await admin.agent
      .patch(`/api/v1/client-services/${created.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        checklistTemplateId: ids.genericTplId,
        recurrence: {
          frequency: 'QUARTERLY',
          generationDayOfMonth: 3,
          internalDueDayOffset: 12,
          statutoryDueDayOffset: 22,
          isActive: true,
        },
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.enrollment.recurrenceRule.lastGeneratedPeriodKey).toBe('2026-12');
    expect(editRes.body.data.enrollment.filingsCount).toBe(1);

    // Pause -> disables recurrenceRule
    const pauseRes = await admin.agent
      .patch(`/api/v1/client-services/${created.id}/status`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'PAUSED', reason: 'Temporary hold' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.enrollment.isActive).toBe(false);
    expect(pauseRes.body.data.enrollment.recurrenceRule.isActive).toBe(false);

    // Cannot enable recurrence directly while PAUSED
    const badResumeRule = await admin.agent
      .patch(`/api/v1/client-services/${created.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        recurrence: { frequency: 'QUARTERLY', generationDayOfMonth: 3, internalDueDayOffset: 12, statutoryDueDayOffset: 22, isActive: true },
      });
    expect(badResumeRule.status).toBe(409);

    // Discontinue -> cannot edit directly; preserves historical filings
    const discRes = await admin.agent
      .patch(`/api/v1/client-services/${created.id}/status`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'DISCONTINUED', endDate: '2026-12-10' });
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.enrollment.filingsCount).toBe(1);

    const editDisc = await admin.agent
      .patch(`/api/v1/client-services/${created.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ notes: 'Should fail' });
    expect(editDisc.status).toBe(409);
    expect(editDisc.body.error.code).toBe('ENROLLMENT_DISCONTINUED');

    // Deactivate generic checklist while discontinued -> historical enrollment keeps ref, reactivation blocks unless replaced
    store._checklistTemplates.get(ids.genericTplId).isActive = false;
    const blockedReactivate = await admin.agent
      .patch(`/api/v1/client-services/${created.id}/status`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'ACTIVE' });
    expect(blockedReactivate.status).toBe(409);
    expect(blockedReactivate.body.error.code).toBe('CHECKLIST_INACTIVE');

    // Explicit reactivation with eligible checklist reuses same enrollment record & clears past endDate
    const reactivated = await admin.agent
      .patch(`/api/v1/client-services/${created.id}/status`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'ACTIVE', checklistTemplateId: ids.gstAltTplId });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.enrollment.id).toBe(created.id);
    expect(reactivated.body.data.enrollment.endDate).toBeNull();
    expect(reactivated.body.data.enrollment.recurrenceRule.isActive).toBe(true);
    expect(reactivated.body.data.enrollment.filingsCount).toBe(1);
  });

  it('enforces STAFF and CLIENT RBAC, DTO redaction, cross-client blocks, and immediate access revocation', async () => {
    const admin = await createSignedInAgent(app, 'admin@firm.test', password);
    const staff = await createSignedInAgent(app, 'staff@firm.test', password);
    const clientOne = await createSignedInAgent(app, 'client1@corp.test', password);
    const clientTwo = await createSignedInAgent(app, 'client2@corp.test', password);

    const e1 = (
      await admin.agent
        .post(`/api/v1/clients/${ids.activeClientId}/services`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({ serviceId: ids.gstServiceId, startDate: '2026-12-01', notes: 'Secret CA internal note' })
    ).body.data.enrollment;

    const e2 = (
      await admin.agent
        .post(`/api/v1/clients/${ids.unassignedClientId}/services`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({ serviceId: ids.gstServiceId, startDate: '2026-12-01' })
    ).body.data.enrollment;

    // Staff: reads assigned client & service-wise assigned subset; blocked on unassigned & mutations
    expect((await staff.agent.get(`/api/v1/clients/${ids.activeClientId}/services`)).status).toBe(200);
    expect((await staff.agent.get(`/api/v1/clients/${ids.unassignedClientId}/services`)).status).toBe(403);
    expect((await staff.agent.get(`/api/v1/client-services/${e2.id}`)).status).toBe(403);

    const staffSvcList = await staff.agent.get(`/api/v1/services/${ids.gstServiceId}/enrollments`);
    expect(staffSvcList.status).toBe(200);
    expect(staffSvcList.body.data.enrollments.map((x) => x.id)).toEqual([e1.id]);

    expect(
      (
        await staff.agent
          .post(`/api/v1/clients/${ids.activeClientId}/services`)
          .set('Origin', env.CORS_ORIGIN)
          .set('X-CSRF-Token', staff.csrfToken)
          .send({ serviceId: ids.oneTimeServiceId, startDate: '2026-12-01' })
      ).status
    ).toBe(403);

    // Client: reads redacted own client DTO; blocked on global list, mutations, and other client
    const c1List = await clientOne.agent.get(`/api/v1/clients/${ids.activeClientId}/services`);
    expect(c1List.status).toBe(200);
    const c1Item = c1List.body.data.enrollments[0];
    expect(c1Item.notes).toBeUndefined();
    expect(c1Item.checklistTemplateId).toBeUndefined();
    expect(c1Item.checklistTemplate).toBeUndefined();
    expect(c1Item.recurrenceRule).toBeUndefined();
    expect(c1Item.recurrence).toEqual({ frequency: 'MONTHLY', isActive: true });

    expect((await clientOne.agent.get('/api/v1/client-services')).status).toBe(403);
    expect((await clientOne.agent.get(`/api/v1/services/${ids.gstServiceId}/enrollments`)).status).toBe(403);
    expect((await clientTwo.agent.get(`/api/v1/clients/${ids.activeClientId}/services`)).status).toBe(403);
    expect((await clientTwo.agent.get(`/api/v1/client-services/${e1.id}`)).status).toBe(403);

    // Immediate revocation when Staff assignment or ClientUser mapping is removed
    store._clientAssignments.get('assign-1').isActive = false;
    expect((await staff.agent.get(`/api/v1/clients/${ids.activeClientId}/services`)).status).toBe(403);
    expect((await staff.agent.get(`/api/v1/client-services/${e1.id}`)).status).toBe(403);

    store._clientUsers.get('cu-1').isActive = false;
    expect((await clientOne.agent.get(`/api/v1/clients/${ids.activeClientId}/services`)).status).toBe(403);
    expect((await clientOne.agent.get(`/api/v1/client-services/${e1.id}`)).status).toBe(403);
  });
});
