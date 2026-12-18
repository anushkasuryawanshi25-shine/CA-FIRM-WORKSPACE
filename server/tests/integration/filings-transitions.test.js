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

function buildTransitionStore(seedData) {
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
      findUnique: async ({ where }) =>
        where.id ? users.get(where.id) || null : [...users.values()].find((u) => u.email === where.email) || null,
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
      findMany: async ({ where = {}, include } = {}) =>
        [...filings.values()]
          .filter((f) => (!where.clientServiceId || f.clientServiceId === where.clientServiceId))
          .map((f) => hydrateFiling(f, include)),
      findUnique: async ({ where, include }) => hydrateFiling(filings.get(where.id) || null, include),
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
          .filter((h) => !where.filingId || h.filingId === where.filingId)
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
    state: { users, clients, services, checklistTemplates, clientServices, recurrenceRules, clientAssignments, filings, filingStatusHistory, auditLogs },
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

async function transitionCall(agent, csrf, filingId, body) {
  return agent
    .post(`/api/v1/filings/${filingId}/transition`)
    .set('Origin', env.CLIENT_URL)
    .set('X-CSRF-Token', csrf)
    .send(body);
}

describe('Phase 3B Batch 3 Part 4 — Filing State Machine Integration Tests (In-Memory Prisma)', () => {
  const password = 'ValidPassword#2026!';
  const ids = {
    admin1: '10000000-0000-4000-8000-000000000001',
    admin2: '10000000-0000-4000-8000-000000000002',
    staff1: '10000000-0000-4000-8000-000000000003',
    staff2: '10000000-0000-4000-8000-000000000004',
    clientUser: '10000000-0000-4000-8000-000000000005',
    sp1: '20000000-0000-4000-8000-000000000001',
    sp2: '20000000-0000-4000-8000-000000000002',
    cli1: '30000000-0000-4000-8000-000000000001',
    svcGst: '40000000-0000-4000-8000-000000000001',
    tplGst: '50000000-0000-4000-8000-000000000001',
    enr1: '60000000-0000-4000-8000-000000000001',
  };

  beforeEach(async () => {
    loginAccountLimiter.clearAll();
    const passwordHash = await bcrypt.hash(password, 4);
    store = buildTransitionStore({
      users: [
        { id: ids.admin1, email: 'admin1@firm.test', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE', passwordHash },
        { id: ids.admin2, email: 'admin2@firm.test', fullName: 'Partner Two', role: 'ADMIN', status: 'ACTIVE', passwordHash },
        { id: ids.staff1, email: 'staff1@firm.test', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE', passwordHash },
        { id: ids.staff2, email: 'staff2@firm.test', fullName: 'Staff Two', role: 'STAFF', status: 'ACTIVE', passwordHash },
        { id: ids.clientUser, email: 'client1@corp.test', fullName: 'Client User', role: 'CLIENT', status: 'ACTIVE', passwordHash },
      ],
      staffProfiles: [
        { id: ids.sp1, userId: ids.staff1, employeeCode: 'EMP-01', designation: 'Senior', department: 'GST', isAvailable: true },
        { id: ids.sp2, userId: ids.staff2, employeeCode: 'EMP-02', designation: 'Exec', department: 'Tax', isAvailable: true },
      ],
      clients: [
        { id: ids.cli1, clientCode: 'CLI-1', legalName: 'Apex Precision LLP', entityType: 'LLP', status: 'ACTIVE' },
      ],
      clientUsers: [{ id: 'cu-1', clientId: ids.cli1, userId: ids.clientUser, isActive: true }],
      clientAssignments: [
        { id: 'asgn-1', clientId: ids.cli1, staffProfileId: ids.sp1, assignmentRole: 'PRIMARY', isActive: true },
        { id: 'asgn-2', clientId: ids.cli1, staffProfileId: ids.sp2, assignmentRole: 'SECONDARY', isActive: true },
      ],
      services: [
        { id: ids.svcGst, code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
      ],
      checklistTemplates: [
        { id: ids.tplGst, serviceId: ids.svcGst, name: 'GSTR-3B Pack', isDefaultForService: true, isActive: true },
      ],
      clientServices: [
        { id: ids.enr1, clientId: ids.cli1, serviceId: ids.svcGst, checklistTemplateId: ids.tplGst, status: 'ACTIVE', isActive: true, startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: null },
      ],
      recurrenceRules: [{ id: 'rr-1', clientServiceId: ids.enr1, frequency: 'MONTHLY', isActive: true }],
    });

    installPrismaSpy(store.api);
    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('executes complete lifecycle CREATED -> COMPLETED with manual confirmations, reviewer preservation, historical survival, and CLIENT redaction', async () => {
    const admin1Agent = request.agent(app);
    const admin2Agent = request.agent(app);
    const staff1Agent = request.agent(app);
    const staff2Agent = request.agent(app);
    const clientAgent = request.agent(app);

    const { csrf: adm1Csrf } = await loginAs(admin1Agent, 'admin1@firm.test', password);
    const { csrf: adm2Csrf } = await loginAs(admin2Agent, 'admin2@firm.test', password);
    const { csrf: stf1Csrf } = await loginAs(staff1Agent, 'staff1@firm.test', password);
    const { csrf: stf2Csrf } = await loginAs(staff2Agent, 'staff2@firm.test', password);
    const { csrf: cliCsrf } = await loginAs(clientAgent, 'client1@corp.test', password);

    const createRes = await admin1Agent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adm1Csrf)
      .send({
        clientServiceId: ids.enr1,
        filingPeriodKey: '2026-10',
        internalDueDate: '2026-11-10',
        statutoryDueDate: '2026-11-20',
        assignedStaffId: ids.sp1,
        reviewerAdminId: ids.admin1,
      });
    expect(createRes.status).toBe(201);
    let current = createRes.body.data.filing;

    // PATCH cannot directly change status
    const directPatchStatus = await admin1Agent
      .patch(`/api/v1/filings/${current.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adm1Csrf)
      .send({ expectedUpdatedAt: current.updatedAt, status: 'AWAITING_DOCUMENTS' });
    expect(directPatchStatus.status).toBe(400);

    // Non-responsible assigned staff (sp2) cannot transition even when assigned to client
    expect(
      (
        await transitionCall(staff2Agent, stf2Csrf, current.id, {
          expectedCurrentStatus: current.status,
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'AWAITING_DOCUMENTS',
        })
      ).status
    ).toBe(403);

    // 1. CREATED -> AWAITING_DOCUMENTS (responsible staff)
    let tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'AWAITING_DOCUMENTS',
      reason: 'Requesting sales register from client',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.status).toBe('AWAITING_DOCUMENTS');

    // 2. AWAITING_DOCUMENTS -> READY_FOR_PREPARATION (requires confirmDocumentReadiness: true)
    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'AWAITING_DOCUMENTS',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'READY_FOR_PREPARATION',
      confirmDocumentReadiness: true,
      reason: 'All invoices and GSTR-2B reconciled manually',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    // 3. READY_FOR_PREPARATION -> IN_PREPARATION
    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'READY_FOR_PREPARATION',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'IN_PREPARATION',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    // Pause enrollment mid-lifecycle: existing active filing MUST stay transitionable cleanly!
    store.state.clientServices.get(ids.enr1).status = 'PAUSED';
    store.state.clientServices.get(ids.enr1).isActive = false;

    // 4. IN_PREPARATION -> UNDER_CA_REVIEW (requires confirmPreparationComplete: true)
    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'IN_PREPARATION',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'UNDER_CA_REVIEW',
      confirmPreparationComplete: true,
      reason: 'Draft return prepared and checked',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    // 5. Multiple correction cycles: admin2 rejects -> staff reworks -> admin2 approves, preserving reviewerAdminId = admin1
    tr = await transitionCall(admin2Agent, adm2Csrf, current.id, {
      expectedCurrentStatus: 'UNDER_CA_REVIEW',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'CORRECTION_REQUIRED',
      reason: 'Re-verify HSN summary totals',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.reviewerAdminId).toBe(ids.admin1);
    expect(tr.body.data.historyEntry.changedBy.id).toBe(ids.admin2);

    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'CORRECTION_REQUIRED',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'IN_PREPARATION',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'IN_PREPARATION',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'UNDER_CA_REVIEW',
      confirmPreparationComplete: true,
      reason: 'HSN totals corrected',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    // 6. UNDER_CA_REVIEW -> READY_TO_FILE (CA approval by admin2 preserves designated reviewer admin1)
    tr = await transitionCall(admin2Agent, adm2Csrf, current.id, {
      expectedCurrentStatus: 'UNDER_CA_REVIEW',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'READY_TO_FILE',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.reviewerAdminId).toBe(ids.admin1);

    // 7. READY_TO_FILE -> FILED (ADMIN only, confirmExternalSubmission: true, explicit past filedAt)
    expect(
      (
        await transitionCall(staff1Agent, stf1Csrf, current.id, {
          expectedCurrentStatus: 'READY_TO_FILE',
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'FILED',
          confirmExternalSubmission: true,
          reason: 'Staff cannot mark filed',
        })
      ).status
    ).toBe(403);

    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'READY_TO_FILE',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'FILED',
      confirmExternalSubmission: true,
      filedAt: '2026-11-18',
      reason: 'Filed GSTR-3B on GST portal (ARN recorded externally)',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.filedAt.slice(0, 10)).toBe('2026-11-18');

    // FILED -> CORRECTION_REQUIRED explicitly blocked
    expect(
      (
        await transitionCall(admin1Agent, adm1Csrf, current.id, {
          expectedCurrentStatus: 'FILED',
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'CORRECTION_REQUIRED',
          reason: 'Not allowed',
        })
      ).status
    ).toBe(409);

    // 8. FILED -> COMPLETED preserves original filedAt and sets completedAt
    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'FILED',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'COMPLETED',
      confirmFilingWorkComplete: true,
      reason: 'Engagement closed',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.status).toBe('COMPLETED');
    expect(current.filedAt.slice(0, 10)).toBe('2026-11-18');
    expect(current.completedAt).toBeTruthy();
    expect(current.availableTransitions).toEqual([]);

    // Terminal state COMPLETED rejects any further transitions & metadata edits
    expect(
      (
        await transitionCall(admin1Agent, adm1Csrf, current.id, {
          expectedCurrentStatus: 'COMPLETED',
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'CREATED',
          reason: 'Reopen terminal',
        })
      ).status
    ).toBe(409);

    // CLIENT cannot transition and receives redacted detail + history without availableTransitions
    expect(
      (
        await transitionCall(clientAgent, cliCsrf, current.id, {
          expectedCurrentStatus: 'COMPLETED',
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'CREATED',
        })
      ).status
    ).toBe(403);

    const cliDetail = await clientAgent.get(`/api/v1/filings/${current.id}`);
    expect(cliDetail.status).toBe(200);
    expect(cliDetail.body.data.filing.filedAt.slice(0, 10)).toBe('2026-11-18');
    expect(cliDetail.body.data.filing.completedAt).toBeTruthy();
    expect(cliDetail.body.data.filing).not.toHaveProperty('availableTransitions');
    expect(cliDetail.body.data.filing).not.toHaveProperty('notes');
    expect(cliDetail.body.data.filing.statusHistory.length).toBeGreaterThanOrEqual(10);
    expect(cliDetail.body.data.filing.statusHistory[0]).not.toHaveProperty('reason');
  });

  it('enforces hold/resume, active assignment recovery, cancellation & controlled reopening eligibility', async () => {
    const admin1Agent = request.agent(app);
    const staff1Agent = request.agent(app);
    const { csrf: adm1Csrf } = await loginAs(admin1Agent, 'admin1@firm.test', password);
    const { csrf: stf1Csrf } = await loginAs(staff1Agent, 'staff1@firm.test', password);

    const created = (
      await admin1Agent
        .post('/api/v1/filings')
        .set('Origin', env.CLIENT_URL)
        .set('X-CSRF-Token', adm1Csrf)
        .send({
          clientServiceId: ids.enr1,
          filingPeriodKey: '2026-11',
          internalDueDate: '2026-12-10',
          statutoryDueDate: '2026-12-20',
          assignedStaffId: ids.sp1,
        })
    ).body.data.filing;

    // Direct CREATED -> READY_FOR_PREPARATION requires reason (bypass docs)
    expect(
      (
        await transitionCall(staff1Agent, stf1Csrf, created.id, {
          expectedCurrentStatus: 'CREATED',
          expectedUpdatedAt: created.updatedAt,
          toStatus: 'READY_FOR_PREPARATION',
        })
      ).status
    ).toBe(400);

    let tr = await transitionCall(staff1Agent, stf1Csrf, created.id, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: created.updatedAt,
      toStatus: 'READY_FOR_PREPARATION',
      reason: 'Nil return requires no client documents',
    });
    expect(tr.status).toBe(200);
    let current = tr.body.data.filing;

    // Auto-assign reviewer on UNDER_CA_REVIEW if reviewerAdminId was initially null
    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'READY_FOR_PREPARATION',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'IN_PREPARATION',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    tr = await transitionCall(staff1Agent, stf1Csrf, current.id, {
      expectedCurrentStatus: 'IN_PREPARATION',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'UNDER_CA_REVIEW',
      confirmPreparationComplete: true,
      reason: 'Ready for review',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    // Hold UNDER_CA_REVIEW -> STAFF cannot resume, ADMIN can hold/resume or cancel even if sp1 assignment revoked!
    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'UNDER_CA_REVIEW',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'ON_HOLD',
      reason: 'Partner away for audit',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.previousActiveStatus).toBe('UNDER_CA_REVIEW');

    // Revoke sp1 assignment: resume to UNDER_CA_REVIEW blocked until reassigned; ADMIN can still CANCEL!
    store.state.clientAssignments.get('asgn-1').isActive = false;

    const blockedResume = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'ON_HOLD',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'UNDER_CA_REVIEW',
      reason: 'Attempt resume with revoked staff',
    });
    expect(blockedResume.status).toBe(409);
    expect(blockedResume.body.error.code).toBe('INVALID_STAFF_ASSIGNMENT');

    // ADMIN reassigns sp2, resumes UNDER_CA_REVIEW, approves with auto-assigned reviewerAdminId = admin1, then cancels
    const reassignRes = await admin1Agent
      .patch(`/api/v1/filings/${current.id}`)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adm1Csrf)
      .send({ expectedUpdatedAt: current.updatedAt, assignedStaffId: ids.sp2 });
    expect(reassignRes.status).toBe(200);
    current = reassignRes.body.data.filing;

    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'ON_HOLD',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'UNDER_CA_REVIEW',
      reason: 'Reassigned to active staff sp2 and resumed review',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;

    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'UNDER_CA_REVIEW',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'READY_TO_FILE',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.reviewerAdminId).toBe(ids.admin1); // auto-assigned acting ADMIN

    tr = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'READY_TO_FILE',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Client closed GSTIN mid-month',
    });
    expect(tr.status).toBe(200);
    current = tr.body.data.filing;
    expect(current.cancelledAt).toBeTruthy();

    // Reopen blocked if enrollment is paused
    store.state.clientServices.get(ids.enr1).status = 'PAUSED';
    expect(
      (
        await transitionCall(admin1Agent, adm1Csrf, current.id, {
          expectedCurrentStatus: 'CANCELLED',
          expectedUpdatedAt: current.updatedAt,
          toStatus: 'CREATED',
          reason: 'Reopen attempt while paused',
        })
      ).status
    ).toBe(409);

    // Reopen allowed even if enrollment frequency switched MONTHLY -> QUARTERLY as long as non-overlapping & within dates
    store.state.clientServices.get(ids.enr1).status = 'ACTIVE';
    store.state.recurrenceRules.get('rr-1').frequency = 'QUARTERLY';

    const overlapFiling = await admin1Agent
      .post('/api/v1/filings')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adm1Csrf)
      .send({
        clientServiceId: ids.enr1,
        filingPeriodKey: 'FY2026-27-Q3',
        internalDueDate: '2027-01-10',
        statutoryDueDate: '2027-01-20',
      });
    expect(overlapFiling.status).toBe(201);

    // Overlapping Q3 (Oct-Dec) blocks reopening cancelled 2026-11
    const reopenOverlap = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'CREATED',
      reason: 'Reopen overlapping attempt',
    });
    expect(reopenOverlap.status).toBe(409);
    expect(reopenOverlap.body.error.code).toBe('OVERLAPPING_FILING_PERIOD');

    // Cancel overlapping Q3 -> now 2026-11 reopens cleanly keeping its original MONTHLY key!
    await transitionCall(admin1Agent, adm1Csrf, overlapFiling.body.data.filing.id, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: overlapFiling.body.data.filing.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Cancel Q3 to restore Nov monthly filing',
    });

    const reopenOk = await transitionCall(admin1Agent, adm1Csrf, current.id, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: current.updatedAt,
      toStatus: 'CREATED',
      reason: 'GSTIN reopened',
    });
    expect(reopenOk.status).toBe(200);
    expect(reopenOk.body.data.filing.status).toBe('CREATED');
    expect(reopenOk.body.data.filing.filingPeriodKey).toBe('2026-11');
    expect(reopenOk.body.data.filing.cancelledAt).toBeNull();
  });
});
