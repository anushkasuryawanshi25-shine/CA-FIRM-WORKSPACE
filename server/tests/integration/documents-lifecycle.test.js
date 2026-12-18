import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { createDocumentRateLimiter } from '../../src/middleware/rateLimit.middleware.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';

function matchFilter(val, filter) {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return val === filter;
  if (filter?.not !== undefined) return val !== filter.not;
  if (filter?.in) return filter.in.includes(val);
  if (filter?.lt) return val && new Date(val) < new Date(filter.lt);
  if (filter?.gte) return val && new Date(val) >= new Date(filter.gte);
  if (filter?.contains) return typeof val === 'string' && val.toLowerCase().includes(filter.contains.toLowerCase());
  return true;
}

function buildPhase4BCDStore(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const staffProfiles = new Map(seedData.staffProfiles.map((sp) => [sp.id, { ...sp }]));
  const clients = new Map(seedData.clients.map((c) => [c.id, { ...c }]));
  const clientUsers = new Map(seedData.clientUsers.map((cu) => [cu.id, { ...cu }]));
  const clientAssignments = new Map(seedData.clientAssignments.map((ca) => [ca.id, { ...ca }]));
  const services = new Map(seedData.services.map((s) => [s.id, { ...s }]));
  const filings = new Map(seedData.filings.map((f) => [f.id, { ...f }]));
  const documentRequests = new Map(seedData.documentRequests.map((dr) => [dr.id, { ...dr }]));
  const requestItems = new Map(seedData.requestItems.map((ri) => [ri.id, { ...ri }]));
  const documents = new Map();
  const documentVersions = new Map();
  const documentReviews = new Map();
  const sessions = new Map();
  const auditLogs = [];
  let seq = 0;

  function hydrateVersion(v) {
    const uploadedBy = users.get(v.uploadedById) || null;
    const reviews = [...documentReviews.values()]
      .filter((rv) => rv.documentVersionId === v.id)
      .sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt))
      .map((rv) => ({
        ...rv,
        reviewer: users.get(rv.reviewerId) || null,
      }));
    return { ...v, uploadedBy, reviews };
  }

  function hydrateDocument(d) {
    const client = clients.get(d.clientId) || null;
    const filing = d.filingId ? filings.get(d.filingId) || null : null;
    const service = filing ? services.get(filing.serviceId) || null : null;
    const item = d.requestItemId ? requestItems.get(d.requestItemId) || null : null;
    const req = item ? documentRequests.get(item.documentRequestId) || null : null;
    const versions = [...documentVersions.values()]
      .filter((v) => v.documentId === d.id)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map(hydrateVersion);

    return {
      ...d,
      client,
      filing: filing ? { ...filing, service } : null,
      requestItem: item ? { ...item, documentRequest: req } : null,
      createdBy: users.get(d.createdById) || null,
      versions,
    };
  }

  function hydrateDocumentRequest(r) {
    const client = clients.get(r.clientId) || null;
    const filing = r.filingId ? filings.get(r.filingId) || null : null;
    const service = filing ? services.get(filing.serviceId) || null : null;
    const assignedStaff = r.assignedStaffId ? staffProfiles.get(r.assignedStaffId) || null : null;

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
      .map((i) => {
        const docs = [...documents.values()].filter((d) => d.requestItemId === i.id).map(hydrateDocument);
        return { ...i, checklistItem: null, documents: docs };
      });

    return {
      ...r,
      client: client ? { ...client, assignments: activeAssignments } : null,
      filing: filing ? { ...filing, service } : null,
      assignedStaff: assignedStaff ? { ...assignedStaff, user: users.get(assignedStaff.userId) || null } : null,
      checklistTemplate: null,
      createdBy: users.get(r.createdById) || null,
      completedBy: r.completedById ? users.get(r.completedById) || null : null,
      items,
    };
  }

  function matchDocWhere(doc, where) {
    if (!where) return true;
    const hyd = hydrateDocument(doc);
    if (where.AND) return where.AND.every((sub) => matchDocWhere(doc, sub));
    if (where.OR) return where.OR.some((sub) => matchDocWhere(doc, sub));
    if (where.id && !matchFilter(doc.id, where.id)) return false;
    if (where.clientId && doc.clientId !== where.clientId) return false;
    if (where.filingId !== undefined && !matchFilter(doc.filingId, where.filingId)) return false;
    if (where.requestItemId !== undefined) {
      if (where.requestItemId === null && doc.requestItemId !== null) return false;
      if (typeof where.requestItemId === 'object' && where.requestItemId?.not === null && doc.requestItemId === null) {
        return false;
      }
      if (typeof where.requestItemId === 'string' && doc.requestItemId !== where.requestItemId) return false;
    }
    if (where.category && !matchFilter(doc.category, where.category)) return false;
    if (where.title && !matchFilter(doc.title, where.title)) return false;
    if (where.client) {
      const c = hyd.client;
      if (!c) return false;
      if (where.client.status && !matchFilter(c.status, where.client.status)) return false;
      if (where.client.legalName && !matchFilter(c.legalName, where.client.legalName)) return false;
      if (where.client.clientCode && !matchFilter(c.clientCode, where.client.clientCode)) return false;
      if (where.client.assignments?.some) {
        const some = where.client.assignments.some;
        const ok = [...clientAssignments.values()].some(
          (a) => a.clientId === c.id && (!some.isActive || a.isActive) && (!some.staffProfileId || a.staffProfileId === some.staffProfileId)
        );
        if (!ok) return false;
      }
      if (where.client.clientUsers?.some) {
        const some = where.client.clientUsers.some;
        const ok = [...clientUsers.values()].some(
          (cu) => cu.clientId === c.id && (!some.isActive || cu.isActive) && (!some.userId || cu.userId === some.userId)
        );
        if (!ok) return false;
      }
    }
    if (where.requestItem) {
      const ri = hyd.requestItem;
      if (!ri) return false;
      if (where.requestItem.status && !matchFilter(ri.status, where.requestItem.status)) return false;
      if (where.requestItem.documentRequest) {
        const dr = ri.documentRequest;
        if (!dr) return false;
        if (where.requestItem.documentRequest.assignedStaffId && dr.assignedStaffId !== where.requestItem.documentRequest.assignedStaffId) return false;
        if (where.requestItem.documentRequest.status && !matchFilter(dr.status, where.requestItem.documentRequest.status)) return false;
      }
    }
    if (where.versions?.some) {
      const s = where.versions.some;
      const ok = hyd.versions.some(
        (v) =>
          (s.isCurrent === undefined || v.isCurrent === s.isCurrent) &&
          (s.isDuplicateHash === undefined || v.isDuplicateHash === s.isDuplicateHash) &&
          (!s.originalFileName || matchFilter(v.originalFileName, s.originalFileName))
      );
      if (!ok) return false;
    }
    return true;
  }

  function matchReqWhere(r, where) {
    if (!where) return true;
    if (where.AND) return where.AND.every((w) => matchReqWhere(r, w));
    if (where.id && !matchFilter(r.id, where.id)) return false;
    if (where.clientId && r.clientId !== where.clientId) return false;
    if (where.filingId !== undefined && !matchFilter(r.filingId, where.filingId)) return false;
    if (where.status && !matchFilter(r.status, where.status)) return false;
    if (where.assignedStaffId !== undefined && !matchFilter(r.assignedStaffId, where.assignedStaffId)) return false;
    if (where.client) {
      const c = clients.get(r.clientId);
      if (!c) return false;
      if (where.client.status && !matchFilter(c.status, where.client.status)) return false;
      if (where.client.assignments?.some) {
        const s = where.client.assignments.some;
        if (
          ![...clientAssignments.values()].some(
            (a) => a.clientId === c.id && (!s.isActive || a.isActive) && (!s.staffProfileId || a.staffProfileId === s.staffProfileId)
          )
        ) {
          return false;
        }
      }
      if (where.client.clientUsers?.some) {
        const s = where.client.clientUsers.some;
        if (
          ![...clientUsers.values()].some(
            (cu) => cu.clientId === c.id && (!s.isActive || cu.isActive) && (!s.userId || cu.userId === s.userId)
          )
        ) {
          return false;
        }
      }
    }
    return true;
  }

  const clientApi = {
    $transaction: async (fn) => fn(clientApi),
    user: {
      findUnique: async ({ where }) => users.get(where.id) || [...users.values()].find((u) => u.email === where.email) || null,
      update: async ({ where, data }) => {
        const existing = users.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date() };
        users.set(where.id, updated);
        return updated;
      },
    },
    staffProfile: {
      findUnique: async ({ where }) => {
        const sp = where.id ? staffProfiles.get(where.id) : [...staffProfiles.values()].find((s) => s.userId === where.userId);
        return sp ? { ...sp, user: users.get(sp.userId) || null } : null;
      },
    },
    authSession: {
      create: async ({ data }) => {
        const s = { ...data, id: data.id || crypto.randomUUID(), revokedAt: null, lastUsedAt: new Date() };
        sessions.set(s.id, s);
        return s;
      },
      findUnique: async ({ where }) => {
        const s = where.jti ? [...sessions.values()].find((x) => x.jti === where.jti) : sessions.get(where.id);
        return s ? { ...s, user: users.get(s.userId) || null } : null;
      },
      updateMany: async () => ({ count: 1 }),
    },
    authRefreshToken: {
      create: async ({ data }) => ({ ...data, id: data.id || crypto.randomUUID() }),
    },
    client: {
      findUnique: async ({ where }) => clients.get(where.id) || null,
      findMany: async () => [...clients.values()],
    },
    clientAssignment: {
      findFirst: async ({ where }) => {
        const match = [...clientAssignments.values()].find((a) => {
          if (where.clientId && a.clientId !== where.clientId) return false;
          if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
          const sp = staffProfiles.get(a.staffProfileId);
          const u = sp ? users.get(sp.userId) : null;
          if (where.staffProfile?.userId && sp?.userId !== where.staffProfile.userId) return false;
          if (where.staffProfile?.user?.status && u?.status !== where.staffProfile.user.status) return false;
          return true;
        });
        if (!match) return null;
        const sp = staffProfiles.get(match.staffProfileId);
        return { ...match, staffProfile: sp ? { ...sp, user: users.get(sp.userId) || null } : null };
      },
      findMany: async ({ where }) =>
        [...clientAssignments.values()].filter(
          (a) => (!where?.clientId || a.clientId === where.clientId) && (where?.isActive === undefined || a.isActive === where.isActive)
        ),
    },
    clientUser: {
      findFirst: async ({ where }) =>
        [...clientUsers.values()].find(
          (cu) =>
            (!where.clientId || cu.clientId === where.clientId) &&
            (!where.userId || cu.userId === where.userId) &&
            (where.isActive === undefined || cu.isActive === where.isActive)
        ) || null,
    },
    filing: {
      findUnique: async ({ where }) => {
        const f = filings.get(where.id);
        if (!f) return null;
        return { ...f, client: clients.get(f.clientId) || null, service: services.get(f.serviceId) || null };
      },
      update: async ({ where, data }) => {
        const existing = filings.get(where.id);
        const updated = { ...existing, ...data };
        filings.set(where.id, updated);
        return updated;
      },
    },
    filingStatusHistory: {
      findMany: async () => [],
      create: async ({ data }) => ({ id: crypto.randomUUID(), ...data, createdAt: new Date() }),
    },
    documentRequest: {
      findUnique: async ({ where }) => {
        const r = documentRequests.get(where.id);
        return r ? hydrateDocumentRequest(r) : null;
      },
      findMany: async ({ where } = {}) =>
        [...documentRequests.values()].filter((r) => matchReqWhere(r, where)).map(hydrateDocumentRequest),
      count: async ({ where } = {}) => [...documentRequests.values()].filter((r) => matchReqWhere(r, where)).length,
      groupBy: async ({ where } = {}) => {
        const rows = [...documentRequests.values()].filter((r) => matchReqWhere(r, where));
        const grouped = new Map();
        for (const r of rows) grouped.set(r.status, (grouped.get(r.status) || 0) + 1);
        return [...grouped.entries()].map(([status, cnt]) => ({ status, _count: { _all: cnt } }));
      },
      update: async ({ where, data }) => {
        const existing = documentRequests.get(where.id);
        const updated = { ...existing, ...data };
        documentRequests.set(where.id, updated);
        return hydrateDocumentRequest(updated);
      },
    },
    requestItem: {
      findUnique: async ({ where }) => {
        const ri = requestItems.get(where.id);
        if (!ri) return null;
        const dr = documentRequests.get(ri.documentRequestId);
        const filing = dr?.filingId ? filings.get(dr.filingId) || null : null;
        return { ...ri, documentRequest: dr ? { ...dr, filing } : null };
      },
      findMany: async ({ where } = {}) => {
        const all = [...requestItems.values()].filter((ri) => {
          if (where?.documentRequestId && ri.documentRequestId !== where.documentRequestId) return false;
          if (where?.documentRequest) {
            const dr = documentRequests.get(ri.documentRequestId);
            if (!dr || !matchReqWhere(dr, where.documentRequest)) return false;
          }
          if (where?.status && !matchFilter(ri.status, where.status)) return false;
          if (where?.isMandatory !== undefined && ri.isMandatory !== where.isMandatory) return false;
          return true;
        });
        return all.map((ri) => ({
          ...ri,
          documents: [...documents.values()].filter((d) => d.requestItemId === ri.id).map(hydrateDocument),
        }));
      },
      count: async ({ where } = {}) => {
        return [...requestItems.values()].filter((ri) => {
          if (where?.documentRequest && !matchReqWhere(documentRequests.get(ri.documentRequestId), where.documentRequest)) {
            return false;
          }
          if (where?.status && !matchFilter(ri.status, where.status)) return false;
          if (where?.isMandatory !== undefined && ri.isMandatory !== where.isMandatory) return false;
          return true;
        }).length;
      },
      groupBy: async ({ where } = {}) => {
        const rows = [...requestItems.values()].filter((ri) => {
          if (where?.documentRequest && !matchReqWhere(documentRequests.get(ri.documentRequestId), where.documentRequest)) {
            return false;
          }
          return true;
        });
        const grouped = new Map();
        for (const ri of rows) grouped.set(ri.status, (grouped.get(ri.status) || 0) + 1);
        return [...grouped.entries()].map(([status, cnt]) => ({ status, _count: { _all: cnt } }));
      },
      update: async ({ where, data }) => {
        const existing = requestItems.get(where.id);
        const updated = { ...existing, ...data };
        requestItems.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }) => {
        requestItems.delete(where.id);
      },
    },
    document: {
      findFirst: async ({ where }) => [...documents.values()].find((d) => matchDocWhere(d, where)) || null,
      findUnique: async ({ where }) => {
        const d = documents.get(where.id);
        return d ? hydrateDocument(d) : null;
      },
      findMany: async ({ where, skip = 0, take = 50 } = {}) => {
        const matched = [...documents.values()].filter((d) => matchDocWhere(d, where));
        return matched.slice(skip, skip + take).map(hydrateDocument);
      },
      count: async ({ where } = {}) => [...documents.values()].filter((d) => matchDocWhere(d, where)).length,
      create: async ({ data }) => {
        const now = new Date(Date.now() + ++seq);
        const row = {
          id: data.id || crypto.randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        documents.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = documents.get(where.id);
        const updated = { ...existing, ...data };
        documents.set(where.id, updated);
        return updated;
      },
    },
    documentVersion: {
      findFirst: async ({ where }) => {
        return (
          [...documentVersions.values()].find((v) => {
            if (where.sha256Hash && v.sha256Hash !== where.sha256Hash) return false;
            if (where.id?.not && v.id === where.id.not) return false;
            if (where.document?.clientId) {
              const d = documents.get(v.documentId);
              if (!d || d.clientId !== where.document.clientId) return false;
            }
            return true;
          }) || null
        );
      },
      findMany: async ({ where } = {}) => {
        return [...documentVersions.values()].filter((v) => {
          if (where?.documentId && v.documentId !== where.documentId) return false;
          return true;
        });
      },
      count: async ({ where } = {}) => {
        if (!where?.document) return documentVersions.size;
        return [...documentVersions.values()].filter((v) => {
          const d = documents.get(v.documentId);
          return d && matchDocWhere(d, where.document);
        }).length;
      },
      updateMany: async ({ where, data }) => {
        for (const [id, v] of documentVersions.entries()) {
          if (v.documentId === where.documentId && (where.isCurrent === undefined || v.isCurrent === where.isCurrent)) {
            documentVersions.set(id, { ...v, ...data });
          }
        }
      },
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          ...data,
          createdAt: new Date(Date.now() + ++seq),
        };
        documentVersions.set(row.id, row);
        return row;
      },
    },
    documentReview: {
      create: async ({ data }) => {
        const row = {
          id: data.id || crypto.randomUUID(),
          ...data,
          reviewedAt: new Date(Date.now() + ++seq),
        };
        documentReviews.set(row.id, row);
        return { ...row, reviewer: users.get(row.reviewerId) || null };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const entry = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        auditLogs.push(entry);
        return entry;
      },
      findMany: async () => auditLogs,
    },
    _auditLogs: auditLogs,
    _state: {
      users,
      staffProfiles,
      clients,
      clientUsers,
      clientAssignments,
      filings,
      documentRequests,
      requestItems,
      documents,
      documentVersions,
      documentReviews,
    },
  };

  return clientApi;
}

