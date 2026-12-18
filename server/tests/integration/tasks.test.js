import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';

function matchString(val, filter) {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return val === filter;
  if (filter?.contains) return typeof val === 'string' && val.toLowerCase().includes(filter.contains.toLowerCase());
  if (filter?.not !== undefined) return val !== filter.not;
  if (filter?.in) return filter.in.includes(val);
  return true;
}

function buildPhase3BBatch4Store(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map(seedData.clients.map((c) => [c.id, { ...c }]));
  const clientUsers = new Map(seedData.clientUsers.map((cu) => [cu.id, { ...cu }]));
  const clientAssignments = new Map(seedData.clientAssignments.map((ca) => [ca.id, { ...ca }]));
  const services = new Map(seedData.services.map((s) => [s.id, { ...s }]));
  const filings = new Map(seedData.filings.map((f) => [f.id, { ...f }]));
  const tasks = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];
  let seq = 0;

  function hydrateTask(t) {
    const client = clients.get(t.clientId) || null;
    const filing = t.filingId ? filings.get(t.filingId) || null : null;
    const assignedTo = t.assignedToId ? staffProfiles.get(t.assignedToId) || null : null;
    const createdBy = users.get(t.createdById) || null;

    return {
      ...t,
      client: client
        ? {
            id: client.id,
            clientCode: client.clientCode,
            legalName: client.legalName,
            entityType: client.entityType,
            status: client.status,
          }
        : null,
      filing: filing
        ? {
            id: filing.id,
            clientId: filing.clientId,
            filingPeriodKey: filing.filingPeriodKey,
            periodLabel: filing.periodLabel,
            financialYear: filing.financialYear,
            status: filing.status,
            statutoryDueDate: filing.statutoryDueDate,
            internalDueDate: filing.internalDueDate,
            service: services.get(filing.serviceId) || null,
          }
        : null,
      assignedTo: assignedTo
        ? {
            ...assignedTo,
            user: users.get(assignedTo.userId) || null,
          }
        : null,
      createdBy: createdBy
        ? {
            id: createdBy.id,
            fullName: createdBy.fullName,
            email: createdBy.email,
            role: createdBy.role,
          }
        : null,
    };
  }

  function matchTaskWhere(t, where = {}) {
    if (!where || Object.keys(where).length === 0) return true;
    if (where.AND) return where.AND.every((c) => matchTaskWhere(t, c));
    if (where.OR) return where.OR.some((c) => matchTaskWhere(t, c));

    if (where.id && t.id !== where.id) return false;
    if (where.clientId && t.clientId !== where.clientId) return false;
    if (where.createdById && t.createdById !== where.createdById) return false;

    if (where.filingId !== undefined) {
      if (where.filingId === null && t.filingId !== null) return false;
      else if (where.filingId?.not === null && t.filingId === null) return false;
      else if (typeof where.filingId === 'string' && t.filingId !== where.filingId) return false;
    }

    if (where.assignedToId !== undefined) {
      if (where.assignedToId === null && t.assignedToId !== null) return false;
      else if (typeof where.assignedToId === 'string' && t.assignedToId !== where.assignedToId) return false;
    }

    if (where.status && !matchString(t.status, where.status)) return false;
    if (where.priority && t.priority !== where.priority) return false;

    if (where.dueDate !== undefined) {
      if (where.dueDate === null) {
        if (t.dueDate !== null) return false;
      } else {
        if (where.dueDate.not === null && t.dueDate === null) return false;
        const dd = t.dueDate ? new Date(t.dueDate).getTime() : null;
        if (where.dueDate.lt && (dd === null || !(dd < where.dueDate.lt.getTime()))) return false;
        if (where.dueDate.gte && (dd === null || !(dd >= where.dueDate.gte.getTime()))) return false;
      }
    }

    if (where.title && !matchString(t.title, where.title)) return false;
    if (where.description && !matchString(t.description, where.description)) return false;

    const client = clients.get(t.clientId);
    if (where.client) {
      if (where.client.status && !matchString(client?.status, where.client.status)) return false;
      if (where.client.clientCode && !matchString(client?.clientCode, where.client.clientCode)) return false;
      if (where.client.legalName && !matchString(client?.legalName, where.client.legalName)) return false;
      if (where.client.assignments?.some) {
        const some = where.client.assignments.some;
        const ok = [...clientAssignments.values()].some((a) => {
          if (a.clientId !== t.clientId) return false;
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

    const filing = t.filingId ? filings.get(t.filingId) : null;
    if (where.filing?.is) {
      if (!filing) return false;
      const isF = where.filing.is;
      const svc = services.get(filing.serviceId);
      if (isF.filingPeriodKey && !matchString(filing.filingPeriodKey, isF.filingPeriodKey)) return false;
      if (isF.periodLabel && !matchString(filing.periodLabel, isF.periodLabel)) return false;
      if (isF.service?.code && !matchString(svc?.code, isF.service.code)) return false;
      if (isF.service?.name && !matchString(svc?.name, isF.service.name)) return false;
    }

    return true;
  }

  const db = {
    user: {
      findUnique: async ({ where }) => {
        const u = where.id
          ? users.get(where.id)
          : [...users.values()].find((x) => x.email === where.email);
        return u ? { ...u } : null;
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        Object.assign(u, data);
        return { ...u };
      },
    },
    staffProfile: {
      findUnique: async ({ where }) => {
        const sp = where.id
          ? staffProfiles.get(where.id)
          : [...staffProfiles.values()].find((x) => x.userId === where.userId);
        return sp ? { ...sp } : null;
      },
    },
    client: {
      findUnique: async ({ where }) => (clients.has(where.id) ? { ...clients.get(where.id) } : null),
    },
    clientAssignment: {
      findFirst: async ({ where, include }) => {
        for (const a of clientAssignments.values()) {
          if (where.clientId && a.clientId !== where.clientId) continue;
          if (where.staffProfileId && a.staffProfileId !== where.staffProfileId) continue;
          if (where.isActive !== undefined && a.isActive !== where.isActive) continue;
          const sp = staffProfiles.get(a.staffProfileId);
          if (where.staffProfile?.userId && sp?.userId !== where.staffProfile.userId) continue;
          const u = sp ? users.get(sp.userId) : null;
          if (where.staffProfile?.user?.status && u?.status !== where.staffProfile.user.status) continue;
          return {
            ...a,
            ...(include?.staffProfile ? { staffProfile: sp ? { ...sp } : null } : {}),
          };
        }
        return null;
      },
    },
    clientUser: {
      findFirst: async ({ where }) => {
        for (const cu of clientUsers.values()) {
          if (where.clientId && cu.clientId !== where.clientId) continue;
          if (where.userId && cu.userId !== where.userId) continue;
          if (where.isActive !== undefined && cu.isActive !== where.isActive) continue;
          const u = users.get(cu.userId);
          if (where.user?.status && u?.status !== where.user.status) continue;
          return { ...cu };
        }
        return null;
      },
    },
    filing: {
      findUnique: async ({ where, include }) => {
        const f = filings.get(where.id);
        if (!f) return null;
        return {
          ...f,
          ...(include?.client ? { client: clients.get(f.clientId) || null } : {}),
          ...(include?.service ? { service: services.get(f.serviceId) || null } : {}),
        };
      },
    },
    task: {
      findUnique: async ({ where, include }) => {
        const t = tasks.get(where.id);
        if (!t) return null;
        return include ? hydrateTask(t) : { ...t };
      },
      findMany: async ({ where, skip = 0, take = 50 }) => {
        const rows = [...tasks.values()].filter((t) => matchTaskWhere(t, where));
        rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return rows.slice(skip, skip + take).map(hydrateTask);
      },
      count: async ({ where }) => [...tasks.values()].filter((t) => matchTaskWhere(t, where)).length,
      groupBy: async ({ where }) => {
        const countsMap = new Map();
        for (const t of tasks.values()) {
          if (!matchTaskWhere(t, where)) continue;
          countsMap.set(t.status, (countsMap.get(t.status) || 0) + 1);
        }
        return [...countsMap.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
      },
      create: async ({ data }) => {
        seq += 1;
        const now = new Date(Date.now() + seq);
        const rec = {
          id: crypto.randomUUID(),
          clientId: data.clientId,
          filingId: data.filingId ?? null,
          title: data.title,
          description: data.description ?? null,
          status: data.status || 'TODO',
          priority: data.priority || 'MEDIUM',
          assignedToId: data.assignedToId ?? null,
          createdById: data.createdById,
          dueDate: data.dueDate ?? null,
          completedAt: data.completedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        tasks.set(rec.id, rec);
        return hydrateTask(rec);
      },
      update: async ({ where, data }) => {
        const cur = tasks.get(where.id);
        if (!cur) {
          const err = new Error('Record not found');
          err.code = 'P2025';
          throw err;
        }
        const next = { ...cur, ...data };
        tasks.set(where.id, next);
        return hydrateTask(next);
      },
    },
    authSession: {
      create: async ({ data }) => {
        const rec = { ...data, id: data.id || crypto.randomUUID(), revokedAt: null, createdAt: new Date() };
        sessions.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where }) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        return { ...s, user: users.get(s.userId) || null };
      },
      update: async ({ where, data }) => {
        const s = sessions.get(where.id);
        Object.assign(s, data);
        return s;
      },
    },
    authRefreshToken: {
      create: async ({ data }) => {
        const rec = { ...data, id: crypto.randomUUID(), createdAt: new Date() };
        refreshTokens.set(rec.id, rec);
        return rec;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        seq += 1;
        const rec = {
          ...data,
          id: crypto.randomUUID(),
          createdAt: new Date(Date.now() + seq),
        };
        auditLogs.push(rec);
        return rec;
      },
      findMany: async ({ where }) => {
        return auditLogs
          .filter((log) => {
            if (where.entityType && log.entityType !== where.entityType) return false;
            if (where.entityId && log.entityId !== where.entityId) return false;
            if (where.action?.in && !where.action.in.includes(log.action)) return false;
            return true;
          })
          .map((log) => ({
            ...log,
            actor: log.actorUserId ? users.get(log.actorUserId) || null : null,
          }));
      },
    },
    documentRequest: {
      findMany: async () => [],
    },
    $transaction: async (fn) => fn(db),
  };

  return { db, clients, filings, clientAssignments, users, tasks, auditLogs };
}

function createSeeds() {
  const pwHash = bcrypt.hashSync('Password@123', 4);
  const adminId = '11111111-1111-4111-8111-000000000001';
  const staff1UserId = '11111111-1111-4111-8111-000000000002';
  const staff2UserId = '11111111-1111-4111-8111-000000000003';
  const staff3UserId = '11111111-1111-4111-8111-000000000004';
  const clientUserId = '11111111-1111-4111-8111-000000000005';

  const sp1Id = '22222222-2222-4222-8222-000000000002';
  const sp2Id = '22222222-2222-4222-8222-000000000003';
  const sp3Id = '22222222-2222-4222-8222-000000000004';

  const client1Id = '33333333-3333-4333-8333-000000000001';
  const clientInactiveId = '33333333-3333-4333-8333-000000000002';
  const serviceId = '44444444-4444-4444-8444-000000000001';
  const filingPrepId = '55555555-5555-4555-8555-000000000001';
  const filingReviewId = '55555555-5555-4555-8555-000000000002';
  const filingCompletedId = '55555555-5555-4555-8555-000000000003';
  const filingCancelledId = '55555555-5555-4555-8555-000000000004';

  return {
    ids: {
      adminId,
      staff1UserId,
      staff2UserId,
      staff3UserId,
      clientUserId,
      sp1Id,
      sp2Id,
      sp3Id,
      client1Id,
      clientInactiveId,
      filingPrepId,
      filingReviewId,
      filingCompletedId,
      filingCancelledId,
    },
    users: [
      { id: adminId, email: 'admin@firm.test', passwordHash: pwHash, fullName: 'Firm Admin', role: 'ADMIN', status: 'ACTIVE' },
      { id: staff1UserId, email: 'staff1@firm.test', passwordHash: pwHash, fullName: 'Primary Staff', role: 'STAFF', status: 'ACTIVE' },
      { id: staff2UserId, email: 'staff2@firm.test', passwordHash: pwHash, fullName: 'Secondary Staff', role: 'STAFF', status: 'ACTIVE' },
      { id: staff3UserId, email: 'staff3@firm.test', passwordHash: pwHash, fullName: 'Unassigned Staff', role: 'STAFF', status: 'ACTIVE' },
      { id: clientUserId, email: 'client@corp.test', passwordHash: pwHash, fullName: 'Portal User', role: 'CLIENT', status: 'ACTIVE' },
    ],
    staffProfiles: [
      { id: sp1Id, userId: staff1UserId, employeeCode: 'EMP01', designation: 'Senior Associate', department: 'GST', isAvailable: true },
      { id: sp2Id, userId: staff2UserId, employeeCode: 'EMP02', designation: 'Audit Executive', department: 'Audit', isAvailable: true },
      { id: sp3Id, userId: staff3UserId, employeeCode: 'EMP03', designation: 'Tax Executive', department: 'Tax', isAvailable: true },
    ],
    clients: [
      { id: client1Id, clientCode: 'CL-001', legalName: 'ABC Technologies Pvt Ltd', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
      { id: clientInactiveId, clientCode: 'CL-002', legalName: 'Dormant Traders', entityType: 'PROPRIETORSHIP', status: 'INACTIVE' },
    ],
    clientUsers: [
      { id: '66666666-6666-4666-8666-000000000001', clientId: client1Id, userId: clientUserId, isActive: true },
    ],
    clientAssignments: [
      { id: '77777777-7777-4777-8777-000000000001', clientId: client1Id, staffProfileId: sp1Id, assignmentRole: 'PRIMARY', isActive: true },
      { id: '77777777-7777-4777-8777-000000000002', clientId: client1Id, staffProfileId: sp2Id, assignmentRole: 'SECONDARY', isActive: true },
    ],
    services: [
      { id: serviceId, code: 'GSTR-3B', name: 'GSTR-3B Monthly', category: 'GST' },
    ],
    filings: [
      {
        id: filingPrepId,
        clientId: client1Id,
        serviceId,
        filingPeriodKey: '2026-10',
        periodLabel: 'October 2026',
        financialYear: 'FY2026-27',
        status: 'IN_PREPARATION',
        statutoryDueDate: new Date('2026-11-20T00:00:00Z'),
        internalDueDate: new Date('2026-11-15T00:00:00Z'),
      },
      {
        id: filingReviewId,
        clientId: client1Id,
        serviceId,
        filingPeriodKey: '2026-11',
        periodLabel: 'November 2026',
        financialYear: 'FY2026-27',
        status: 'UNDER_CA_REVIEW',
        statutoryDueDate: new Date('2026-12-20T00:00:00Z'),
        internalDueDate: new Date('2026-12-15T00:00:00Z'),
      },
      {
        id: filingCompletedId,
        clientId: client1Id,
        serviceId,
        filingPeriodKey: '2026-08',
        periodLabel: 'August 2026',
        financialYear: 'FY2026-27',
        status: 'COMPLETED',
        statutoryDueDate: new Date('2026-09-20T00:00:00Z'),
        internalDueDate: new Date('2026-09-15T00:00:00Z'),
      },
      {
        id: filingCancelledId,
        clientId: client1Id,
        serviceId,
        filingPeriodKey: '2026-07',
        periodLabel: 'July 2026',
        financialYear: 'FY2026-27',
        status: 'CANCELLED',
        statutoryDueDate: new Date('2026-08-20T00:00:00Z'),
        internalDueDate: new Date('2026-08-15T00:00:00Z'),
      },
    ],
  };
}

async function loginAs(app, email) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf-token');
  const csrfToken = csrfRes.body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('Origin', env.CORS_ORIGIN)
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password: 'Password@123' });
  expect(loginRes.status).toBe(200);
  const postCsrf = (await agent.get('/api/v1/auth/csrf-token')).body.data.csrfToken;
  return { agent, csrf: postCsrf };
}

describe('Phase 3B Batch 4 — Tasks Integration & Authorization Tests', () => {
  let store;
  let seeds;
  let app;

  beforeEach(() => {
    seeds = createSeeds();
    store = buildPhase3BBatch4Store(seeds);
    for (const model of Object.keys(store.db)) {
      if (model.startsWith('$')) {
        vi.spyOn(prisma, model).mockImplementation(store.db[model]);
      } else {
        for (const method of Object.keys(store.db[model])) {
          vi.spyOn(prisma[model], method).mockImplementation(store.db[model][method]);
        }
      }
    }
    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('denies authenticated CLIENT portal users with 403 across all 8 task endpoints', async () => {
    const admin = await loginAs(app, 'admin@firm.test');
    const created = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'Internal reconciliation work',
      });
    expect(created.status).toBe(201);
    const taskId = created.body.data.task.id;

    const client = await loginAs(app, 'client@corp.test');
    const endpoints = [
      () => client.agent.get('/api/v1/tasks'),
      () => client.agent.get(`/api/v1/filings/${seeds.ids.filingPrepId}/tasks`),
      () => client.agent.get(`/api/v1/clients/${seeds.ids.client1Id}/tasks`),
      () => client.agent.get(`/api/v1/tasks/${taskId}`),
      () => client.agent.get(`/api/v1/tasks/${taskId}/history`),
      () =>
        client.agent
          .post('/api/v1/tasks')
          .set('Origin', env.CORS_ORIGIN)
          .set('X-CSRF-Token', client.csrf)
          .send({ clientId: seeds.ids.client1Id, title: 'Client task attempt' }),
      () =>
        client.agent
          .patch(`/api/v1/tasks/${taskId}`)
          .set('Origin', env.CORS_ORIGIN)
          .set('X-CSRF-Token', client.csrf)
          .send({ expectedUpdatedAt: created.body.data.task.updatedAt, title: 'Hack' }),
      () =>
        client.agent
          .post(`/api/v1/tasks/${taskId}/transition`)
          .set('Origin', env.CORS_ORIGIN)
          .set('X-CSRF-Token', client.csrf)
          .send({ expectedCurrentStatus: 'TODO', expectedUpdatedAt: created.body.data.task.updatedAt, toStatus: 'DONE' }),
    ];

    for (const call of endpoints) {
      const res = await call();
      expect(res.status).toBe(403);
    }

    // Ensure Client Portal filing & client endpoints do not expose internal tasks
    const portalFiling = await client.agent.get(`/api/v1/filings/${seeds.ids.filingPrepId}`);
    expect(portalFiling.status).toBe(200);
    expect(portalFiling.body.data.filing.tasks).toBeUndefined();
    expect(portalFiling.body.data.filing.taskCounts).toBeUndefined();
  });

  it('supports filing-linked and standalone tasks, derives clientId cleanly, and rejects mismatched clientId', async () => {
    const admin = await loginAs(app, 'admin@firm.test');

    // Mismatched clientId rejected
    const mismatch = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        clientId: seeds.ids.clientInactiveId,
        title: 'Mismatch test',
      });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe('FILING_CLIENT_MISMATCH');

    // Unassigned client staff rejected on assignment
    const unassignedStaff = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        clientId: seeds.ids.client1Id,
        title: 'Standalone KYC Check',
        assignedToId: seeds.ids.sp3Id,
      });
    expect(unassignedStaff.status).toBe(409);
    expect(unassignedStaff.body.error.code).toBe('INVALID_STAFF_ASSIGNMENT');

    // Valid standalone + overdue dueDate + filing-linked task
    const tOverdue = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'Overdue GSTR-2B Check',
        dueDate: '2020-01-15',
        assignedToId: seeds.ids.sp1Id,
      });
    expect(tOverdue.status).toBe(201);
    expect(tOverdue.body.data.task.clientId).toBe(seeds.ids.client1Id);

    const tDone = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'No-due Sales Check',
      });
    expect(tDone.status).toBe(201);

    // Move no-due task to DONE -> completionPercentage should be 50% (1 DONE / 2 non-cancelled), overdue = 1
    const doneRes = await admin.agent
      .post(`/api/v1/tasks/${tDone.body.data.task.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: tDone.body.data.task.updatedAt,
        toStatus: 'DONE',
      });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.task.completedAt).toBeTruthy();

    const filingTasks = await admin.agent.get(`/api/v1/filings/${seeds.ids.filingPrepId}/tasks?status=DONE`);
    expect(filingTasks.status).toBe(200);
    // Summary counts must cover FULL filing scope even when status=DONE filters the table rows
    expect(filingTasks.body.data.tasks.length).toBe(1);
    expect(filingTasks.body.data.counts).toEqual({
      total: 2,
      open: 1,
      todo: 1,
      inProgress: 0,
      blocked: 0,
      done: 1,
      cancelled: 0,
      overdue: 1,
      completionPercentage: 50,
    });
  });

  it('enforces STAFF self-assigned creation, non-responsible read-only lock, creator+assignee cancel, and filing-stage lock', async () => {
    const staff1 = await loginAs(app, 'staff1@firm.test');
    const staff2 = await loginAs(app, 'staff2@firm.test');
    const staff3 = await loginAs(app, 'staff3@firm.test');

    // Unassigned staff cannot read filing tasks
    const deniedList = await staff3.agent.get(`/api/v1/filings/${seeds.ids.filingPrepId}/tasks`);
    expect(deniedList.status).toBe(403);

    // Staff cannot assign to another team member
    const assignOther = await staff1.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff1.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'Assigned elsewhere',
        assignedToId: seeds.ids.sp2Id,
      });
    expect(assignOther.status).toBe(403);

    // Staff creates self-assigned task cleanly
    const created = await staff1.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff1.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'Staff-owned reconciliation',
      });
    expect(created.status).toBe(201);
    const t = created.body.data.task;
    expect(t.assignedToId).toBe(seeds.ids.sp1Id);

    // Non-responsible assigned client staff (staff2) can read, but cannot edit or transition
    const staff2Read = await staff2.agent.get(`/api/v1/tasks/${t.id}`);
    expect(staff2Read.status).toBe(200);
    expect(staff2Read.body.data.task.isAssignedToMe).toBe(false);
    expect(staff2Read.body.data.task.availableTransitions).toEqual([]);

    const staff2Patch = await staff2.agent
      .patch(`/api/v1/tasks/${t.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff2.csrf)
      .send({ expectedUpdatedAt: t.updatedAt, priority: 'HIGH' });
    expect(staff2Patch.status).toBe(403);

    // Staff1 (creator + assignee) can cancel while parent filing permits staff operational work
    const cancelled = await staff1.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff1.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: t.updatedAt,
        toStatus: 'CANCELLED',
        reason: 'Created by mistake',
      });
    expect(cancelled.status).toBe(200);

    // Staff cannot create tasks under UNDER_CA_REVIEW filing
    const lockedCreate = await staff1.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staff1.csrf)
      .send({
        filingId: seeds.ids.filingReviewId,
        title: 'Should block during CA review',
      });
    expect(lockedCreate.status).toBe(403);
    expect(lockedCreate.body.error.code).toBe('FILING_LOCKED_FOR_STAFF_EDIT');
  });

  it('handles CLOSED parent filing cleanup (including BLOCKED -> DONE under COMPLETED, denied under CANCELLED) & stale conflicts', async () => {
    const admin = await loginAs(app, 'admin@firm.test');

    // Create task under active IN_PREPARATION filing and mark BLOCKED
    const created = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        filingId: seeds.ids.filingPrepId,
        title: 'Bank verification check',
        assignedToId: seeds.ids.sp1Id,
      });
    expect(created.status).toBe(201);
    const taskId = created.body.data.task.id;

    // Stale expectedUpdatedAt rejected
    const stalePatch = await admin.agent
      .patch(`/api/v1/tasks/${taskId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({ expectedUpdatedAt: '2020-01-01T00:00:00.000Z', priority: 'URGENT' });
    expect(stalePatch.status).toBe(409);
    expect(stalePatch.body.error.code).toBe('STALE_TASK_CONFLICT');

    // Transition to BLOCKED
    const blocked = await admin.agent
      .post(`/api/v1/tasks/${taskId}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: created.body.data.task.updatedAt,
        toStatus: 'BLOCKED',
        reason: 'Waiting for bank confirmation',
      });
    expect(blocked.status).toBe(200);

    // Ordinary BLOCKED -> DONE must fail
    const directDone = await admin.agent
      .post(`/api/v1/tasks/${taskId}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'BLOCKED',
        expectedUpdatedAt: blocked.body.data.task.updatedAt,
        toStatus: 'DONE',
      });
    expect(directDone.status).toBe(409);
    expect(directDone.body.error.code).toBe('INVALID_TASK_TRANSITION');

    // Simulate parent filing becoming CANCELLED -> BLOCKED -> DONE rejected, BLOCKED -> CANCELLED allowed
    store.filings.get(seeds.ids.filingPrepId).status = 'CANCELLED';
    const doneOnCancelled = await admin.agent
      .post(`/api/v1/tasks/${taskId}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'BLOCKED',
        expectedUpdatedAt: blocked.body.data.task.updatedAt,
        toStatus: 'DONE',
        reason: 'Should fail on cancelled filing',
      });
    expect(doneOnCancelled.status).toBe(409);
    expect(doneOnCancelled.body.error.code).toBe('PARENT_FILING_CANCELLED');

    // Simulate parent filing becoming COMPLETED -> BLOCKED -> DONE with mandatory cleanup reason allowed!
    store.filings.get(seeds.ids.filingPrepId).status = 'COMPLETED';
    const cleanupDone = await admin.agent
      .post(`/api/v1/tasks/${taskId}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'BLOCKED',
        expectedUpdatedAt: blocked.body.data.task.updatedAt,
        toStatus: 'DONE',
        reason: 'Resolved offline before filing completion',
      });
    expect(cleanupDone.status).toBe(200);
    expect(cleanupDone.body.data.task.status).toBe('DONE');
    expect(cleanupDone.body.data.task.completedAt).toBeTruthy();

    // Creation blocked on COMPLETED filing
    const createOnCompleted = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({ filingId: seeds.ids.filingCompletedId, title: 'Late task' });
    expect(createOnCompleted.status).toBe(409);
    expect(createOnCompleted.body.error.code).toBe('PARENT_FILING_COMPLETED');

    // Activity history sanitized
    const histRes = await admin.agent.get(`/api/v1/tasks/${taskId}/history`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history.length).toBe(3);
    expect(histRes.body.data.history[2].details.cleanupMode).toBe(true);
    expect(histRes.body.data.history[0].ipAddress).toBeUndefined();
  });

  it('enforces immutable parent links, STALE_STATUS_CONFLICT, inactive-client cleanup, 0% cancelled completion, and reopen auto-unassign', async () => {
    const admin = await loginAs(app, 'admin@firm.test');
    const staff1 = await loginAs(app, 'staff1@firm.test');

    // Create standalone task assigned to sp1
    const created = await admin.agent
      .post('/api/v1/tasks')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        clientId: seeds.ids.client1Id,
        title: 'Reopen & Unassign Check',
        assignedToId: seeds.ids.sp1Id,
      });
    expect(created.status).toBe(201);
    const t = created.body.data.task;

    // Client and filing relationships remain immutable on PATCH
    const mutateClient = await admin.agent
      .patch(`/api/v1/tasks/${t.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({ expectedUpdatedAt: t.updatedAt, clientId: seeds.ids.clientInactiveId });
    expect(mutateClient.status).toBe(400);

    // STALE_STATUS_CONFLICT rejected when expectedCurrentStatus mismatches
    const staleStatus = await admin.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'IN_PROGRESS',
        expectedUpdatedAt: t.updatedAt,
        toStatus: 'DONE',
      });
    expect(staleStatus.status).toBe(409);
    expect(staleStatus.body.error.code).toBe('STALE_STATUS_CONFLICT');

    // Cancel task while assigned to sp1
    const cancelled = await admin.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: t.updatedAt,
        toStatus: 'CANCELLED',
        reason: 'Temporarily paused',
      });
    expect(cancelled.status).toBe(200);

    // Cancelled-only client task scope returns 0% completionPercentage and 0 overdue
    const emptyProgress = await admin.agent.get(`/api/v1/clients/${seeds.ids.client1Id}/tasks`);
    expect(emptyProgress.status).toBe(200);
    expect(emptyProgress.body.data.counts.completionPercentage).toBe(0);
    expect(emptyProgress.body.data.counts.overdue).toBe(0);

    // Deactivate/suspend sp1 while task is CANCELLED -> ADMIN reopen auto-clears assignedToId cleanly + records audit
    store.users.get(seeds.ids.staff1UserId).status = 'SUSPENDED';
    const reopened = await admin.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'CANCELLED',
        expectedUpdatedAt: cancelled.body.data.task.updatedAt,
        toStatus: 'TODO',
        reason: 'Client resumed project',
      });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.task.status).toBe('TODO');
    expect(reopened.body.data.task.assignedToId).toBeNull();
    const lastEntry = reopened.body.data.task.activityHistory.at(-1);
    expect(lastEntry.details.clearedIneligibleAssigneeId).toBe(seeds.ids.sp1Id);
    expect(lastEntry.summary).toContain('cleared ineligible assignee');

    // Client becomes INACTIVE -> STAFF loses access (403); ADMIN cannot complete (409) but can cleanup cancel (200)
    store.users.get(seeds.ids.staff1UserId).status = 'ACTIVE';
    store.clients.get(seeds.ids.client1Id).status = 'INACTIVE';

    const staffReadInactive = await staff1.agent.get(`/api/v1/tasks/${t.id}`);
    expect(staffReadInactive.status).toBe(403);

    const adminCompleteInactive = await admin.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: reopened.body.data.task.updatedAt,
        toStatus: 'DONE',
      });
    expect(adminCompleteInactive.status).toBe(409);
    expect(adminCompleteInactive.body.error.code).toBe('CLIENT_INACTIVE');

    const adminCancelInactive = await admin.agent
      .post(`/api/v1/tasks/${t.id}/transition`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', admin.csrf)
      .send({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: reopened.body.data.task.updatedAt,
        toStatus: 'CANCELLED',
        reason: 'Client deactivated',
      });
    expect(adminCancelInactive.status).toBe(200);
    expect(adminCancelInactive.body.data.task.status).toBe('CANCELLED');
  });
});
