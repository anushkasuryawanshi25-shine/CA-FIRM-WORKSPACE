import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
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

function buildPhase4AStore(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map(seedData.clients.map((c) => [c.id, { ...c }]));
  const clientUsers = new Map(seedData.clientUsers.map((cu) => [cu.id, { ...cu }]));
  const clientAssignments = new Map(seedData.clientAssignments.map((ca) => [ca.id, { ...ca }]));
  const services = new Map(seedData.services.map((s) => [s.id, { ...s }]));
  const checklistTemplates = new Map(seedData.checklistTemplates.map((t) => [t.id, { ...t }]));
  const checklistItems = new Map(seedData.checklistItems.map((i) => [i.id, { ...i }]));
  const clientServices = new Map(seedData.clientServices.map((cs) => [cs.id, { ...cs }]));
  const filings = new Map(seedData.filings.map((f) => [f.id, { ...f }]));
  const filingStatusHistory = new Map();
  const documentRequests = new Map();
  const requestItems = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();
  const auditLogs = [];
  let seq = 0;

  function hydrateDocumentRequest(r) {
    const client = clients.get(r.clientId) || null;
    const filing = r.filingId ? filings.get(r.filingId) || null : null;
    const assignedStaff = r.assignedStaffId ? staffProfiles.get(r.assignedStaffId) || null : null;
    const tpl = r.checklistTemplateId ? checklistTemplates.get(r.checklistTemplateId) || null : null;
    const createdBy = users.get(r.createdById) || null;

    const activeAssignments = [...clientAssignments.values()]
      .filter((a) => a.clientId === r.clientId && a.isActive)
      .map((a) => {
        const sp = staffProfiles.get(a.staffProfileId);
        return {
          ...a,
          staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null,
        };
      });

    const items = [...requestItems.values()]
      .filter((i) => i.documentRequestId === r.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || new Date(a.createdAt) - new Date(b.createdAt))
      .map((i) => ({
        ...i,
        checklistItem: i.checklistItemId && checklistItems.has(i.checklistItemId)
          ? {
              id: checklistItems.get(i.checklistItemId).id,
              templateId: checklistItems.get(i.checklistItemId).templateId,
              title: checklistItems.get(i.checklistItemId).title,
            }
          : null,
      }));

    return {
      ...r,
      client: client
        ? {
            id: client.id,
            clientCode: client.clientCode,
            legalName: client.legalName,
            status: client.status,
            assignments: activeAssignments,
          }
        : null,
      filing: filing
        ? {
            id: filing.id,
            filingPeriodKey: filing.filingPeriodKey,
            periodLabel: filing.periodLabel,
            financialYear: filing.financialYear,
            status: filing.status,
            assignedStaffId: filing.assignedStaffId || null,
            statutoryDueDate: filing.statutoryDueDate,
            service: services.get(filing.serviceId) || null,
          }
        : null,
      assignedStaff: assignedStaff
        ? {
            id: assignedStaff.id,
            employeeCode: assignedStaff.employeeCode,
            designation: assignedStaff.designation,
            user: users.get(assignedStaff.userId) || null,
          }
        : null,
      checklistTemplate: tpl
        ? {
            id: tpl.id,
            name: tpl.name,
            serviceId: tpl.serviceId,
            isActive: tpl.isActive,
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
      items,
    };
  }

  function hydrateFiling(f) {
    const client = clients.get(f.clientId) || null;
    const service = services.get(f.serviceId) || null;
    const enrollment = clientServices.get(f.clientServiceId) || null;
    const assignedStaff = f.assignedStaffId ? staffProfiles.get(f.assignedStaffId) || null : null;
    const reviewerAdmin = f.reviewerAdminId ? users.get(f.reviewerAdminId) || null : null;
    const createdBy = users.get(f.createdById) || null;
    const history = [...filingStatusHistory.values()]
      .filter((h) => h.filingId === f.id)
      .map((h) => ({ ...h, changedBy: users.get(h.changedById) || null }));

    return {
      ...f,
      client,
      service,
      clientService: enrollment ? { ...enrollment, recurrenceRule: null } : null,
      checklistTemplate: f.checklistTemplateId ? checklistTemplates.get(f.checklistTemplateId) || null : null,
      assignedStaff: assignedStaff
        ? { ...assignedStaff, user: users.get(assignedStaff.userId) || null }
        : null,
      reviewerAdmin,
      createdBy,
      statusHistory: history,
    };
  }

  function matchDocRequestWhere(r, where = {}) {
    if (!where || Object.keys(where).length === 0) return true;
    if (where.AND) return where.AND.every((c) => matchDocRequestWhere(r, c));
    if (where.OR) return where.OR.some((c) => matchDocRequestWhere(r, c));

    if (where.id) {
      if (typeof where.id === 'string' && r.id !== where.id) return false;
      if (where.id?.in && !where.id.in.includes(r.id)) return false;
    }
    if (where.clientId && r.clientId !== where.clientId) return false;
    if (where.createdById && r.createdById !== where.createdById) return false;

    if (where.filingId !== undefined) {
      if (where.filingId === null && r.filingId !== null) return false;
      else if (where.filingId?.not === null && r.filingId === null) return false;
      else if (typeof where.filingId === 'string' && r.filingId !== where.filingId) return false;
    }

    if (where.assignedStaffId !== undefined) {
      if (where.assignedStaffId === null && r.assignedStaffId !== null) return false;
      else if (typeof where.assignedStaffId === 'string' && r.assignedStaffId !== where.assignedStaffId) return false;
    }

    if (where.status && !matchString(r.status, where.status)) return false;
    if (where.dueDate !== undefined) {
      if (where.dueDate === null) {
        if (r.dueDate !== null) return false;
      } else {
        const dd = r.dueDate ? new Date(r.dueDate).getTime() : null;
        if (where.dueDate.lt && (dd === null || !(dd < where.dueDate.lt.getTime()))) return false;
        if (where.dueDate.gte && (dd === null || !(dd >= where.dueDate.gte.getTime()))) return false;
      }
    }

    if (where.title && !matchString(r.title, where.title)) return false;
    if (where.instructions && !matchString(r.instructions, where.instructions)) return false;

    const client = clients.get(r.clientId);
    if (where.client) {
      if (where.client.status && !matchString(client?.status, where.client.status)) return false;
      if (where.client.clientCode && !matchString(client?.clientCode, where.client.clientCode)) return false;
      if (where.client.legalName && !matchString(client?.legalName, where.client.legalName)) return false;
      if (where.client.assignments?.some) {
        const some = where.client.assignments.some;
        const ok = [...clientAssignments.values()].some(
          (a) =>
            a.clientId === r.clientId &&
            (some.isActive === undefined || a.isActive === some.isActive) &&
            (!some.staffProfileId || a.staffProfileId === some.staffProfileId)
        );
        if (!ok) return false;
      }
      if (where.client.clientUsers?.some) {
        const some = where.client.clientUsers.some;
        const ok = [...clientUsers.values()].some(
          (cu) =>
            cu.clientId === r.clientId &&
            (some.isActive === undefined || cu.isActive === some.isActive) &&
            (!some.userId || cu.userId === some.userId)
        );
        if (!ok) return false;
      }
    }

    const filing = r.filingId ? filings.get(r.filingId) : null;
    if (where.filing) {
      if (!filing) return false;
      const svc = services.get(filing.serviceId);
      if (where.filing.filingPeriodKey && !matchString(filing.filingPeriodKey, where.filing.filingPeriodKey)) return false;
      if (where.filing.periodLabel && !matchString(filing.periodLabel, where.filing.periodLabel)) return false;
      if (where.filing.service?.code && !matchString(svc?.code, where.filing.service.code)) return false;
      if (where.filing.service?.name && !matchString(svc?.name, where.filing.service.name)) return false;
    }

    if (where.items?.some?.title) {
      const items = [...requestItems.values()].filter((i) => i.documentRequestId === r.id);
      if (!items.some((i) => matchString(i.title, where.items.some.title))) return false;
    }

    return true;
  }

  const db = {
    user: {
      findUnique: async ({ where }) => {
        const u = where.id ? users.get(where.id) : [...users.values()].find((x) => x.email === where.email);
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
        const sp = where.id ? staffProfiles.get(where.id) : [...staffProfiles.values()].find((x) => x.userId === where.userId);
        return sp ? { ...sp } : null;
      },
    },
    client: {
      findUnique: async ({ where }) => (clients.has(where.id) ? { ...clients.get(where.id) } : null),
    },
    service: {
      findUnique: async ({ where }) => (services.has(where.id) ? { ...services.get(where.id) } : null),
    },
    clientService: {
      findUnique: async ({ where }) => (clientServices.has(where.id) ? { ...clientServices.get(where.id) } : null),
    },
    checklistTemplate: {
      findUnique: async ({ where }) => (checklistTemplates.has(where.id) ? { ...checklistTemplates.get(where.id) } : null),
    },
    checklistItem: {
      findMany: async ({ where }) =>
        [...checklistItems.values()]
          .filter((ci) => (!where?.templateId || ci.templateId === where.templateId))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      findFirst: async ({ where }) =>
        [...checklistItems.values()].find(
          (ci) => (!where.id || ci.id === where.id) && (!where.templateId || ci.templateId === where.templateId)
        ) || null,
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
      findMany: async ({ where }) =>
        [...clientAssignments.values()].filter(
          (a) =>
            (!where?.clientId || a.clientId === where.clientId) &&
            (where?.isActive === undefined || a.isActive === where.isActive)
        ),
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
        return include ? hydrateFiling(f) : { ...f };
      },
      findMany: async ({ where }) => {
        return [...filings.values()].filter((f) => {
          if (where?.clientServiceId && f.clientServiceId !== where.clientServiceId) return false;
          if (where?.status?.not && f.status === where.status.not) return false;
          if (where?.id?.not && f.id === where.id.not) return false;
          return true;
        });
      },
      update: async ({ where, data }) => {
        const f = filings.get(where.id);
        Object.assign(f, data);
        return hydrateFiling(f);
      },
    },
    filingStatusHistory: {
      create: async ({ data }) => {
        const entry = {
          id: crypto.randomUUID(),
          ...data,
          createdAt: new Date(),
        };
        filingStatusHistory.set(entry.id, entry);
        return { ...entry, changedBy: users.get(entry.changedById) || null };
      },
      findMany: async ({ where }) =>
        [...filingStatusHistory.values()]
          .filter((h) => h.filingId === where.filingId)
          .map((h) => ({ ...h, changedBy: users.get(h.changedById) || null })),
    },
    documentRequest: {
      findUnique: async ({ where }) => {
        const r = documentRequests.get(where.id);
        return r ? hydrateDocumentRequest(r) : null;
      },
      findMany: async ({ where, skip = 0, take = 50 }) => {
        const rows = [...documentRequests.values()].filter((r) => matchDocRequestWhere(r, where));
        rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return rows.slice(skip, skip + take).map(hydrateDocumentRequest);
      },
      count: async ({ where }) => [...documentRequests.values()].filter((r) => matchDocRequestWhere(r, where)).length,
      create: async ({ data }) => {
        seq += 1;
        const now = new Date(Date.now() + seq);
        const id = crypto.randomUUID();
        const rec = {
          id,
          clientId: data.clientId,
          filingId: data.filingId ?? null,
          assignedStaffId: data.assignedStaffId ?? null,
          checklistTemplateId: data.checklistTemplateId ?? null,
          title: data.title,
          instructions: data.instructions ?? null,
          dueDate: data.dueDate ?? null,
          status: data.status || 'OPEN',
          cancelledAt: data.cancelledAt ?? null,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
        };
        documentRequests.set(id, rec);

        for (const itemData of data.items?.create || []) {
          seq += 1;
          const itemId = crypto.randomUUID();
          const itemNow = new Date(Date.now() + seq);
          requestItems.set(itemId, {
            id: itemId,
            documentRequestId: id,
            checklistItemId: itemData.checklistItemId ?? null,
            title: itemData.title,
            description: itemData.description ?? null,
            acceptedFormats: itemData.acceptedFormats || 'pdf,jpg,jpeg,png,xlsx,csv',
            maxFileSizeMb: itemData.maxFileSizeMb ?? 15,
            dueDate: itemData.dueDate ?? null,
            isMandatory: itemData.isMandatory !== false,
            sortOrder: itemData.sortOrder ?? 0,
            status: itemData.status || 'REQUESTED',
            latestRejectionReason: null,
            acceptedAt: null,
            acceptedById: null,
            createdAt: itemNow,
            updatedAt: itemNow,
          });
        }
        return hydrateDocumentRequest(rec);
      },
      update: async ({ where, data }) => {
        const cur = documentRequests.get(where.id);
        Object.assign(cur, data);
        return hydrateDocumentRequest(cur);
      },
    },
    requestItem: {
      findMany: async ({ where }) => {
        const rows = [...requestItems.values()].filter((i) => {
          if (where?.documentRequestId && i.documentRequestId !== where.documentRequestId) return false;
          if (where?.checklistItemId?.in) {
            if (!where.checklistItemId.in.includes(i.checklistItemId)) return false;
          }
          if (where?.documentRequest) {
            const dr = documentRequests.get(i.documentRequestId);
            if (!dr) return false;
            if (where.documentRequest.filingId && dr.filingId !== where.documentRequest.filingId) return false;
            if (where.documentRequest.status?.not && dr.status === where.documentRequest.status.not) return false;
            if (where.documentRequest.id?.not && dr.id === where.documentRequest.id.not) return false;
          }
          return true;
        });
        rows.sort((a, b) => a.sortOrder - b.sortOrder);
        return rows.map((i) => ({
          ...i,
          documentRequest: documentRequests.get(i.documentRequestId) || null,
        }));
      },
      create: async ({ data }) => {
        seq += 1;
        const now = new Date(Date.now() + seq);
        const id = crypto.randomUUID();
        const item = {
          id,
          documentRequestId: data.documentRequestId,
          checklistItemId: data.checklistItemId ?? null,
          title: data.title,
          description: data.description ?? null,
          acceptedFormats: data.acceptedFormats || 'pdf,jpg,jpeg,png,xlsx,csv',
          maxFileSizeMb: data.maxFileSizeMb ?? 15,
          dueDate: data.dueDate ?? null,
          isMandatory: data.isMandatory !== false,
          sortOrder: data.sortOrder ?? 0,
          status: data.status || 'REQUESTED',
          latestRejectionReason: null,
          acceptedAt: null,
          acceptedById: null,
          createdAt: now,
          updatedAt: now,
        };
        requestItems.set(id, item);
        return { ...item };
      },
      update: async ({ where, data }) => {
        const cur = requestItems.get(where.id);
        Object.assign(cur, data, { updatedAt: new Date() });
        return { ...cur };
      },
      delete: async ({ where }) => {
        requestItems.delete(where.id);
      },
    },
    authSession: {
      create: async ({ data }) => {
        const s = { id: crypto.randomUUID(), revokedAt: null, lastUsedAt: null, createdAt: new Date(), ...data };
        sessions.set(s.id, s);
        return { ...s };
      },
      findUnique: async ({ where }) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        return { ...s, user: users.get(s.userId) || null };
      },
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
        seq += 1;
        const entry = { id: crypto.randomUUID(), createdAt: new Date(Date.now() + seq), ...data };
        auditLogs.push(entry);
        return entry;
      },
      findMany: async ({ where }) => {
        return auditLogs
          .filter((l) => {
            if (where?.clientId && l.clientId !== where.clientId) return false;
            if (where?.action?.in && !where.action.in.includes(l.action)) return false;
            return true;
          })
          .map((l) => ({
            ...l,
            actor: l.actorUserId ? users.get(l.actorUserId) || null : null,
          }));
      },
    },
  };

  return {
    db,
    users,
    clients,
    clientAssignments,
    checklistTemplates,
    checklistItems,
    filings,
    documentRequests,
    requestItems,
    auditLogs,
  };
}