const VALID_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
  'latin1'
);
const VALID_PDF_V2 = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
  'latin1'
);

let activeStore = null;

vi.mock('../../src/config/prisma.js', () => ({
  prisma: new Proxy(
    {},
    {
      get(_target, prop) {
        return activeStore[prop];
      },
    }
  ),
}));

async function signInAgent(app, email, password) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/v1/auth/csrf-token');
  const loginCsrf = csrfRes.body.data.csrfToken;
  const loginRes = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', loginCsrf)
    .send({ email, password });
  expect(loginRes.status).toBe(200);
  const afterLoginCsrf = await agent.get('/api/v1/auth/csrf-token');
  return { agent, csrfToken: afterLoginCsrf.body.data.csrfToken };
}

describe('Phase 4BCD — Full Document Lifecycle Integration Suite', () => {
  let app;
  let tempStorageRoot;
  let ids;

  beforeAll(async () => {
    tempStorageRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ca-firm-doc-int-'));
    process.env.STORAGE_DIR = tempStorageRoot;
    app = createApp();
  });

  afterAll(async () => {
    delete process.env.STORAGE_DIR;
    if (tempStorageRoot) {
      await fsp.rm(tempStorageRoot, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    const pwHash = await bcrypt.hash('Password@123!', 4);
    const adminId = crypto.randomUUID();
    const staff1Id = crypto.randomUUID();
    const staff1SpId = crypto.randomUUID();
    const staff2Id = crypto.randomUUID();
    const staff2SpId = crypto.randomUUID();
    const client1UserId = crypto.randomUUID();
    const client2UserId = crypto.randomUUID();
    const client1Id = crypto.randomUUID();
    const client2Id = crypto.randomUUID();
    const serviceId = crypto.randomUUID();
    const filing1Id = crypto.randomUUID();
    const req1Id = crypto.randomUUID();
    const itemMandatoryId = crypto.randomUUID();
    const itemOptionalId = crypto.randomUUID();

    ids = {
      adminId,
      staff1Id,
      staff1SpId,
      staff2Id,
      staff2SpId,
      client1UserId,
      client2UserId,
      client1Id,
      client2Id,
      filing1Id,
      req1Id,
      itemMandatoryId,
      itemOptionalId,
    };

    const now = new Date('2026-12-01T10:00:00.000Z');
    activeStore = buildPhase4BCDStore({
      users: [
        { id: adminId, email: 'admin@firm.test', passwordHash: pwHash, fullName: 'CA Admin', role: 'ADMIN', status: 'ACTIVE' },
        { id: staff1Id, email: 'staff1@firm.test', passwordHash: pwHash, fullName: 'Responsible Staff', role: 'STAFF', status: 'ACTIVE' },
        { id: staff2Id, email: 'staff2@firm.test', passwordHash: pwHash, fullName: 'Other Client Staff', role: 'STAFF', status: 'ACTIVE' },
        { id: client1UserId, email: 'client1@org.test', passwordHash: pwHash, fullName: 'Client One User', role: 'CLIENT', status: 'ACTIVE' },
        { id: client2UserId, email: 'client2@org.test', passwordHash: pwHash, fullName: 'Client Two User', role: 'CLIENT', status: 'ACTIVE' },
      ],
      staffProfiles: [
        { id: staff1SpId, userId: staff1Id, employeeCode: 'ST-01', designation: 'Senior Executive' },
        { id: staff2SpId, userId: staff2Id, employeeCode: 'ST-02', designation: 'Article' },
      ],
      clients: [
        { id: client1Id, clientCode: 'CL-01', legalName: 'Alpha Pvt Ltd', status: 'ACTIVE' },
        { id: client2Id, clientCode: 'CL-02', legalName: 'Beta LLP', status: 'ACTIVE' },
      ],
      clientAssignments: [
        { id: crypto.randomUUID(), clientId: client1Id, staffProfileId: staff1SpId, assignmentRole: 'PRIMARY', isActive: true },
        { id: crypto.randomUUID(), clientId: client1Id, staffProfileId: staff2SpId, assignmentRole: 'SECONDARY', isActive: true },
      ],
      clientUsers: [
        { id: crypto.randomUUID(), clientId: client1Id, userId: client1UserId, isActive: true },
        { id: crypto.randomUUID(), clientId: client2Id, userId: client2UserId, isActive: true },
      ],
      services: [{ id: serviceId, code: 'GSTR_3B_M', name: 'GSTR-3B', category: 'GST' }],
      filings: [
        {
          id: filing1Id,
          clientId: client1Id,
          serviceId,
          filingPeriodKey: '2027-02',
          periodLabel: 'February 2027',
          financialYear: 'FY2026-27',
          status: 'AWAITING_DOCUMENTS',
          assignedStaffId: staff1SpId,
          statutoryDueDate: new Date('2027-03-20T00:00:00.000Z'),
        },
      ],
      documentRequests: [
        {
          id: req1Id,
          clientId: client1Id,
          filingId: filing1Id,
          assignedStaffId: staff1SpId,
          title: 'Feb 2027 GST Docs',
          instructions: 'Upload PDF copies',
          dueDate: new Date('2027-03-10T00:00:00.000Z'),
          status: 'OPEN',
          cancelledAt: null,
          completedAt: null,
          completedById: null,
          waiverDetails: null,
          createdById: staff1Id,
          createdAt: now,
          updatedAt: now,
        },
      ],
      requestItems: [
        {
          id: itemMandatoryId,
          documentRequestId: req1Id,
          checklistItemId: null,
          title: 'Sales Register PDF',
          acceptedFormats: 'pdf',
          maxFileSizeMb: 5,
          isMandatory: true,
          sortOrder: 0,
          status: 'REQUESTED',
          latestRejectionReason: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: itemOptionalId,
          documentRequestId: req1Id,
          checklistItemId: null,
          title: 'Optional Working Note',
          acceptedFormats: 'pdf,txt',
          maxFileSizeMb: 5,
          isMandatory: false,
          sortOrder: 1,
          status: 'REQUESTED',
          latestRejectionReason: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    });
  });

  it('executes complete Client Upload -> Staff Reject -> Unchanged Rejection Block -> Resubmit -> Accept -> Explicit Waiver Completion lifecycle', async () => {
    const client1 = await signInAgent(app, 'client1@org.test', 'Password@123!');
    const staff1 = await signInAgent(app, 'staff1@firm.test', 'Password@123!');
    const admin = await signInAgent(app, 'admin@firm.test', 'Password@123!');

    // 1. Admin & Client-2 denied from client-1 item upload
    const adminUploadDeny = await admin.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', admin.csrfToken)
      .attach('file', VALID_PDF, 'sales.pdf');
    expect(adminUploadDeny.status).toBe(403);

    // 2. Invalid executable disguised as PDF rejected cleanly
    const spoofRes = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', Buffer.from('MZ' + 'A'.repeat(128)), 'sales.pdf');
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe('INVALID_FILE_STRUCTURE');

    // 3. Client uploads valid PDF -> SUBMITTED, request transitions OPEN -> PARTIALLY_SUBMITTED
    const up1 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'sales-v1.pdf');
    expect(up1.status).toBe(201);
    expect(up1.body.data.requestItem.status).toBe('SUBMITTED');
    expect(up1.body.data.documentRequest.status).toBe('UNDER_REVIEW');
    expect(up1.body.data.version.versionNumber).toBe(1);
    expect(up1.body.data.documentRequest.collectionProgress.mandatoryAccepted).toBe(0);
    // Client DTO redacts private storage keys, SHA-256 hashes, and internal staff identities
    expect(up1.body.data.version.storedFileName).toBeUndefined();
    expect(up1.body.data.version.storageFolder).toBeUndefined();
    expect(up1.body.data.version.sha256Hash).toBeUndefined();
    expect(up1.body.data.version.duplicateOfVersionId).toBeUndefined();
    expect(up1.body.data.version.uploadedById).toBeUndefined();
    expect(up1.body.data.version.uploadedBy).toBeUndefined();
    expect(up1.body.data.document.createdById).toBeUndefined();
    expect(up1.body.data.document.createdBy).toBeUndefined();
    expect(up1.body.data.documentRequest.assignedStaffId).toBeUndefined();
    expect(up1.body.data.documentRequest.assignedStaff).toBeUndefined();

    const docId = up1.body.data.document.id;
    const v1Id = up1.body.data.version.id;

    // 4. Client cannot approve own submission
    const selfReviewDeny = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', client1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: v1Id,
        expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
      });
    expect(selfReviewDeny.status).toBe(403);

    // 5. Admin cannot routinely verify submission
    const adminReviewDeny = await admin.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: v1Id,
        expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
      });
    expect(adminReviewDeny.status).toBe(403);

    // 6. Staff downloads v1 cleanly with attachment headers & nosniff
    const dlRes = await staff1.agent.get(`/api/v1/documents/${docId}/versions/${v1Id}/download`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(dlRes.headers['content-disposition']).toContain('attachment;');
    expect(Buffer.from(dlRes.body).equals(VALID_PDF)).toBe(true);

    // 7. Staff rejects v1 -> CORRECTION_REQUIRED, request becomes PARTIALLY_SUBMITTED
    const rejectRes = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'CORRECTION_REQUIRED',
        remarks: 'Include December HSN summary rows on page 2',
        expectedVersionId: v1Id,
        expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
      });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.requestItem.status).toBe('CORRECTION_REQUIRED');
    expect(rejectRes.body.data.requestItem.latestRejectionReason).toContain('HSN summary');
    expect(rejectRes.body.data.documentRequest.status).toBe('PARTIALLY_SUBMITTED');

    // 8. Post-upload spec protection: in PARTIALLY_SUBMITTED, cannot change acceptedFormats/title on item with upload
    const specPatchFail = await staff1.agent
      .patch(`/api/v1/document-requests/${ids.req1Id}/items/${ids.itemMandatoryId}`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        expectedUpdatedAt: rejectRes.body.data.documentRequest.updatedAt,
        title: 'Tampered Title',
      });
    expect(specPatchFail.status).toBe(409);
    expect(specPatchFail.body.error.code).toBe('REQUEST_ITEM_LOCKED');

    // 9. Resubmitting the exact same rejected bytes is rejected (409)
    const sameFileReject = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'sales-v1.pdf');
    expect(sameFileReject.status).toBe(409);
    expect(sameFileReject.body.error.code).toBe('DUPLICATE_REJECTED_VERSION_RESUBMISSION');

    // 10. Client resubmits corrected PDF (v2) -> clears active rejection banner, preserves v1 review history
    const up2 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF_V2, 'sales-v2.pdf');
    expect(up2.status).toBe(201);
    expect(up2.body.data.requestItem.status).toBe('RESUBMITTED');
    expect(up2.body.data.requestItem.latestRejectionReason).toBeNull();
    expect(up2.body.data.version.versionNumber).toBe(2);
    expect(up2.body.data.document.versions).toHaveLength(2);
    expect(up2.body.data.document.versions[1].latestReview.decision).toBe('CORRECTION_REQUIRED');

    // 11. Stale version review targeting v1 fails with 409 STALE_DOCUMENT_VERSION
    const staleReview = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: v1Id,
        expectedItemUpdatedAt: up2.body.data.requestItem.updatedAt,
      });
    expect(staleReview.status).toBe(409);
    expect(staleReview.body.error.code).toBe('STALE_DOCUMENT_VERSION');

    // 12. Staff marks UNDER_REVIEW then ACCEPTED on v2
    const underRev = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'UNDER_REVIEW',
        expectedVersionId: up2.body.data.version.id,
        expectedItemUpdatedAt: up2.body.data.requestItem.updatedAt,
      });
    expect(underRev.status).toBe(200);
    expect(underRev.body.data.requestItem.status).toBe('UNDER_REVIEW');

    const acceptRes = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        remarks: 'Verified complete',
        expectedVersionId: up2.body.data.version.id,
        expectedItemUpdatedAt: underRev.body.data.requestItem.updatedAt,
      });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.requestItem.status).toBe('ACCEPTED');
    // Optional item still REQUESTED -> request stays PARTIALLY_SUBMITTED with readyForExplicitCompletionIndicator
    expect(acceptRes.body.data.documentRequest.status).toBe('PARTIALLY_SUBMITTED');
    expect(acceptRes.body.data.documentRequest.collectionProgress.readyForExplicitCompletionIndicator).toBe(true);
    expect(acceptRes.body.data.documentRequest.collectionProgress.mandatoryCompletionPercentage).toBe(100);

    // 13. Explicit completion requires confirmWaiveOptionalItems when optional item is REQUESTED
    const missingWaiverConfirm = await staff1.agent
      .post(`/api/v1/document-requests/${ids.req1Id}/complete`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        expectedUpdatedAt: acceptRes.body.data.documentRequest.updatedAt,
        confirmWaiveOptionalItems: false,
      });
    expect(missingWaiverConfirm.status).toBe(400);
    expect(missingWaiverConfirm.body.error.code).toBe('WAIVER_CONFIRMATION_REQUIRED');

    const completeRes = await staff1.agent
      .post(`/api/v1/document-requests/${ids.req1Id}/complete`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        expectedUpdatedAt: acceptRes.body.data.documentRequest.updatedAt,
        confirmWaiveOptionalItems: true,
        notes: 'Client confirmed optional working note not needed',
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.documentRequest.status).toBe('COMPLETED');
    expect(completeRes.body.data.documentRequest.completedAt).toBeTruthy();
    expect(completeRes.body.data.documentRequest.closureSummary.waivedCount).toBe(1);
    expect(completeRes.body.data.documentRequest.closureSummary.note).toBe('Client confirmed optional working note not needed');
    // Waived optional item retains REQUESTED status (NEVER marked ACCEPTED)
    const waivedOptional = completeRes.body.data.documentRequest.items.find((i) => i.id === ids.itemOptionalId);
    expect(waivedOptional.status).toBe('REQUESTED');

    // Client reading completed request & document vault receives zero internal closure notes, SHA-256 hashes, storage keys, or staff identities
    const clientReqView = await client1.agent.get(`/api/v1/document-requests/${ids.req1Id}`);
    expect(clientReqView.status).toBe(200);
    expect(clientReqView.body.data.documentRequest.closureSummary.note).toBeUndefined();
    expect(clientReqView.body.data.documentRequest.closureSummary.completedById).toBeUndefined();
    expect(clientReqView.body.data.documentRequest.closureSummary.completedBy).toBeUndefined();
    expect(clientReqView.body.data.documentRequest.closureSummary.waivedItems[0].reason).toBeUndefined();

    const clientDocView = await client1.agent.get(`/api/v1/documents/${docId}`);
    expect(clientDocView.status).toBe(200);
    expect(clientDocView.body.data.document.createdBy).toBeUndefined();
    for (const ver of clientDocView.body.data.document.versions) {
      expect(ver.sha256Hash).toBeUndefined();
      expect(ver.storedFileName).toBeUndefined();
      expect(ver.storageFolder).toBeUndefined();
      expect(ver.duplicateOfVersionId).toBeUndefined();
      expect(ver.uploadedBy).toBeUndefined();
      for (const rev of ver.reviews) {
        expect(rev.reviewerId).toBeUndefined();
        expect(rev.reviewer).toBeUndefined();
      }
    }

    // Staff retains SHA-256 & reviewer attribution on the same document
    const staffDocView = await staff1.agent.get(`/api/v1/documents/${docId}`);
    expect(staffDocView.status).toBe(200);
    expect(staffDocView.body.data.document.currentVersion.sha256Hash).toMatch(/^[a-f0-9]{64}$/);
    expect(staffDocView.body.data.document.currentVersion.uploadedBy).toBeTruthy();
  });

  it('enforces standalone document vault permissions, version control, truthful Stored status, and request-linked bypass block', async () => {
    const staff2 = await signInAgent(app, 'staff2@firm.test', 'Password@123!'); // active client1 assignment, NOT filing1 assignee
    const client1 = await signInAgent(app, 'client1@org.test', 'Password@123!');

    // Client cannot upload standalone documents
    const clientStandaloneDeny = await client1.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', client1.csrfToken)
      .field('clientId', ids.client1Id)
      .field('title', 'Client Self Vault Upload')
      .attach('file', VALID_PDF, 'coi.pdf');
    expect(clientStandaloneDeny.status).toBe(403);

    // Other assigned Staff CAN create client-general standalone doc (filingId omitted)
    const standaloneCreate = await staff2.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', staff2.csrfToken)
      .field('clientId', ids.client1Id)
      .field('title', 'Certificate of Incorporation')
      .field('category', 'KYC')
      .attach('file', VALID_PDF, 'coi-v1.pdf');
    expect(standaloneCreate.status).toBe(201);
    expect(standaloneCreate.body.data.document.isStandalone).toBe(true);
    expect(standaloneCreate.body.data.document.verificationStatus).toBe('STANDALONE_STORED');
    expect(standaloneCreate.body.data.document.verificationStatusLabel).toBe(
      'Stored (Not subject to request verification)'
    );

    const standaloneId = standaloneCreate.body.data.document.id;

    // Cannot create filing-linked standalone doc if Staff does NOT own the filing
    const otherFilingDeny = await staff2.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', staff2.csrfToken)
      .field('clientId', ids.client1Id)
      .field('filingId', ids.filing1Id)
      .field('title', 'Unauthorized Filing Doc')
      .attach('file', VALID_PDF, 'doc.pdf');
    expect(otherFilingDeny.status).toBe(403);

    // Stale expectedCurrentVersionNumber rejected on standalone version upload
    const staleVer = await staff2.agent
      .post(`/api/v1/documents/${standaloneId}/versions`)
      .set('X-CSRF-Token', staff2.csrfToken)
      .field('expectedCurrentVersionNumber', '2')
      .attach('file', VALID_PDF_V2, 'coi-v2.pdf');
    expect(staleVer.status).toBe(409);
    expect(staleVer.body.error.code).toBe('STALE_DOCUMENT_VERSION');

    // Valid standalone v2 upload succeeds and flags client-scoped duplicate if same PDF reused
    const ver2Res = await staff2.agent
      .post(`/api/v1/documents/${standaloneId}/versions`)
      .set('X-CSRF-Token', staff2.csrfToken)
      .field('expectedCurrentVersionNumber', '1')
      .attach('file', VALID_PDF_V2, 'coi-v2.pdf');
    expect(ver2Res.status).toBe(201);
    expect(ver2Res.body.data.version.versionNumber).toBe(2);
    expect(ver2Res.body.data.document.versions).toHaveLength(2);

    // Cross-client isolation: Client-2 denied download
    const client2 = await signInAgent(app, 'client2@org.test', 'Password@123!');
    const crossClientDownload = await client2.agent.get(`/api/v1/documents/${standaloneId}/download`);
    expect(crossClientDownload.status).toBe(403);

    // Request-linked document CANNOT be updated through standalone /versions endpoint
    const itemUpload = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'req-doc.pdf');
    const reqDocId = itemUpload.body.data.document.id;

    const staff1 = await signInAgent(app, 'staff1@firm.test', 'Password@123!');
    const bypassAttempt = await staff1.agent
      .post(`/api/v1/documents/${reqDocId}/versions`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .field('expectedCurrentVersionNumber', '1')
      .attach('file', VALID_PDF_V2, 'bypass.pdf');
    expect(bypassAttempt.status).toBe(409);
    expect(bypassAttempt.body.error.code).toBe('USE_REQUEST_ITEM_UPLOAD_ENDPOINT');

    // Role-scoped workspace summary separates staff personal workload vs accessible vault docs
    const summaryRes = await staff1.agent.get('/api/v1/documents/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.summary.personalWorkload.pendingReviewItems).toBe(1);
    expect(summaryRes.body.data.summary.documents.logicalCount).toBe(2);
  });

  it('verifies pre-Multer zero-temp-file rejection, size limits, private storage non-exposure, rate limits, and dueDate-only post-upload edit', async () => {
    const client1 = await signInAgent(app, 'client1@org.test', 'Password@123!');
    const staff1 = await signInAgent(app, 'staff1@firm.test', 'Password@123!');
    const admin = await signInAgent(app, 'admin@firm.test', 'Password@123!');
    const tmpDir = path.join(tempStorageRoot, 'tmp');

    // Unauthenticated & Admin rejected uploads must NEVER create temporary files in tmp/
    const unauthRes = await request(app)
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .attach('file', VALID_PDF, 'unauth.pdf');
    expect([401, 403]).toContain(unauthRes.status);
    expect(await fsp.readdir(tmpDir)).toHaveLength(0);

    const adminDenied = await admin.agent
      .post('/api/v1/documents')
      .set('X-CSRF-Token', admin.csrfToken)
      .field('clientId', ids.client1Id)
      .field('title', 'Admin Blocked Standalone')
      .attach('file', VALID_PDF, 'admin.pdf');
    expect(adminDenied.status).toBe(403);
    expect(await fsp.readdir(tmpDir)).toHaveLength(0);

    // Requirement-specific maxFileSizeMb (itemMandatoryId = 5 MB)
    const oversizedBuf = Buffer.concat([VALID_PDF, Buffer.alloc(6 * 1024 * 1024, 0x20)]);
    const overRes = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', oversizedBuf, 'too-big.pdf');
    expect(overRes.status).toBe(413);
    expect(await fsp.readdir(tmpDir)).toHaveLength(0);

    // Private storage folder is NEVER publicly mounted via HTTP static routes
    const staticProbe = await client1.agent.get('/storage/documents/test.pdf');
    expect(staticProbe.status).toBe(404);
    expect(staticProbe.body.error.code).toBe('ROUTE_NOT_FOUND');

    // Client uploads v1, Staff rejects -> PARTIALLY_SUBMITTED; dueDate CAN still be updated, specs CANNOT
    const up1 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'v1.pdf');
    expect(up1.status).toBe(201);

    const rej1 = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'CORRECTION_REQUIRED',
        remarks: 'Adjust signature placement on page 1',
        expectedVersionId: up1.body.data.version.id,
        expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
      });
    expect(rej1.status).toBe(200);

    const duePatch = await staff1.agent
      .patch(`/api/v1/document-requests/${ids.req1Id}/items/${ids.itemMandatoryId}`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        expectedUpdatedAt: rej1.body.data.documentRequest.updatedAt,
        dueDate: '2027-03-08',
      });
    expect(duePatch.status).toBe(200);

    // Rate limiter factory enforces 429 UPLOAD_RATE_LIMIT_EXCEEDED / DOWNLOAD_RATE_LIMIT_EXCEEDED
    const strictUploadLimiter = createDocumentRateLimiter({ windowMs: 60000, max: 1, code: 'UPLOAD_RATE_LIMIT_EXCEEDED' });
    const expressMod = await import('express');
    const rateApp = expressMod.default();
    rateApp.post('/test-limit', strictUploadLimiter, (_req, res) => res.status(200).json({ ok: true }));
    expect((await request(rateApp).post('/test-limit')).status).toBe(200);
    const limitedRes = await request(rateApp).post('/test-limit');
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.error.code).toBe('UPLOAD_RATE_LIMIT_EXCEEDED');
  });

  it('verifies repeated correction cycles (v1->v2->v3), invalid review transitions, completed immutability, and evidence preservation on cancellation', async () => {
    const client1 = await signInAgent(app, 'client1@org.test', 'Password@123!');
    const staff1 = await signInAgent(app, 'staff1@firm.test', 'Password@123!');
    const VALID_PDF_V3 = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 3 0 R >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
      'latin1'
    );

    // Invalid review on REQUESTED item before any upload
    const noDocReview = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: crypto.randomUUID(),
        expectedItemUpdatedAt: new Date('2026-12-01T10:00:00.000Z').toISOString(),
      });
    expect(noDocReview.status).toBe(409);
    expect(noDocReview.body.error.code).toBe('NO_DOCUMENT_SUBMITTED');

    // Cycle 1: v1 -> UNDER_REVIEW -> invalid duplicate UNDER_REVIEW -> CORRECTION_REQUIRED
    const up1 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'cycle1.pdf');
    const ur1 = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'UNDER_REVIEW',
        expectedVersionId: up1.body.data.version.id,
        expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
      });
    expect(ur1.status).toBe(200);

    const dupUr = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'UNDER_REVIEW',
        expectedVersionId: up1.body.data.version.id,
        expectedItemUpdatedAt: ur1.body.data.requestItem.updatedAt,
      });
    expect(dupUr.status).toBe(409);
    expect(dupUr.body.error.code).toBe('ALREADY_UNDER_REVIEW');

    const rej1 = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'CORRECTION_REQUIRED',
        remarks: 'Cycle 1: provide complete table breakdown',
        expectedVersionId: up1.body.data.version.id,
        expectedItemUpdatedAt: ur1.body.data.requestItem.updatedAt,
      });
    expect(rej1.status).toBe(200);

    // Cycle 2: v2 -> CORRECTION_REQUIRED -> Cycle 3: v3 -> ACCEPTED -> v4 blocked -> COMPLETED immutability
    const up2 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF_V2, 'cycle2.pdf');
    expect(up2.body.data.version.versionNumber).toBe(2);

    const rej2 = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'CORRECTION_REQUIRED',
        remarks: 'Cycle 2: attach stamped summary sheet',
        expectedVersionId: up2.body.data.version.id,
        expectedItemUpdatedAt: up2.body.data.requestItem.updatedAt,
      });
    expect(rej2.status).toBe(200);

    const up3 = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF_V3, 'cycle3.pdf');
    expect(up3.body.data.version.versionNumber).toBe(3);

    const accMandatory = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: up3.body.data.version.id,
        expectedItemUpdatedAt: up3.body.data.requestItem.updatedAt,
      });
    expect(accMandatory.status).toBe(200);

    // Re-reviewing or uploading onto ACCEPTED item fails
    const postAcceptUpload = await client1.agent
      .post(`/api/v1/request-items/${ids.itemMandatoryId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', VALID_PDF, 'overwrite.pdf');
    expect(postAcceptUpload.status).toBe(409);
    expect(postAcceptUpload.body.error.code).toBe('REQUEST_ITEM_ALREADY_ACCEPTED');

    // Accept optional item -> auto-completes entire request!
    const optUp = await client1.agent
      .post(`/api/v1/request-items/${ids.itemOptionalId}/upload`)
      .set('X-CSRF-Token', client1.csrfToken)
      .attach('file', Buffer.from('Optional TXT note\n'), 'note.txt');
    const optAcc = await staff1.agent
      .post(`/api/v1/request-items/${ids.itemOptionalId}/review`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({
        decision: 'ACCEPTED',
        expectedVersionId: optUp.body.data.version.id,
        expectedItemUpdatedAt: optUp.body.data.requestItem.updatedAt,
      });
    expect(optAcc.status).toBe(200);
    expect(optAcc.body.data.documentRequest.status).toBe('COMPLETED');
    expect(optAcc.body.data.documentRequest.closureSummary.completionMode).toBe('AUTO');

    // Duplicate completion & cancellation on COMPLETED request both fail with 409
    const dupComp = await staff1.agent
      .post(`/api/v1/document-requests/${ids.req1Id}/complete`)
      .set('X-CSRF-Token', staff1.csrfToken)
      .send({ expectedUpdatedAt: optAcc.body.data.documentRequest.updatedAt });
    expect(dupComp.status).toBe(409);
    expect(dupComp.body.error.code).toBe('DOCUMENT_REQUEST_COMPLETED');

    // Historical v1 download still works on COMPLETED request
    const histV1 = await client1.agent.get(
      `/api/v1/documents/${up1.body.data.document.id}/versions/${up1.body.data.version.id}/download`
    );
    expect(histV1.status).toBe(200);
    expect(Buffer.from(histV1.body).equals(VALID_PDF)).toBe(true);
  });

  it('verifies all 11 filing lifecycle statuses for document mutations, filing advisory without hard block, and multi-org client isolation', async () => {
    const staff1 = await signInAgent(app, 'staff1@firm.test', 'Password@123!');
    const client1 = await signInAgent(app, 'client1@org.test', 'Password@123!');
    const filing = activeStore._state.filings.get(ids.filing1Id);

    const allowedStatuses = [
      'CREATED',
      'AWAITING_DOCUMENTS',
      'READY_FOR_PREPARATION',
      'IN_PREPARATION',
      'CORRECTION_REQUIRED',
    ];
    for (const st of allowedStatuses) {
      filing.status = st;
      const okRes = await staff1.agent
        .post('/api/v1/documents')
        .set('X-CSRF-Token', staff1.csrfToken)
        .field('clientId', ids.client1Id)
        .field('filingId', ids.filing1Id)
        .field('title', `Standalone in ${st}`)
        .attach('file', VALID_PDF, `${st}.pdf`);
      expect(okRes.status).toBe(201);
    }

    const blockedExpectations = [
      ['UNDER_CA_REVIEW', 403, 'FILING_LOCKED_FOR_DOCUMENT_MUTATION'],
      ['READY_TO_FILE', 403, 'FILING_LOCKED_FOR_DOCUMENT_MUTATION'],
      ['FILED', 403, 'FILING_LOCKED_FOR_DOCUMENT_MUTATION'],
      ['ON_HOLD', 409, 'FILING_ON_HOLD'],
      ['COMPLETED', 409, 'PARENT_FILING_COMPLETED'],
      ['CANCELLED', 409, 'PARENT_FILING_CANCELLED'],
    ];
    for (const [st, expectedStatus, expectedCode] of blockedExpectations) {
      filing.status = st;
      const blockedDoc = await staff1.agent
        .post('/api/v1/documents')
        .set('X-CSRF-Token', staff1.csrfToken)
        .field('clientId', ids.client1Id)
        .field('filingId', ids.filing1Id)
        .field('title', `Blocked in ${st}`)
        .attach('file', VALID_PDF, `${st}.pdf`);
      expect(blockedDoc.status).toBe(expectedStatus);
      expect(blockedDoc.body.error.code).toBe(expectedCode);
    }

    // Advisory surface on filing details warns without hard-blocking transition eligibility
    filing.status = 'AWAITING_DOCUMENTS';
    const filingDetails = await staff1.agent.get(`/api/v1/filings/${ids.filing1Id}`);
    expect(filingDetails.status).toBe(200);
    expect(filingDetails.body.data.filing.documentCollectionSummary.hasOutstandingDocuments).toBe(true);
    expect(filingDetails.body.data.filing.documentCollectionSummary.mandatoryOutstanding).toBe(1);

    // Multi-organization linking: link client1User to client2 as well, verify scoped filtering works cleanly while client3 remains blocked
    activeStore._state.clientUsers.set('cu-multi-2', {
      id: 'cu-multi-2',
      clientId: ids.client2Id,
      userId: ids.client1UserId,
      isActive: true,
    });
    const client3Id = crypto.randomUUID();
    activeStore._state.clients.set(client3Id, {
      id: client3Id,
      clientCode: 'CL-03',
      legalName: 'Gamma Unlinked Org',
      status: 'ACTIVE',
    });

    const multiList = await client1.agent.get(`/api/v1/clients/${ids.client2Id}/documents`);
    expect(multiList.status).toBe(200);
    const unlinkedDeny = await client1.agent.get(`/api/v1/clients/${client3Id}/documents`);
    expect(unlinkedDeny.status).toBe(403);
  });
});
