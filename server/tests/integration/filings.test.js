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

function matchString(val, filter) {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return val === filter;
  if (filter?.contains) return typeof val === 'string' && val.toLowerCase().includes(filter.contains.toLowerCase());
  if (filter?.not !== undefined) return val !== filter.not;
  return true;
}

function buildPhase3BBatch3Store(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map(seedData.clients.map((c) => [c.id, { ...c }]));
  const clientUsers = new Map(seedData.clientUsers.map((cu) => [cu.id, { ...cu }]));
  const clientAssignments = new Map(seedData.clientAssignments.map((ca) => [ca.id, { ...ca }]));
  const services = new Map(seedData.services.map((s) => [s.id, { ...s }]));
  const checklistTemplates = new Map(seedData.checklistTemplates.map((t) => [t.id, { ...t }]));
  const clientServices = new Map(seedData.clientServices.map((cs) => [cs.id, { ...cs }]));
  const recurrenceRules = new Map(seedData.recurrenceRules.map((r) => [r.id, { ...r }]));
  const filings = new Map();
  const filingStatusHistory = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];
  let seq = 0;

  function matchFilingWhere(f, where = {}) {
    if (where.id && f.id !== where.id) return false;
    if (where.clientId && f.clientId !== where.clientId) return false;
    if (where.serviceId && f.serviceId !== where.serviceId) return false;
    if (where.clientServiceId && f.clientServiceId !== where.clientServiceId) return false;
    if (where.assignedStaffId && f.assignedStaffId !== where.assignedStaffId) return false;
    if (where.reviewerAdminId && f.reviewerAdminId !== where.reviewerAdminId) return false;
    if (where.financialYear && f.financialYear !== where.financialYear) return false;

    if (where.status) {
      if (typeof where.status === 'string' && f.status !== where.status) return false;
      if (where.status?.notIn && where.status.notIn.includes(f.status)) return false;
    }
    if (where.priority && f.priority !== where.priority) return false;

    if (where.statutoryDueDate) {
      const sd = new Date(f.statutoryDueDate).getTime();
      if (where.statutoryDueDate.lt && !(sd < where.statutoryDueDate.lt.getTime())) return false;
      if (where.statutoryDueDate.gte && !(sd >= where.statutoryDueDate.gte.getTime())) return false;
    }

    if (where.filingPeriodKey && !matchString(f.filingPeriodKey, where.filingPeriodKey)) return false;
    if (where.periodLabel && !matchString(f.periodLabel, where.periodLabel)) return false;

    const client = clients.get(f.clientId);
    const service = services.get(f.serviceId);
    const tpl = f.checklistTemplateId ? checklistTemplates.get(f.checklistTemplateId) : null;

    if (where.client) {
      if (where.client.status && !matchString(client?.status, where.client.status)) return false;
      if (where.client.clientCode && !matchString(client?.clientCode, where.client.clientCode)) return false;
      if (where.client.legalName && !matchString(client?.legalName, where.client.legalName)) return false;
      if (where.client.assignments?.some) {
        const some = where.client.assignments.some;
        const ok = [...clientAssignments.values()].some((a) => {
          if (a.clientId !== f.clientId) return false;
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
      if (where.client.clientUsers?.some) {
        const some = where.client.clientUsers.some;
        const ok = [...clientUsers.values()].some((cu) => {
          if (cu.clientId !== f.clientId) return false;
          if (some.userId && cu.userId !== some.userId) return false;
          if (some.isActive !== undefined && cu.isActive !== some.isActive) return false;
          if (some.user?.status && users.get(cu.userId)?.status !== some.user.status) return false;
          return true;
        });
        if (!ok) return false;
      }
    }

    if (where.service) {
      if (where.service.code && !matchString(service?.code, where.service.code)) return false;
      if (where.service.name && !matchString(service?.name, where.service.name)) return false;
    }

    if (where.checklistTemplate?.is) {
      if (!tpl || !matchString(tpl.name, where.checklistTemplate.is.name)) return false;
    }

    if (where.AND) {
      for (const c of where.AND) {
        if (!matchFilingWhere(f, c)) return false;
      }
    }
    if (where.OR) {
      if (!where.OR.some((c) => matchFilingWhere(f, c))) return false;
    }
    return true;
  }

  function hydrateFiling(f, include) {
    if (!f) return null;
    const out = { ...f };
    if (include?.client) out.client = clients.get(f.clientId) ? { ...clients.get(f.clientId) } : null;
    if (include?.service) out.service = services.get(f.serviceId) ? { ...services.get(f.serviceId) } : null;
    if (include?.checklistTemplate) {
      out.checklistTemplate = f.checklistTemplateId ? { ...(checklistTemplates.get(f.checklistTemplateId) || null) } : null;
    }
    if (include?.assignedStaff) {
      const sp = f.assignedStaffId ? staffProfiles.get(f.assignedStaffId) : null;
      out.assignedStaff = sp ? { ...sp, user: users.get(sp.userId) ? { ...users.get(sp.userId) } : null } : null;
    }
    if (include?.reviewerAdmin) {
      out.reviewerAdmin = f.reviewerAdminId ? { ...(users.get(f.reviewerAdminId) || null) } : null;
    }
    if (include?.createdBy) {
      out.createdBy = f.createdById ? { ...(users.get(f.createdById) || null) } : null;
    }
    if (include?.statusHistory) {
      out.statusHistory = [...filingStatusHistory.values()]
        .filter((h) => h.filingId === f.id)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((h) => ({ ...h, changedBy: users.get(h.changedById) ? { ...users.get(h.changedById) } : null }));
    }
    return out;
  }

  const api = {
    user: {
      findUnique: async ({ where }) => (where.id ? users.get(where.id) || null : [...users.values()].find((u) => u.email === where.email) || null),
      update: async ({ where, data }) => {
        const next = { ...users.get(where.id), ...data, updatedAt: new Date() };
        users.set(where.id, next);
        return { ...next };
      },
    },
    staffProfile: {
      findUnique: async ({ where }) => {
        if (where.id) return staffProfiles.get(where.id) || null;
        if (where.userId) return [...staffProfiles.values()].find((sp) => sp.userId === where.userId) || null;
        return null;
      },
    },
    client: {
      findUnique: async ({ where }) => (clients.get(where.id) ? { ...clients.get(where.id) } : null),
    },
    clientAssignment: {
      findFirst: async ({ where = {}, include } = {}) => {
        const found = [...clientAssignments.values()].find((a) => {
          if (where.clientId && a.clientId !== where.clientId) return false;
          if (where.staffProfileId && a.staffProfileId !== where.staffProfileId) return false;
          if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
          const sp = staffProfiles.get(a.staffProfileId);
          if (where.staffProfile?.userId && sp?.userId !== where.staffProfile.userId) return false;
          if (where.staffProfile?.user?.status && users.get(sp?.userId)?.status !== where.staffProfile.user.status) return false;
          return true;
        });
        if (!found) return null;
        return { ...found, ...(include?.staffProfile ? { staffProfile: staffProfiles.get(found.staffProfileId) } : {}) };
      },
    },
    clientUser: {
      findFirst: async ({ where = {} } = {}) =>
        [...clientUsers.values()].find((cu) => {
          if (where.clientId && cu.clientId !== where.clientId) return false;
          if (where.userId && cu.userId !== where.userId) return false;
          if (where.isActive !== undefined && cu.isActive !== where.isActive) return false;
          if (where.user?.status && users.get(cu.userId)?.status !== where.user.status) return false;
          return true;
        }) || null,
    },
    service: {
      findUnique: async ({ where }) => (services.get(where.id) ? { ...services.get(where.id) } : null),
    },
    checklistTemplate: {
      findUnique: async ({ where }) => (checklistTemplates.get(where.id) ? { ...checklistTemplates.get(where.id) } : null),
    },
    clientService: {
      findUnique: async ({ where }) => (clientServices.get(where.id) ? { ...clientServices.get(where.id) } : null),
    },
    recurrenceRule: {
      findUnique: async ({ where }) =>
        [...recurrenceRules.values()].find((r) => r.clientServiceId === where.clientServiceId) || null,
    },
    filing: {
      count: async ({ where = {} } = {}) => [...filings.values()].filter((f) => matchFilingWhere(f, where)).length,
      groupBy: async ({ where = {} } = {}) => {
        const map = new Map();
        for (const f of filings.values()) {
          if (!matchFilingWhere(f, where)) continue;
          map.set(f.status, (map.get(f.status) || 0) + 1);
        }
        return [...map.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
      },
      findMany: async ({ where = {}, include, skip = 0, take = 50, orderBy } = {}) => {
        let rows = [...filings.values()].filter((f) => matchFilingWhere(f, where));
        if (Array.isArray(orderBy) && orderBy[0]?.statutoryDueDate) {
          const mult = orderBy[0].statutoryDueDate === 'desc' ? -1 : 1;
          rows = rows.sort((a, b) => mult * (new Date(a.statutoryDueDate) - new Date(b.statutoryDueDate)));
        }
        return rows.slice(skip, skip + take).map((f) => hydrateFiling(f, include));
      },
      findUnique: async ({ where, include }) => {
        const f = filings.get(where.id) || null;
        return hydrateFiling(f, include);
      },
      create: async ({ data, include }) => {
        const dup = [...filings.values()].some(
          (f) => f.clientServiceId === data.clientServiceId && f.filingPeriodKey === data.filingPeriodKey
        );
        if (dup) throw createDuplicateError('clientServiceId_filingPeriodKey');
        const id = data.id || crypto.randomUUID();
        const now = new Date(Date.now() + ++seq);
        const row = {
          id,
          readinessScore: 0,
          delayRisk: 'LOW',
          filedAt: null,
          completedAt: null,
          cancelledAt: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        filings.set(id, row);
        return hydrateFiling(row, include);
      },
      update: async ({ where, data, include }) => {
        const existing = filings.get(where.id);
        const next = { ...existing, ...data, updatedAt: data.updatedAt || new Date(Date.now() + ++seq) };
        filings.set(where.id, next);
        return hydrateFiling(next, include);
      },
    },
    filingStatusHistory: {
      findMany: async ({ where = {}, include } = {}) =>
        [...filingStatusHistory.values()]
          .filter((h) => (!where.filingId || h.filingId === where.filingId))
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((h) => ({ ...h, ...(include?.changedBy ? { changedBy: users.get(h.changedById) } : {}) })),
      create: async ({ data, include }) => {
        const id = data.id || crypto.randomUUID();
        const row = { id, createdAt: new Date(Date.now() + ++seq), ...data };
        filingStatusHistory.set(id, row);
        return { ...row, ...(include?.changedBy ? { changedBy: users.get(row.changedById) } : {}) };
      },
    },
    authSession: {
      create: async ({ data }) => {
        const s = { id: crypto.randomUUID(), revokedAt: null, revocationReason: null, lastUsedAt: new Date(), createdAt: new Date(), ...data };
        sessions.set(s.id, s);
        return { ...s };
      },
      findUnique: async ({ where, include }) => {
        const s = where.id ? sessions.get(where.id) : [...sessions.values()].find((x) => x.jti === where.jti);
        if (!s) return null;
        return { ...s, ...(include?.user ? { user: users.get(s.userId) } : {}) };
      },
      updateMany: async () => ({ count: 0 }),
    },
    authRefreshToken: {
      create: async ({ data }) => {
        const rt = { id: crypto.randomUUID(), usedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        refreshTokens.set(rt.id, rt);
        return { ...rt };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const entry = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(entry);
        return entry;
      },
    },
    documentRequest: {
      findMany: async () => [],
    },
    $transaction: async (cb) => {
      // Snapshot state so thrown errors roll back in-memory mutations faithfully
      const snapFilings = new Map([...filings.entries()].map(([k, v]) => [k, { ...v }]));
      const snapHist = new Map([...filingStatusHistory.entries()].map(([k, v]) => [k, { ...v }]));
      const snapAuditsLen = auditLogs.length;
      try {
        return await cb(api);
      } catch (err) {
        filings.clear();
        for (const [k, v] of snapFilings) filings.set(k, v);
        filingStatusHistory.clear();
        for (const [k, v] of snapHist) filingStatusHistory.set(k, v);
        auditLogs.length = snapAuditsLen;
        throw err;
      }
    },
  };

  return {
    api,
    state: { clients, clientServices, filings, filingStatusHistory, auditLogs, clientAssignments },
  };
}

let store;
let app;

function installPrismaSpy(mockApi) {
  for (const model of Object.keys(mockApi)) {
    if (model === '$transaction') {
      vi.spyOn(prisma, '$transaction').mockImplementation(mockApi.$transaction);
    } else if (prisma[model]) {
      for (const method of Object.keys(mockApi[model])) {
        vi.spyOn(prisma[model], method).mockImplementation(mockApi[model][method]);
      }
    }
  }
}

async function loginAs(agent, email, password) {
  const csrfRes = await agent.get('/api/v1/auth/csrf-token').set('Origin', env.CLIENT_URL);
  const csrf = csrfRes.body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('Origin', env.CLIENT_URL)
    .set('X-CSRF-Token', csrf)
    .send({ email, password });
  expect(loginRes.status).toBe(200);
  const cookieHeader = (loginRes.headers['set-cookie'] || []).find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
  const nextCsrf = cookieHeader ? cookieHeader.split(';')[0].split('=')[1] : csrf;
  return { csrf: nextCsrf };
}

describe('Phase 3B Batch 3 Part 3 — Backend Filing Management Integration Tests (In-Memory Prisma)', () => {
  const password = 'ValidPassword#2026!';
  const ids = {
    admin: '10000000-0000-4000-8000-000000000001',
    staff1: '10000000-0000-4000-8000-000000000002',
    staff2: '10000000-0000-4000-8000-000000000003',
    clientUser: '10000000-0000-4000-8000-000000000004',
    sp1: '20000000-0000-4000-8000-000000000001',
    sp2: '20000000-0000-4000-8000-000000000002',
    cli1: '30000000-0000-4000-8000-000000000001',
    cli2: '30000000-0000-4000-8000-000000000002',
    svcGst: '40000000-0000-4000-8000-000000000001',
    svcOneTime: '40000000-0000-4000-8000-000000000002',
    tplGst: '50000000-0000-4000-8000-000000000001',
    enrOperational: '60000000-0000-4000-8000-000000000001',
    enrPaused: '60000000-0000-4000-8000-000000000002',
    enrScheduled: '60000000-0000-4000-8000-000000000003',
    enrOneTime: '60000000-0000-4000-8000-000000000004',
    enrNullChecklistOnDefaultSvc: '60000000-0000-4000-8000-000000000005',
  };

  beforeEach(async () => {
    loginAccountLimiter.reset({ ip: '::ffff:127.0.0.1', body: {} });
    const passwordHash = await bcrypt.hash(password, 4);
    store = buildPhase3BBatch3Store({
      users: [
        { id: ids.admin, email: 'admin@firm.test', fullName: 'Partner Admin', role: 'ADMIN', status: 'ACTIVE', passwordHash },
        { id: ids.staff1, email: 'staff1@firm.test', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE', passwordHash },
        { id: ids.staff2, email: 'staff2@firm.test', fullName: 'Staff Two', role: 'STAFF', status: 'ACTIVE', passwordHash },
        { id: ids.clientUser, email: 'client1@corp.test', fullName: 'Client Rep', role: 'CLIENT', status: 'ACTIVE', passwordHash },
      ],
      staffProfiles: [
        { id: ids.sp1, userId: ids.staff1, employeeCode: 'EMP-01', designation: 'Senior', department: 'GST', isAvailable: true },
        { id: ids.sp2, userId: ids.staff2, employeeCode: 'EMP-02', designation: 'Exec', department: 'Tax', isAvailable: true },
      ],
      clients: [
        { id: ids.cli1, clientCode: 'CLI-1', legalName: 'Apex Precision LLP', entityType: 'LLP', status: 'ACTIVE' },
        { id: ids.cli2, clientCode: 'CLI-2', legalName: 'Other Beta Corp', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
      ],
      clientUsers: [{ id: 'cu-1', clientId: ids.cli1, userId: ids.clientUser, isActive: true }],
      clientAssignments: [{ id: 'asgn-1', clientId: ids.cli1, staffProfileId: ids.sp1, assignmentRole: 'PRIMARY', isActive: true }],
      services: [
        { id: ids.svcGst, code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
        { id: ids.svcOneTime, code: 'GST_REG', name: 'GST Registration', category: 'GST', defaultFrequency: 'ONE_TIME', requiresReceiptFile: true, isActive: true },
      ],
      checklistTemplates: [
        { id: ids.tplGst, serviceId: ids.svcGst, name: 'GSTR-3B Pack', isDefaultForService: true, isActive: true },
      ],
      clientServices: [
        { id: ids.enrOperational, clientId: ids.cli1, serviceId: ids.svcGst, checklistTemplateId: ids.tplGst, status: 'ACTIVE', isActive: true, startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: null },
        { id: ids.enrPaused, clientId: ids.cli2, serviceId: ids.svcGst, checklistTemplateId: ids.tplGst, status: 'PAUSED', isActive: false, startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: null },
        { id: ids.enrScheduled, clientId: ids.cli2, serviceId: ids.svcOneTime, checklistTemplateId: null, status: 'ACTIVE', isActive: true, startDate: new Date('2099-01-01T00:00:00.000Z'), endDate: null },
        { id: ids.enrOneTime, clientId: ids.cli1, serviceId: ids.svcOneTime, checklistTemplateId: null, status: 'ACTIVE', isActive: true, startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: null },
        { id: ids.enrNullChecklistOnDefaultSvc, clientId: ids.cli2, serviceId: ids.svcGst, checklistTemplateId: null, status: 'ACTIVE', isActive: true, startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: null },
      ],
      recurrenceRules: [{ id: 'rr-1', clientServiceId: ids.enrOperational, frequency: 'MONTHLY', isActive: true }],
    });

    installPrismaSpy(store.api);
    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces enrollment eligibility, canonical periods, checklist inheritance, duplicate & overlap blocking', async () => {
    const adminAgent = request.agent(app);
    const { csrf } = await loginAs(adminAgent, 'admin@firm.test', password);

    // Paused enrollment -> 409 ENROLLMENT_NOT_OPERATIONAL
    const pausedRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrPaused,
        filingPeriodKey: '2026-12',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
      });
    expect(pausedRes.status).toBe(409);
    expect(pausedRes.body.error.code).toBe('ENROLLMENT_NOT_OPERATIONAL');

    // Scheduled enrollment -> 409 ENROLLMENT_NOT_OPERATIONAL
    const schedRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrScheduled,
        filingPeriodKey: 'ONE_TIME',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
      });
    expect(schedRes.status).toBe(409);
    expect(schedRes.body.error.code).toBe('ENROLLMENT_NOT_OPERATIONAL');

    // Period before enrollment startDate (2026-03 < 2026-04-01) -> 400 PERIOD_OUTSIDE_ENROLLMENT
    const preStartRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-03',
        internalDueDate: '2026-04-10',
        statutoryDueDate: '2026-04-20',
      });
    expect(preStartRes.status).toBe(400);
    expect(preStartRes.body.error.code).toBe('PERIOD_OUTSIDE_ENROLLMENT');

    // Strict rejection of unexpected request fields on POST
    const unexpectedFieldRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
        status: 'COMPLETED',
      });
    expect(unexpectedFieldRes.status).toBe(400);
    expect(unexpectedFieldRes.body.error.code).toBe('VALIDATION_ERROR');

    // Enrollment with null checklistTemplateId preserves null even when service has an active default checklist (tplGst)
    const nullChecklistRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrNullChecklistOnDefaultSvc,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
      });
    expect(nullChecklistRes.status).toBe(201);
    expect(nullChecklistRes.body.data.filing.checklistTemplateId).toBeNull();
    expect(nullChecklistRes.body.data.filing.checklistTemplate).toBeNull();

    // Unassigned staff assignment rejected (409) & non-admin reviewer rejected (409)
    const badStaff = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
        assignedStaffId: ids.sp2,
      });
    expect(badStaff.status).toBe(409);
    expect(badStaff.body.error.code).toBe('INVALID_STAFF_ASSIGNMENT');

    // Valid creation on operational enrollment
    const okCreate = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
        priority: 'HIGH',
        assignedStaffId: ids.sp1,
        reviewerAdminId: ids.admin,
        notes: 'Check ITC reconciliation first',
      });
    expect(okCreate.status).toBe(201);
    const filing = okCreate.body.data.filing;
    expect(filing.status).toBe('CREATED');
    expect(filing.isRecurring).toBe(false);
    expect(filing.clientId).toBe(ids.cli1);
    expect(filing.serviceId).toBe(ids.svcGst);
    expect(filing.checklistTemplateId).toBe(ids.tplGst);
    expect(filing.periodLabel).toBe('October 2026');
    expect(filing.financialYear).toBe('FY2026-27');
    expect(filing).not.toHaveProperty('readinessScore');
    expect(filing).not.toHaveProperty('delayRisk');
    expect(filing.statusHistory).toHaveLength(1);
    expect(filing.statusHistory[0].fromStatus).toBeNull();
    expect(filing.statusHistory[0].toStatus).toBe('CREATED');

    // Duplicate period -> 409 DUPLICATE_FILING_PERIOD
    const dupRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_FILING_PERIOD');

    // Cross-frequency overlap: simulate Batch 2 frequency change to QUARTERLY, attempt FY2026-27-Q3 (Oct-Dec) -> 409 OVERLAPPING_FILING_PERIOD
    store.api.recurrenceRule.findUnique &&
      (store.state.clientServices.get(ids.enrOperational).recurrenceRule = undefined);
    const rr = await store.api.recurrenceRule.findUnique({ where: { clientServiceId: ids.enrOperational } });
    rr.frequency = 'QUARTERLY';

    const overlapRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: 'FY2026-27-Q3',
        internalDueDate: '2027-01-10',
        statutoryDueDate: '2027-01-20',
      });
    expect(overlapRes.status).toBe(409);
    expect(overlapRes.body.error.code).toBe('OVERLAPPING_FILING_PERIOD');

    // Non-overlapping Q1 (Apr-Jun) succeeds
    const q1Res = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: 'FY2026-27-Q1',
        internalDueDate: '2026-07-10',
        statutoryDueDate: '2026-07-20',
      });
    expect(q1Res.status).toBe(201);
    expect(q1Res.body.data.filing.periodLabel).toBe('Q1 FY2026-27 (Apr–Jun 2026)');

    // Duplicate canonical key still blocked even if status is CANCELLED
    store.state.filings.get(q1Res.body.data.filing.id).status = 'CANCELLED';
    const dupCancelledRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: 'FY2026-27-Q1',
        internalDueDate: '2026-07-10',
        statutoryDueDate: '2026-07-20',
      });
    expect(dupCancelledRes.status).toBe(409);
    expect(dupCancelledRes.body.error.code).toBe('DUPLICATE_FILING_PERIOD');

    // Conservative ONE_TIME mutual-blocking scoped to same clientServiceId (blocked on enrOperational after switching to ONE_TIME, allowed on separate enrOneTime for same client cli1)
    rr.frequency = 'ONE_TIME';
    const oneTimeBlockedRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: 'ONE_TIME',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
      });
    expect(oneTimeBlockedRes.status).toBe(409);
    expect(oneTimeBlockedRes.body.error.code).toBe('OVERLAPPING_FILING_PERIOD');

    const oneTimeSeparateEnrRes = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOneTime,
        filingPeriodKey: 'ONE_TIME',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
      });
    expect(oneTimeSeparateEnrRes.status).toBe(201);
  });

  it('enforces STAFF self-assignment creation, state-specific metadata edits, optimistic locking, and audit logs', async () => {
    const staffAgent = request.agent(app);
    const { csrf: staffCsrf } = await loginAs(staffAgent, 'staff1@firm.test', password);

    // Staff cannot override assignedStaffId on POST -> 403
    const overrideRes = await staffAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-11',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
        assignedStaffId: ids.sp1,
      });
    expect(overrideRes.status).toBe(403);

    // Staff creates filing on assigned client -> auto-assigned to sp1
    const staffCreate = await staffAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-11',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
        notes: 'Initial staff note',
      });
    expect(staffCreate.status).toBe(201);
    const created = staffCreate.body.data.filing;
    expect(created.assignedStaffId).toBe(ids.sp1);

    // Staff cannot update statutoryDueDate -> 403
    const badPatch = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: created.updatedAt,
        statutoryDueDate: '2026-12-25',
      });
    expect(badPatch.status).toBe(403);

    // Staff updates priority + notes with valid expectedUpdatedAt -> 200 and strictly advances updatedAt
    const okPatch = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: created.updatedAt,
        priority: 'URGENT',
        notes: 'Updated staff preparation notes',
      });
    expect(okPatch.status).toBe(200);
    const updatedToken = okPatch.body.data.filing.updatedAt;
    expect(new Date(updatedToken).getTime()).toBeGreaterThan(new Date(created.updatedAt).getTime());

    // Reusing old expectedUpdatedAt -> 409 STALE_FILING_CONFLICT
    const stalePatch = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: created.updatedAt,
        notes: 'Stale overwrite attempt',
      });
    expect(stalePatch.status).toBe(409);
    expect(stalePatch.body.error.code).toBe('STALE_FILING_CONFLICT');

    // Simulate filing ON_HOLD (previousActiveStatus = IN_PREPARATION):
    // Responsible STAFF can edit notes ONLY (priority, internalDueDate, statutoryDueDate, assignedStaffId, reviewerAdminId rejected 403)
    store.state.filings.get(created.id).status = 'ON_HOLD';
    store.state.filings.get(created.id).previousActiveStatus = 'IN_PREPARATION';

    const onHoldPriority = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        priority: 'LOW',
      });
    expect(onHoldPriority.status).toBe(403);

    const onHoldInternalDue = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        internalDueDate: '2026-12-12',
      });
    expect(onHoldInternalDue.status).toBe(403);

    const onHoldStatutoryDue = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        statutoryDueDate: '2026-12-25',
      });
    expect(onHoldStatutoryDue.status).toBe(403);

    const onHoldReassign = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        assignedStaffId: ids.sp1,
      });
    expect(onHoldReassign.status).toBe(403);

    const onHoldReviewer = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        reviewerAdminId: ids.admin,
      });
    expect(onHoldReviewer.status).toBe(403);

    const onHoldNotes = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: updatedToken,
        notes: 'Waiting on client bank statement',
      });
    expect(onHoldNotes.status).toBe(200);

    // Filing-level responsibility check while ON_HOLD:
    // sp2 has an active client assignment on cli1 (can read), but is NOT assignedStaffId (sp1) -> 403 on metadata edit
    store.state.clientAssignments.set('asgn-2', {
      id: 'asgn-2',
      clientId: ids.cli1,
      staffProfileId: ids.sp2,
      assignmentRole: 'SECONDARY',
      isActive: true,
    });
    const staff2Agent = request.agent(app);
    const { csrf: staff2Csrf } = await loginAs(staff2Agent, 'staff2@firm.test', password);
    expect((await staff2Agent.get(`/api/v1/filings/${created.id}`)).status).toBe(200);
    const nonResponsiblePatch = await staff2Agent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staff2Csrf)
      .send({
        expectedUpdatedAt: onHoldNotes.body.data.filing.updatedAt,
        notes: 'Non-responsible staff attempt',
      });
    expect(nonResponsiblePatch.status).toBe(403);

    // CLIENT cannot mutate ON_HOLD filing -> 403
    const clientAgent = request.agent(app);
    const { csrf: clientCsrf } = await loginAs(clientAgent, 'client1@corp.test', password);
    const clientOnHoldPatch = await clientAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', clientCsrf)
      .send({
        expectedUpdatedAt: onHoldNotes.body.data.filing.updatedAt,
        notes: 'Client mutation attempt',
      });
    expect(clientOnHoldPatch.status).toBe(403);

    // ADMIN can perform approved pre-filing metadata edits while ON_HOLD
    const adminAgent = request.agent(app);
    const { csrf: adminCsrf } = await loginAs(adminAgent, 'admin@firm.test', password);
    const adminOnHoldEdit = await adminAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        expectedUpdatedAt: onHoldNotes.body.data.filing.updatedAt,
        priority: 'LOW',
        internalDueDate: '2026-12-14',
        statutoryDueDate: '2026-12-24',
        reviewerAdminId: ids.admin,
        notes: 'Admin reprioritized while ON_HOLD',
      });
    expect(adminOnHoldEdit.status).toBe(200);
    expect(adminOnHoldEdit.body.data.filing.priority).toBe('LOW');
    expect(adminOnHoldEdit.body.data.filing.reviewerAdminId).toBe(ids.admin);

    // Admin cannot clear assignedStaffId when held from IN_PREPARATION
    const clearStaff = await adminAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        expectedUpdatedAt: adminOnHoldEdit.body.data.filing.updatedAt,
        assignedStaffId: null,
      });
    expect(clearStaff.status).toBe(409);
    expect(clearStaff.body.error.code).toBe('ASSIGNED_STAFF_REQUIRED');

    // Simulate FILED -> Admin can update notes ONLY, deadlines/priority/reviewer frozen
    store.state.filings.get(created.id).status = 'FILED';
    const postFiledFreeze = await adminAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        expectedUpdatedAt: adminOnHoldEdit.body.data.filing.updatedAt,
        priority: 'HIGH',
      });
    expect(postFiledFreeze.status).toBe(409);
    expect(postFiledFreeze.body.error.code).toBe('FILING_POST_FILED_LOCKED');

    const postFiledNotes = await adminAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        expectedUpdatedAt: adminOnHoldEdit.body.data.filing.updatedAt,
        notes: 'Filing acknowledgement archived manually',
      });
    expect(postFiledNotes.status).toBe(200);

    // Immediate access revocation if assignment removed (blocks read and write)
    store.state.clientAssignments.get('asgn-1').isActive = false;
    const revokedRead = await staffAgent.get(`/api/v1/filings/${created.id}`);
    expect(revokedRead.status).toBe(403);
    const revokedPatch = await staffAgent
      .patch(`/api/v1/filings/${created.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', staffCsrf)
      .send({
        expectedUpdatedAt: postFiledNotes.body.data.filing.updatedAt,
        notes: 'After revocation',
      });
    expect(revokedPatch.status).toBe(403);

    expect(store.state.auditLogs.some((l) => l.action === 'FILING_CREATED' && l.entityId === created.id)).toBe(true);
    expect(store.state.auditLogs.some((l) => l.action === 'FILING_UPDATED' && l.entityId === created.id)).toBe(true);
  });

  it('enforces CLIENT DTO/query privacy, nested client route scoping, and genuine summary counts', async () => {
    const adminAgent = request.agent(app);
    const { csrf } = await loginAs(adminAgent, 'admin@firm.test', password);

    // Create two filings: one past overdue deadline, one completed (excluded from overdue)
    const pastOverdue = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-08',
        internalDueDate: '2026-09-05',
        statutoryDueDate: '2026-09-10',
        notes: 'Confidential deadline note',
      });
    expect(pastOverdue.status).toBe(201);

    const completedFiling = await adminAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send({
        clientServiceId: ids.enrOneTime,
        filingPeriodKey: 'ONE_TIME',
        internalDueDate: '2026-09-01',
        statutoryDueDate: '2026-09-05',
      });
    expect(completedFiling.status).toBe(201);
    store.state.filings.get(completedFiling.body.data.filing.id).status = 'COMPLETED';

    const clientAgent = request.agent(app);
    const { csrf: clientCsrf } = await loginAs(clientAgent, 'client1@corp.test', password);

    // Client cannot create filings -> 403
    const clientCreate = await clientAgent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', clientCsrf)
      .send({
        clientServiceId: ids.enrOperational,
        filingPeriodKey: '2026-12',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
      });
    expect(clientCreate.status).toBe(403);

    // Client cannot filter/sort by priority, internalDueDate, or assignedStaffId -> 403
    expect((await clientAgent.get('/api/v1/filings?priority=HIGH')).status).toBe(403);
    expect((await clientAgent.get('/api/v1/filings?sortBy=internalDueDate')).status).toBe(403);
    expect((await clientAgent.get(`/api/v1/filings?assignedStaffId=${ids.sp1}`)).status).toBe(403);

    // Client list shows own records with redacted DTO and excludes COMPLETED from overdue counts
    const listRes = await clientAgent.get('/api/v1/filings');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.filings).toHaveLength(2);
    expect(listRes.body.data.counts.total).toBe(2);
    expect(listRes.body.data.counts.completed).toBe(1);
    expect(listRes.body.data.counts.overdue).toBe(1); // Only 2026-08 CREATED counts as overdue, not COMPLETED
    expect(listRes.body.data.filings[0]).not.toHaveProperty('notes');
    expect(listRes.body.data.filings[0]).not.toHaveProperty('internalDueDate');
    expect(listRes.body.data.filings[0]).not.toHaveProperty('readinessScore');
    expect(listRes.body.data.filings[0]).not.toHaveProperty('delayRisk');

    // Search matching confidential notes returns empty for CLIENT
    const noteSearch = await clientAgent.get('/api/v1/filings?search=Confidential');
    expect(noteSearch.status).toBe(200);
    expect(noteSearch.body.data.filings).toHaveLength(0);

    // Nested client filings route blocks cross-client & conflicting query override
    expect((await clientAgent.get(`/api/v1/clients/${ids.cli2}/filings`)).status).toBe(403);
    expect((await clientAgent.get(`/api/v1/clients/${ids.cli1}/filings?clientId=${ids.cli2}`)).status).toBe(400);

    const histRes = await clientAgent.get(`/api/v1/filings/${pastOverdue.body.data.filing.id}/history`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history).toHaveLength(1);
    expect(histRes.body.data.history[0]).not.toHaveProperty('reason');
    expect(histRes.body.data.history[0]).not.toHaveProperty('changedBy');
    expect(histRes.body.data.history[0]).not.toHaveProperty('metadata');
  });
});