function attachStoreSpies(getStore) {
  vi.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb(getStore().db));
  const templateDb = getStore().db;
  for (const [key, delegate] of Object.entries(templateDb)) {
    if (!prisma[key]) continue;
    for (const method of Object.keys(delegate)) {
      if (typeof prisma[key][method] === 'function') {
        vi.spyOn(prisma[key], method).mockImplementation((...args) => getStore().db[key][method](...args));
      }
    }
  }
}

async function loginCookieAgent(app, email, password) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf-token');
  const csrfToken = csrfRes.body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('Origin', env.allowedOrigins[0])
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password });
  if (loginRes.status !== 200) {
    throw new Error(`Login failed (${loginRes.status}): ${JSON.stringify(loginRes.body)}`);
  }
  expect(loginRes.status).toBe(200);
  const csrfCookie = loginRes.headers['set-cookie']?.find((c) => c.startsWith(`${env.CSRF_COOKIE_NAME}=`));
  const activeCsrf = csrfCookie ? csrfCookie.split(';')[0].split('=')[1] : csrfToken;
  return { agent, csrfToken: activeCsrf };
}

describe('Phase 4A — Document Requests & Requirements Integration Tests', () => {
  const app = createApp();
  let store;
  let spiesAttached = false;
  let adminAuth;
  let staffAAuth;
  let staffBAuth;
  let clientAAuth;

  const IDS = {
    adminId: 'aaaa0000-0000-4000-8000-000000000001',
    staffAId: 'aaaa0000-0000-4000-8000-000000000002',
    staffBId: 'aaaa0000-0000-4000-8000-000000000003',
    clientAUserId: 'aaaa0000-0000-4000-8000-000000000004',
    clientBUserId: 'aaaa0000-0000-4000-8000-000000000005',
    staffASpId: 'bbbb0000-0000-4000-8000-000000000002',
    staffBSpId: 'bbbb0000-0000-4000-8000-000000000003',
    clientAId: 'cccc0000-0000-4000-8000-000000000001',
    clientBId: 'cccc0000-0000-4000-8000-000000000002',
    serviceId: 'dddd0000-0000-4000-8000-000000000001',
    genericTplId: 'eeee0000-0000-4000-8000-000000000001',
    serviceTplId: 'eeee0000-0000-4000-8000-000000000002',
    genericItemId: 'ffff0000-0000-4000-8000-000000000001',
    serviceItem1Id: 'ffff0000-0000-4000-8000-000000000002',
    serviceItem2Id: 'ffff0000-0000-4000-8000-000000000003',
    enrollmentId: '11110000-0000-4000-8000-000000000001',
    filingAssignedId: '22220000-0000-4000-8000-000000000001',
    filingUnassignedId: '22220000-0000-4000-8000-000000000002',
    filingHoldId: '22220000-0000-4000-8000-000000000003',
  };

  beforeEach(async () => {
    const hash = await bcrypt.hash('TestPass@2026!', 10);
    store = buildPhase4AStore({
      users: [
        { id: IDS.adminId, email: 'admin@firm.local', fullName: 'Firm Admin', role: 'ADMIN', status: 'ACTIVE', passwordHash: hash },
        { id: IDS.staffAId, email: 'staffa@firm.local', fullName: 'Staff Alpha', role: 'STAFF', status: 'ACTIVE', passwordHash: hash },
        { id: IDS.staffBId, email: 'staffb@firm.local', fullName: 'Staff Beta', role: 'STAFF', status: 'ACTIVE', passwordHash: hash },
        { id: IDS.clientAUserId, email: 'clienta@corp.local', fullName: 'Client A User', role: 'CLIENT', status: 'ACTIVE', passwordHash: hash },
        { id: IDS.clientBUserId, email: 'clientb@corp.local', fullName: 'Client B User', role: 'CLIENT', status: 'ACTIVE', passwordHash: hash },
      ],
      staffProfiles: [
        { id: IDS.staffASpId, userId: IDS.staffAId, employeeCode: 'STF-A', designation: 'Executive' },
        { id: IDS.staffBSpId, userId: IDS.staffBId, employeeCode: 'STF-B', designation: 'Executive' },
      ],
      clients: [
        { id: IDS.clientAId, clientCode: 'CA-A', legalName: 'Alpha Pvt Ltd', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
        { id: IDS.clientBId, clientCode: 'CA-B', legalName: 'Beta LLP', entityType: 'LLP', status: 'ACTIVE' },
      ],
      clientUsers: [
        { id: 'cu-1', clientId: IDS.clientAId, userId: IDS.clientAUserId, isActive: true },
        { id: 'cu-2', clientId: IDS.clientBId, userId: IDS.clientBUserId, isActive: true },
      ],
      clientAssignments: [
        { id: 'ca-1', clientId: IDS.clientAId, staffProfileId: IDS.staffASpId, assignmentRole: 'PRIMARY', isActive: true },
        { id: 'ca-2', clientId: IDS.clientAId, staffProfileId: IDS.staffBSpId, assignmentRole: 'SECONDARY', isActive: true },
      ],
      services: [
        { id: IDS.serviceId, code: 'GSTR3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', isActive: true },
      ],
      checklistTemplates: [
        { id: IDS.genericTplId, serviceId: null, name: 'Generic KYC', isDefaultForService: false, isActive: true },
        { id: IDS.serviceTplId, serviceId: IDS.serviceId, name: 'GSTR-3B Pack', isDefaultForService: true, isActive: true },
      ],
      checklistItems: [
        { id: IDS.genericItemId, templateId: IDS.genericTplId, title: 'PAN Copy', description: 'Signed PAN', acceptedFormats: 'pdf,jpg', isMandatory: true, sortOrder: 0 },
        { id: IDS.serviceItem1Id, templateId: IDS.serviceTplId, title: 'Sales Register', description: 'Monthly sales', acceptedFormats: 'xlsx,csv', isMandatory: true, sortOrder: 0 },
        { id: IDS.serviceItem2Id, templateId: IDS.serviceTplId, title: 'Credit Notes', description: 'Optional adjustments', acceptedFormats: 'pdf,xlsx', isMandatory: false, sortOrder: 1 },
      ],
      clientServices: [
        {
          id: IDS.enrollmentId,
          clientId: IDS.clientAId,
          serviceId: IDS.serviceId,
          checklistTemplateId: IDS.serviceTplId,
          status: 'ACTIVE',
          isActive: true,
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: null,
        },
      ],
      filings: [
        {
          id: IDS.filingAssignedId,
          clientId: IDS.clientAId,
          serviceId: IDS.serviceId,
          clientServiceId: IDS.enrollmentId,
          checklistTemplateId: IDS.serviceTplId,
          assignedStaffId: IDS.staffASpId,
          reviewerAdminId: IDS.adminId,
          filingPeriodKey: '2026-12',
          periodLabel: 'December 2026',
          financialYear: 'FY 2026-27',
          status: 'AWAITING_DOCUMENTS',
          internalDueDate: new Date('2027-01-10T00:00:00.000Z'),
          statutoryDueDate: new Date('2027-01-20T00:00:00.000Z'),
          createdById: IDS.adminId,
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          id: IDS.filingUnassignedId,
          clientId: IDS.clientAId,
          serviceId: IDS.serviceId,
          clientServiceId: IDS.enrollmentId,
          checklistTemplateId: null,
          assignedStaffId: null,
          reviewerAdminId: IDS.adminId,
          filingPeriodKey: '2026-11',
          periodLabel: 'November 2026',
          financialYear: 'FY 2026-27',
          status: 'CREATED',
          internalDueDate: new Date('2026-12-10T00:00:00.000Z'),
          statutoryDueDate: new Date('2026-12-20T00:00:00.000Z'),
          createdById: IDS.adminId,
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
        {
          id: IDS.filingHoldId,
          clientId: IDS.clientAId,
          serviceId: IDS.serviceId,
          clientServiceId: IDS.enrollmentId,
          checklistTemplateId: null,
          assignedStaffId: IDS.staffASpId,
          reviewerAdminId: IDS.adminId,
          filingPeriodKey: '2026-10',
          periodLabel: 'October 2026',
          financialYear: 'FY 2026-27',
          status: 'ON_HOLD',
          previousActiveStatus: 'AWAITING_DOCUMENTS',
          internalDueDate: new Date('2026-11-10T00:00:00.000Z'),
          statutoryDueDate: new Date('2026-11-20T00:00:00.000Z'),
          createdById: IDS.adminId,
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
    });
    if (!spiesAttached) {
      attachStoreSpies(() => store);
      spiesAttached = true;
    }

    adminAuth = await loginCookieAgent(app, 'admin@firm.local', 'TestPass@2026!');
    staffAAuth = await loginCookieAgent(app, 'staffa@firm.local', 'TestPass@2026!');
    staffBAuth = await loginCookieAgent(app, 'staffb@firm.local', 'TestPass@2026!');
    clientAAuth = await loginCookieAgent(app, 'clienta@corp.local', 'TestPass@2026!');
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('enforces Staff-only creation, Admin 403 on routine mutations, shared-client read-only Staff B, and Client DTO redaction', async () => {
    // ADMIN cannot create a routine request
    const adminCreate = await adminAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'Admin Attempt',
        items: [{ title: 'PAN', isMandatory: true }],
      });
    expect(adminCreate.status).toBe(403);

    // CLIENT cannot create
    const clientCreate = await clientAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', clientAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'Client Attempt',
        items: [{ title: 'PAN', isMandatory: true }],
      });
    expect(clientCreate.status).toBe(403);

    // General request rejects service-specific template
    const badGeneralTpl = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        checklistTemplateId: IDS.serviceTplId,
        title: 'Wrong Template General',
        items: [{ checklistItemId: IDS.serviceItem1Id, title: 'Sales Register', isMandatory: true }],
      });
    expect(badGeneralTpl.status).toBe(400);
    expect(badGeneralTpl.body.error.code).toBe('INVALID_CHECKLIST_FOR_GENERAL_REQUEST');

    // Assigned Staff A creates a general request from GENERIC checklist template
    const createRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        checklistTemplateId: IDS.genericTplId,
        title: 'Onboarding KYC Docs',
        instructions: 'Please prepare KYC PDF.',
        dueDate: '2027-02-28',
        items: [
          {
            checklistItemId: IDS.genericItemId,
            title: 'PAN Copy (Snapshot)',
            acceptedFormats: 'pdf',
            maxFileSizeMb: 5,
            isMandatory: true,
          },
          {
            title: 'Board Resolution',
            isMandatory: false,
            acceptedFormats: 'pdf,docx',
            maxFileSizeMb: 10,
          },
        ],
      });
    expect(createRes.status).toBe(201);
    const created = createRes.body.data.documentRequest;
    expect(created.requestType).toBe('CLIENT_GENERAL');
    expect(created.status).toBe('OPEN');
    expect(created.assignedStaffId).toBe(IDS.staffASpId);
    expect(created.items).toHaveLength(2);
    expect(created.items[0].acceptedFormats).toBe('pdf');
    expect(created.items[0].status).toBe('REQUESTED');

    // Snapshot preservation: modifying source checklist item does not affect saved RequestItem
    store.checklistItems.get(IDS.genericItemId).title = 'Mutated Template PAN';
    store.checklistItems.get(IDS.genericItemId).acceptedFormats = 'txt';

    // Staff B (shared client) can view read-only, cannot edit/cancel/add
    const staffBGet = await staffBAuth.agent.get(`/api/v1/document-requests/${created.id}`);
    expect(staffBGet.status).toBe(200);
    expect(staffBGet.body.data.documentRequest.permissions.canEditMetadata).toBe(false);

    const staffBEdit = await staffBAuth.agent
      .patch(`/api/v1/document-requests/${created.id}`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffBAuth.csrfToken)
      .send({ expectedUpdatedAt: created.updatedAt, title: 'Hijack' });
    expect(staffBEdit.status).toBe(403);

    // Unassigned Staff B on Client B returns 403 existence hiding for missing ID too
    const staffBMissing = await staffBAuth.agent.get(`/api/v1/document-requests/${crypto.randomUUID()}`);
    expect(staffBMissing.status).toBe(403);
    const adminMissing = await adminAuth.agent.get(`/api/v1/document-requests/${crypto.randomUUID()}`);
    expect(adminMissing.status).toBe(404);

    // ADMIN cannot routinely edit or cancel when active Staff A owns it
    const adminEdit = await adminAuth.agent
      .patch(`/api/v1/document-requests/${created.id}`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({ expectedUpdatedAt: created.updatedAt, title: 'Admin Edit' });
    expect(adminEdit.status).toBe(403);

    const adminRoutineCancel = await adminAuth.agent
      .post(`/api/v1/document-requests/${created.id}/cancel`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({ expectedUpdatedAt: created.updatedAt, reason: 'Admin trying routine cancel' });
    expect(adminRoutineCancel.status).toBe(403);

    // Client sees redacted DTO and snapshot untouched
    const clientList = await clientAAuth.agent.get('/api/v1/document-requests');
    expect(clientList.status).toBe(200);
    const clientItem = clientList.body.data.documentRequests[0];
    expect(clientItem.assignedStaff).toBeUndefined();
    expect(clientItem.createdBy).toBeUndefined();
    expect(clientItem.items[0].title).toBe('PAN Copy (Snapshot)');
    expect(clientItem.items[0].acceptedFormats).toBe('pdf');

    // Client rejected from internal filters and audit history
    const clientHistory = await clientAAuth.agent.get(`/api/v1/document-requests/${created.id}/history`);
    expect(clientHistory.status).toBe(403);
    const clientStaffFilter = await clientAAuth.agent.get(`/api/v1/document-requests?assignedStaffId=${IDS.staffASpId}`);
    expect(clientStaffFilter.status).toBe(403);
  });

  it('enforces filing assignment, ON_HOLD rules, duplicate checklist protection, item reorder/delete & history', async () => {
    // Unassigned filing blocks request creation with 409 FILING_STAFF_UNASSIGNED
    const unassignedRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingUnassignedId,
        title: 'Nov Docs',
        items: [{ title: 'Sales CSV', isMandatory: true }],
      });
    expect(unassignedRes.status).toBe(409);
    expect(unassignedRes.body.error.code).toBe('FILING_STAFF_UNASSIGNED');

    // ON_HOLD filing blocks new request creation
    const holdCreateRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingHoldId,
        title: 'Oct Hold Docs',
        items: [{ title: 'Sales CSV', isMandatory: true }],
      });
    expect(holdCreateRes.status).toBe(409);
    expect(holdCreateRes.body.error.code).toBe('FILING_ON_HOLD');

    // Staff B cannot create filing-specific request on Staff A's filing
    const staffBFilingCreate = await staffBAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffBAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        title: 'Unauthorized Staff B Filing Docs',
        items: [{ title: 'Sales', isMandatory: true }],
      });
    expect(staffBFilingCreate.status).toBe(403);

    // Staff A creates checklist-derived filing request
    const filingReqRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        checklistTemplateId: IDS.serviceTplId,
        title: 'Dec 2026 GSTR-3B Docs',
        dueDate: '2027-01-12',
        items: [
          {
            checklistItemId: IDS.serviceItem1Id,
            title: 'Sales Register',
            isMandatory: true,
            acceptedFormats: 'xlsx,csv',
            maxFileSizeMb: 12,
            dueDate: '2027-01-11',
          },
          {
            checklistItemId: IDS.serviceItem2Id,
            title: 'Credit Notes',
            isMandatory: false,
            acceptedFormats: 'pdf,xlsx',
            maxFileSizeMb: 8,
          },
        ],
      });
    expect(filingReqRes.status).toBe(201);
    let docReq = filingReqRes.body.data.documentRequest;

    // Duplicate checklist item across active requests on same filing blocked 409
    const dupChecklistRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        checklistTemplateId: IDS.serviceTplId,
        title: 'Duplicate Filing Request',
        items: [{ checklistItemId: IDS.serviceItem1Id, title: 'Sales Register', isMandatory: true }],
      });
    expect(dupChecklistRes.status).toBe(409);
    expect(dupChecklistRes.body.error.code).toBe('DUPLICATE_FILING_CHECKLIST_ITEMS');

    // Add manual item, reorder, shorten parent due date, edit item, remove item via DELETE + CSRF + expectedUpdatedAt
    const addRes = await staffAAuth.agent
      .post(`/api/v1/document-requests/${docReq.id}/items`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({ expectedUpdatedAt: docReq.updatedAt, title: 'Purchase Register', isMandatory: false });
    expect(addRes.status).toBe(201);
    docReq = addRes.body.data.documentRequest;
    expect(docReq.items).toHaveLength(3);

    // Reorder items
    const reorderRes = await staffAAuth.agent
      .put(`/api/v1/document-requests/${docReq.id}/items/reorder`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        expectedUpdatedAt: docReq.updatedAt,
        itemIds: [docReq.items[2].id, docReq.items[0].id, docReq.items[1].id],
      });
    expect(reorderRes.status).toBe(200);
    docReq = reorderRes.body.data.documentRequest;
    expect(docReq.items[0].title).toBe('Purchase Register');
    expect(docReq.items.map((i) => i.sortOrder)).toEqual([0, 1, 2]);

    // Shortening parent deadline succeeds without invalidating existing item dueDate 2027-01-11
    const shortenDueRes = await staffAAuth.agent
      .patch(`/api/v1/document-requests/${docReq.id}`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({ expectedUpdatedAt: docReq.updatedAt, dueDate: '2027-01-08' });
    expect(shortenDueRes.status).toBe(200);
    docReq = shortenDueRes.body.data.documentRequest;

    // Remove item 2 (optional Credit Notes) and verify remaining history still discovers removed item audit
    const deleteRes = await staffAAuth.agent
      .delete(`/api/v1/document-requests/${docReq.id}/items/${docReq.items[2].id}`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({ expectedUpdatedAt: docReq.updatedAt });
    expect(deleteRes.status).toBe(200);
    docReq = deleteRes.body.data.documentRequest;
    expect(docReq.items).toHaveLength(2);

    const historyRes = await staffAAuth.agent.get(`/api/v1/document-requests/${docReq.id}/history`);
    expect(historyRes.status).toBe(200);
    const actions = historyRes.body.data.history.map((h) => h.action);
    expect(actions).toContain('REQUEST_ITEM_REMOVED');
    expect(actions).toContain('REQUEST_ITEMS_REORDERED');
    // Zero IP or userAgent leaked
    for (const h of historyRes.body.data.history) {
      expect(h.ipAddress).toBeUndefined();
      expect(h.userAgent).toBeUndefined();
    }
  });

  it('supports automatic filing responsibility transfer, general Admin reassignment, and exceptional Admin cancellation', async () => {
    // 1. Staff A creates 1 general request and 1 filing request
    const genRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'General Request Ownership Test',
        items: [{ title: 'COI', isMandatory: true }],
      });
    const genReq = genRes.body.data.documentRequest;

    const filingRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        title: 'Filing Request Auto-Transfer Test',
        items: [{ title: 'Bank Feed', isMandatory: true }],
      });
    const filingReq = filingRes.body.data.documentRequest;

    // Admin CANNOT manually reassign filing-specific request to Staff B while filing belongs to Staff A
    const badManualReassign = await adminAuth.agent
      .patch(`/api/v1/document-requests/${filingReq.id}/reassign`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: filingReq.updatedAt,
        assignedStaffId: IDS.staffBSpId,
        reason: 'Manual filing request reassign should fail',
      });
    expect(badManualReassign.status).toBe(409);
    expect(badManualReassign.body.error.code).toBe('FILING_OWNERSHIP_AUTHORITATIVE');

    // Admin reassigns parent filing -> automatically transfers OPEN filing request to Staff B, leaving general request on Staff A
    const currentFiling = store.filings.get(IDS.filingAssignedId);
    const filingPatchRes = await adminAuth.agent
      .patch(`/api/v1/filings/${IDS.filingAssignedId}`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: currentFiling.updatedAt.toISOString(),
        assignedStaffId: IDS.staffBSpId,
      });
    expect(filingPatchRes.status).toBe(200);

    const syncedFilingReq = await adminAuth.agent.get(`/api/v1/document-requests/${filingReq.id}`);
    expect(syncedFilingReq.body.data.documentRequest.assignedStaffId).toBe(IDS.staffBSpId);

    const untouchedGenReq = await adminAuth.agent.get(`/api/v1/document-requests/${genReq.id}`);
    expect(untouchedGenReq.body.data.documentRequest.assignedStaffId).toBe(IDS.staffASpId);

    // Admin CAN reassign general request to Staff B
    const genReassign = await adminAuth.agent
      .patch(`/api/v1/document-requests/${genReq.id}/reassign`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: genReq.updatedAt,
        assignedStaffId: IDS.staffBSpId,
        reason: 'Staff A transitioning client portfolio',
      });
    expect(genReassign.status).toBe(200);
    expect(genReassign.body.data.documentRequest.assignedStaffId).toBe(IDS.staffBSpId);

    // Remove all active client assignments -> Admin exceptional cancel becomes eligible!
    store.clientAssignments.get('ca-1').isActive = false;
    store.clientAssignments.get('ca-2').isActive = false;

    const refreshedGen = await adminAuth.agent.get(`/api/v1/document-requests/${genReq.id}`);
    expect(refreshedGen.body.data.documentRequest.permissions.exceptionalAdminCancelEligible).toBe(true);

    const adminExceptionalCancel = await adminAuth.agent
      .post(`/api/v1/document-requests/${genReq.id}/cancel`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: refreshedGen.body.data.documentRequest.updatedAt,
        reason: 'All assigned staff were removed from client',
      });
    expect(adminExceptionalCancel.status).toBe(200);
    expect(adminExceptionalCancel.body.data.documentRequest.status).toBe('CANCELLED');
  });

  it('supports FILING_SYNC_RECOVERY, NO_REASSIGNMENT_NEEDED, 51-item limit, ON_HOLD cancellation, and Client redaction', async () => {
    // 1. Create a filing-specific request while filing is AWAITING_DOCUMENTS assigned to Staff A
    const created = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        title: 'Sync Recovery & Validation Test',
        items: [{ title: 'Signed Balance Sheet', isMandatory: true, maxFileSizeMb: 15 }],
      });
    expect(created.status).toBe(201);
    const reqRecord = created.body.data.documentRequest;

    // Simulate historical ownership drift (request assignedStaffId = Staff B while parent filing is on Staff A)
    store.documentRequests.get(reqRecord.id).assignedStaffId = IDS.staffBSpId;

    const driftedDetail = await adminAuth.agent.get(`/api/v1/document-requests/${reqRecord.id}`);
    expect(driftedDetail.status).toBe(200);
    expect(driftedDetail.body.data.documentRequest.assignmentRecoveryReason).toBe('FILING_STAFF_MISMATCH');
    expect(driftedDetail.body.data.documentRequest.permissions.canSyncToFilingAssignee).toBe(true);
    expect(driftedDetail.body.data.documentRequest.permissions.canReassign).toBe(false);

    // Sync to parent filing assignee (Staff A) succeeds with FILING_SYNC_RECOVERY
    const syncRes = await adminAuth.agent
      .patch(`/api/v1/document-requests/${reqRecord.id}/reassign`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: driftedDetail.body.data.documentRequest.updatedAt,
        assignedStaffId: IDS.staffASpId,
        reason: 'Sync request back to parent filing assignee',
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.documentRequest.assignedStaffId).toBe(IDS.staffASpId);
    expect(syncRes.body.data.documentRequest.permissions.canSyncToFilingAssignee).toBe(false);

    const syncAudit = store.auditLogs.find(
      (l) => l.action === 'DOCUMENT_REQUEST_REASSIGNED' && l.entityId === reqRecord.id
    );
    expect(syncAudit?.metadata?.transferSource).toBe('FILING_SYNC_RECOVERY');

    // Reassigning again to the same staff fails with NO_REASSIGNMENT_NEEDED
    const redundantSync = await adminAuth.agent
      .patch(`/api/v1/document-requests/${reqRecord.id}/reassign`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        expectedUpdatedAt: syncRes.body.data.documentRequest.updatedAt,
        assignedStaffId: IDS.staffASpId,
        reason: 'Redundant sync attempt after already aligned',
      });
    expect(redundantSync.status).toBe(409);
    expect(redundantSync.body.error.code).toBe('NO_REASSIGNMENT_NEEDED');

    // Client redaction & summary counts check
    const clientList = await clientAAuth.agent.get('/api/v1/document-requests');
    expect(clientList.status).toBe(200);
    expect(clientList.body.data.counts).not.toHaveProperty('assignmentRequired');
    const clientRow = clientList.body.data.documentRequests.find((r) => r.id === reqRecord.id);
    expect(clientRow).toBeTruthy();
    expect(clientRow.assignedStaffId).toBeUndefined();
    expect(clientRow.assignedStaff).toBeUndefined();
    expect(clientRow.checklistTemplateId).toBeUndefined();
    expect(clientRow.needsAssignmentRecovery).toBeUndefined();
    expect(clientRow.permissions).toBeUndefined();

    // 51 items must be rejected at validation boundary
    const tooManyItems = Array.from({ length: 51 }, (_, i) => ({
      title: `Requirement ${i + 1}`,
      isMandatory: i === 0,
    }));
    const overflowRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: '51 Item Overflow Test',
        items: tooManyItems,
      });
    expect(overflowRes.status).toBe(400);

    // Put parent filing ON_HOLD -> Staff still cannot mutate OR cancel ON_HOLD request (Admin governance or resume required)
    //Wait: check ON_HOLD block for create vs existing request mutation
    const holdReqAttempt = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingHoldId,
        title: 'Blocked On Hold Create',
        items: [{ title: 'Blocked Item', isMandatory: true }],
      });
    expect(holdReqAttempt.status).toBe(409);
    expect(holdReqAttempt.body.error.code).toBe('FILING_ON_HOLD');

    // Existing OPEN request whose parent filing moved to ON_HOLD: assigned Staff CAN cancel existing request (STAFF_EDITABLE_FILING_STATES includes ON_HOLD)
    store.filings.get(IDS.filingAssignedId).status = 'ON_HOLD';
    const holdCancelAttempt = await staffAAuth.agent
      .post(`/api/v1/document-requests/${reqRecord.id}/cancel`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        expectedUpdatedAt: syncRes.body.data.documentRequest.updatedAt,
        reason: 'Cancel existing request while filing is on hold',
      });
    expect(holdCancelAttempt.status).toBe(200);
    expect(holdCancelAttempt.body.data.documentRequest.status).toBe('CANCELLED');
  });

  it('aggregates active requirements from non-terminal requests only across Admin, Staff, Client Portal, and contextual routes', async () => {
    // 1. Create OPEN request with 4 requirements (3 mandatory, 1 optional, future due date) on Client A
    const openRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'Client KYC and Business Documentation',
        dueDate: '2029-12-31',
        items: [
          { title: 'COI', isMandatory: true },
          { title: 'MOA & AOA', isMandatory: true },
          { title: 'GST Certificate', isMandatory: true },
          { title: 'Address Photo', isMandatory: false },
        ],
      });
    expect(openRes.status).toBe(201);

    // 2. Create a request with 1 mandatory requirement & past due date, then CANCEL it
    const toCancelRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'Cancelled General Request',
        dueDate: '2020-01-01',
        items: [{ title: 'Old Cancelled PAN', isMandatory: true }],
      });
    expect(toCancelRes.status).toBe(201);
    const cancelledReq = toCancelRes.body.data.documentRequest;

    const cancelRes = await staffAAuth.agent
      .post(`/api/v1/document-requests/${cancelledReq.id}/cancel`)
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        expectedUpdatedAt: cancelledReq.updatedAt,
        reason: 'Superseded by updated KYC request',
      });
    expect(cancelRes.status).toBe(200);

    // 3. Seed a COMPLETED filing request on Client A with past due date + 2 items (1m + 1o)
    const completedRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        title: 'Completed Past Filing Request',
        dueDate: '2020-01-01',
        items: [
          { title: 'Completed Mandatory', isMandatory: true },
          { title: 'Completed Optional', isMandatory: false },
        ],
      });
    expect(completedRes.status).toBe(201);
    store.documentRequests.get(completedRes.body.data.documentRequest.id).status = 'COMPLETED';

    // 4. Add active PARTIALLY_SUBMITTED & UNDER_REVIEW requests on Filing + separate Client B request
    const partialRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        filingId: IDS.filingAssignedId,
        title: 'Partial Overdue Filing Request',
        dueDate: '2020-01-10',
        items: [{ title: 'Partial Sales JSON', isMandatory: true }],
      });
    expect(partialRes.status).toBe(201);
    store.documentRequests.get(partialRes.body.data.documentRequest.id).status = 'PARTIALLY_SUBMITTED';

    const reviewRes = await staffAAuth.agent
      .post('/api/v1/document-requests')
      .set('Origin', env.allowedOrigins[0])
      .set('X-CSRF-Token', staffAAuth.csrfToken)
      .send({
        clientId: IDS.clientAId,
        title: 'Under Review General Request',
        dueDate: '2029-12-31',
        items: [
          { title: 'Under Review Mandatory Doc', isMandatory: true },
          { title: 'Under Review Optional Doc', isMandatory: false },
        ],
      });
    expect(reviewRes.status).toBe(201);
    store.documentRequests.get(reviewRes.body.data.documentRequest.id).status = 'UNDER_REVIEW';

    // Unassigned-to-Staff-B request on Client B (assigned to Staff A only -> hidden from Client A & Staff B)
    const clientBReqId = crypto.randomUUID();
    store.documentRequests.set(clientBReqId, {
      id: clientBReqId,
      clientId: IDS.clientBId,
      filingId: null,
      assignedStaffId: IDS.staffASpId,
      checklistTemplateId: null,
      title: 'Client B Isolated Request',
      instructions: null,
      dueDate: null,
      status: 'OPEN',
      cancelledAt: null,
      createdById: IDS.staffAId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const clientBItemId = crypto.randomUUID();
    store.requestItems.set(clientBItemId, {
      id: clientBItemId,
      documentRequestId: clientBReqId,
      checklistItemId: null,
      title: 'Client B Secret Requirement',
      description: null,
      acceptedFormats: 'pdf',
      maxFileSizeMb: 5,
      dueDate: null,
      isMandatory: true,
      sortOrder: 0,
      status: 'REQUESTED',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Assert Client A & Client Portal view:
    // Requests: 1 OPEN (4 items: 3m,1o), 1 UNDER_REVIEW (2 items: 1m,1o), 1 PARTIALLY_SUBMITTED (1m, overdue), 1 CANCELLED (ignored items), 1 COMPLETED (ignored items)
    // Total requests on Client A = 5, active requirements = 7 (5 mandatory, 2 optional), overdueRequirements = 1
    const clientDir = await clientAAuth.agent.get('/api/v1/document-requests');
    expect(clientDir.status).toBe(200);
    expect(clientDir.body.data.counts).toEqual({
      total: 5,
      open: 1,
      partiallySubmitted: 1,
      underReview: 1,
      completed: 1,
      cancelled: 1,
      overdue: 1,
      totalRequirements: 7,
      mandatoryRequirements: 5,
      optionalRequirements: 2,
      overdueRequirements: 1,
    });

    // Staff B (assigned ONLY to Client A, NOT Client B) matches Client A counts with assignmentRequired present
    const staffBDir = await staffBAuth.agent.get('/api/v1/document-requests');
    expect(staffBDir.status).toBe(200);
    expect(staffBDir.body.data.counts).toMatchObject({
      total: 5,
      open: 1,
      partiallySubmitted: 1,
      underReview: 1,
      completed: 1,
      cancelled: 1,
      overdue: 1,
      totalRequirements: 7,
      mandatoryRequirements: 5,
      optionalRequirements: 2,
      overdueRequirements: 1,
    });

    // Admin sees firm-wide (Client A 5 + Client B 1 = 6 total, +1 Client B mandatory active item)
    const adminDir = await adminAuth.agent.get('/api/v1/document-requests');
    expect(adminDir.status).toBe(200);
    expect(adminDir.body.data.counts).toMatchObject({
      total: 6,
      open: 2,
      partiallySubmitted: 1,
      underReview: 1,
      completed: 1,
      cancelled: 1,
      totalRequirements: 8,
      mandatoryRequirements: 6,
      optionalRequirements: 2,
      overdueRequirements: 1,
    });

    // Contextual Client A endpoint preserves identical non-terminal item math
    const clientContext = await adminAuth.agent.get(`/api/v1/clients/${IDS.clientAId}/document-requests`);
    expect(clientContext.status).toBe(200);
    expect(clientContext.body.data.counts).toMatchObject({
      total: 5,
      cancelled: 1,
      completed: 1,
      totalRequirements: 7,
      mandatoryRequirements: 5,
      optionalRequirements: 2,
      overdueRequirements: 1,
    });

    // Contextual Filing endpoint (1 PARTIALLY_SUBMITTED with 1m, 1 COMPLETED with 1m+1o excluded)
    const filingContext = await clientAAuth.agent.get(`/api/v1/filings/${IDS.filingAssignedId}/document-requests`);
    expect(filingContext.status).toBe(200);
    expect(filingContext.body.data.counts).toEqual({
      total: 2,
      open: 0,
      partiallySubmitted: 1,
      underReview: 0,
      completed: 1,
      cancelled: 0,
      overdue: 1,
      totalRequirements: 1,
      mandatoryRequirements: 1,
      optionalRequirements: 0,
      overdueRequirements: 1,
    });

    // Individual cancelled request record still preserves its own historical itemsSummary & items
    const cancelledDetail = await adminAuth.agent.get(`/api/v1/document-requests/${cancelledReq.id}`);
    expect(cancelledDetail.status).toBe(200);
    expect(cancelledDetail.body.data.documentRequest.status).toBe('CANCELLED');
    expect(cancelledDetail.body.data.documentRequest.itemsSummary).toMatchObject({
      total: 1,
      mandatory: 1,
      optional: 0,
    });
  });
});
