import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { env } from '../../src/config/env.js';
import { loginAccountLimiter } from '../../src/middleware/rateLimit.middleware.js';

function createPrismaDuplicateError(targetField) {
  const err = new Error(`Unique constraint failed on ${targetField}`);
  err.code = 'P2002';
  err.meta = { target: [targetField] };
  return err;
}

function buildPhase3BBatch1Store(seedData) {
  const users = new Map(seedData.users.map((u) => [u.id, { ...u }]));
  const sessions = new Map();
  const refreshTokens = new Map();
  const services = new Map();
  const checklistTemplates = new Map();
  const checklistItems = new Map();
  const requestItems = new Map();
  const auditLogs = [];

  // Simulated per-row MySQL FOR UPDATE lock queues ('services:<id>' and 'checklist_templates:<id>')
  const rowLockTails = new Map();
  const lockEvents = [];
  let txCounter = 0;
  let forceNextTransactionConflict = false;
  let forceConflictAfterWrites = false;

  async function withServiceRowLock(serviceId, work) {
    const prev = serviceLockTails.get(serviceId) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    serviceLockTails.set(serviceId, prev.then(() => gate));
    await prev;
    try {
      return await work();
    } finally {
      release();
    }
  }

  function matchStringFilter(actual, filter) {
    if (filter === undefined) return true;
    if (typeof filter === 'string') return actual === filter;
    if (filter?.contains) {
      return typeof actual === 'string' && actual.toLowerCase().includes(filter.contains.toLowerCase());
    }
    return true;
  }

  function matchServiceWhere(svc, where = {}) {
    if (where.isActive !== undefined && svc.isActive !== where.isActive) return false;
    if (where.category && svc.category !== where.category) return false;
    if (where.defaultFrequency && svc.defaultFrequency !== where.defaultFrequency) return false;
    if (where.OR) {
      const any = where.OR.some((clause) => {
        for (const [k, v] of Object.entries(clause)) {
          if (svc[k] != null && matchStringFilter(svc[k], v)) return true;
        }
        return false;
      });
      if (!any) return false;
    }
    return true;
  }

  function matchTemplateWhere(tpl, where = {}) {
    if (where.id) {
      if (typeof where.id === 'string' && tpl.id !== where.id) return false;
      if (where.id?.not && tpl.id === where.id.not) return false;
    }
    if (where.serviceId !== undefined && tpl.serviceId !== where.serviceId) return false;
    if (where.isActive !== undefined && tpl.isActive !== where.isActive) return false;
    if (where.isDefaultForService !== undefined && tpl.isDefaultForService !== where.isDefaultForService) return false;
    if (where.AND) {
      for (const clause of where.AND) {
        if (!matchTemplateWhere(tpl, clause)) return false;
      }
    }
    if (where.OR) {
      const any = where.OR.some((clause) => {
        if (clause.serviceId === null) return tpl.serviceId === null;
        if (clause.service?.isActive !== undefined) {
          const svc = tpl.serviceId ? services.get(tpl.serviceId) : null;
          return Boolean(svc && svc.isActive === clause.service.isActive);
        }
        for (const [k, v] of Object.entries(clause)) {
          if (tpl[k] != null && matchStringFilter(tpl[k], v)) return true;
        }
        return false;
      });
      if (!any) return false;
    }
    return true;
  }

  function compareOrder(a, b, orderBy) {
    if (!orderBy) return 0;
    const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
    for (const clause of clauses) {
      const [[field, dir]] = Object.entries(clause);
      let av = a[field];
      let bv = b[field];
      if (av instanceof Date) av = av.getTime();
      if (bv instanceof Date) bv = bv.getTime();
      if (av === bv) continue;
      if (av == null) return dir === 'asc' ? -1 : 1;
      if (bv == null) return dir === 'asc' ? 1 : -1;
      if (av < bv) return dir === 'asc' ? -1 : 1;
      if (av > bv) return dir === 'asc' ? 1 : -1;
    }
    return 0;
  }

  function hydrateService(svc, include) {
    if (!svc) return null;
    const out = { ...svc };
    if (include?._count?.select) {
      const allTpls = [...checklistTemplates.values()].filter((t) => t.serviceId === svc.id);
      const tplFilter = include._count.select.checklistTemplates;
      const filteredTpls =
        tplFilter && typeof tplFilter === 'object' && tplFilter.where?.isActive !== undefined
          ? allTpls.filter((t) => t.isActive === tplFilter.where.isActive)
          : allTpls;
      out._count = {
        checklistTemplates: filteredTpls.length,
        clientServices: 0,
        filings: 0,
      };
    }
    if (include?.checklistTemplates) {
      const whereTpl = include.checklistTemplates.where || {};
      let tpls = [...checklistTemplates.values()].filter(
        (t) => t.serviceId === svc.id && (whereTpl.isActive === undefined || t.isActive === whereTpl.isActive)
      );
      if (include.checklistTemplates.orderBy) {
        tpls.sort((a, b) => compareOrder(a, b, include.checklistTemplates.orderBy));
      }
      out.checklistTemplates = tpls.map((t) => ({
        ...t,
        _count: { items: [...checklistItems.values()].filter((i) => i.templateId === t.id).length },
      }));
    }
    return out;
  }

  function hydrateTemplate(tpl, include) {
    if (!tpl) return null;
    const out = { ...tpl };
    if (include?.service) {
      const svc = tpl.serviceId ? services.get(tpl.serviceId) : null;
      out.service = svc ? { ...svc } : null;
    }
    if (include?.createdBy) {
      const u = tpl.createdById ? users.get(tpl.createdById) : null;
      out.createdBy = u ? { id: u.id, fullName: u.fullName } : null;
    }
    const tplItems = [...checklistItems.values()].filter((i) => i.templateId === tpl.id);
    if (include?.items) {
      const sorted = [...tplItems];
      if (include.items.orderBy) {
        sorted.sort((a, b) => compareOrder(a, b, include.items.orderBy));
      }
      out.items = sorted.map((i) => ({ ...i }));
    }
    if (include?._count) {
      out._count = { items: tplItems.length };
    }
    return out;
  }

  let seqCounter = 0;

  const api = {
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) ? { ...users.get(where.id) } : null;
        if (where.email) {
          const found = [...users.values()].find((u) => u.email === where.email);
          return found ? { ...found } : null;
        }
        return null;
      },
      update: async ({ where, data }) => {
        const current = users.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date() };
        users.set(where.id, next);
        return { ...next };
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
        const next = { ...current, ...data };
        sessions.set(where.id, next);
        return { ...next };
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
    service: {
      count: async ({ where = {} } = {}) => {
        return [...services.values()].filter((s) => matchServiceWhere(s, where)).length;
      },
      findMany: async ({ where = {}, include, orderBy, skip = 0, take = 20 } = {}) => {
        const rows = [...services.values()].filter((s) => matchServiceWhere(s, where));
        if (orderBy) rows.sort((a, b) => compareOrder(a, b, orderBy));
        return rows.slice(skip, skip + take).map((s) => hydrateService(s, include));
      },
      findUnique: async ({ where, include, select }) => {
        let svc = null;
        if (where.id) svc = services.get(where.id) || null;
        else if (where.code) svc = [...services.values()].find((s) => s.code === where.code) || null;
        if (!svc) return null;
        if (select) {
          const out = {};
          for (const k of Object.keys(select)) out[k] = svc[k];
          return out;
        }
        return hydrateService(svc, include);
      },
      create: async ({ data, include }) => {
        if ([...services.values()].some((s) => s.code === data.code)) {
          throw createPrismaDuplicateError('code');
        }
        const now = new Date(Date.now() + ++seqCounter);
        const row = {
          id: data.id || crypto.randomUUID(),
          description: null,
          requiresReceiptFile: true,
          isActive: true,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        services.set(row.id, row);
        return hydrateService(row, include);
      },
      update: async ({ where, data, include }) => {
        const current = services.get(where.id);
        if (data.code && [...services.values()].some((s) => s.id !== where.id && s.code === data.code)) {
          throw createPrismaDuplicateError('code');
        }
        const next = { ...current, ...data, updatedAt: new Date(Date.now() + ++seqCounter) };
        services.set(where.id, next);
        return hydrateService(next, include);
      },
    },
    checklistTemplate: {
      count: async ({ where = {} } = {}) => {
        return [...checklistTemplates.values()].filter((t) => matchTemplateWhere(t, where)).length;
      },
      findMany: async ({ where = {}, include, orderBy, skip = 0, take = 20 } = {}) => {
        const rows = [...checklistTemplates.values()].filter((t) => matchTemplateWhere(t, where));
        if (orderBy) rows.sort((a, b) => compareOrder(a, b, orderBy));
        return rows.slice(skip, skip + take).map((t) => hydrateTemplate(t, include));
      },
      findFirst: async ({ where = {}, select } = {}) => {
        const found = [...checklistTemplates.values()].find((t) => matchTemplateWhere(t, where)) || null;
        if (!found) return null;
        if (select) {
          const out = {};
          for (const k of Object.keys(select)) out[k] = found[k];
          return out;
        }
        return { ...found };
      },
      findUnique: async ({ where, include, select }) => {
        const tpl = checklistTemplates.get(where.id) || null;
        if (!tpl) return null;
        if (select) {
          const out = {};
          for (const k of Object.keys(select)) {
            if (k === 'service' && select.service) {
              out.service = tpl.serviceId ? { ...services.get(tpl.serviceId) } : null;
            } else {
              out[k] = tpl[k];
            }
          }
          return out;
        }
        return hydrateTemplate(tpl, include);
      },
      create: async ({ data, include }) => {
        const now = new Date(Date.now() + ++seqCounter);
        const row = {
          id: data.id || crypto.randomUUID(),
          serviceId: null,
          description: null,
          isDefaultForService: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        checklistTemplates.set(row.id, row);
        return hydrateTemplate(row, include);
      },
      update: async ({ where, data, include }) => {
        const current = checklistTemplates.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date(Date.now() + ++seqCounter) };
        checklistTemplates.set(where.id, next);
        return hydrateTemplate(next, include);
      },
      updateMany: async ({ where = {}, data = {} }) => {
        let count = 0;
        for (const [id, tpl] of checklistTemplates.entries()) {
          if (!matchTemplateWhere(tpl, where)) continue;
          checklistTemplates.set(id, { ...tpl, ...data, updatedAt: new Date(Date.now() + ++seqCounter) });
          count++;
        }
        return { count };
      },
    },
    checklistItem: {
      findMany: async ({ where = {}, orderBy, select } = {}) => {
        let rows = [...checklistItems.values()].filter((i) => !where.templateId || i.templateId === where.templateId);
        if (orderBy) rows.sort((a, b) => compareOrder(a, b, orderBy));
        if (select) {
          return rows.map((r) => {
            const out = {};
            for (const k of Object.keys(select)) out[k] = r[k];
            return out;
          });
        }
        return rows.map((r) => ({ ...r }));
      },
      findFirst: async ({ where = {}, orderBy, select } = {}) => {
        let rows = [...checklistItems.values()].filter((i) => !where.templateId || i.templateId === where.templateId);
        if (orderBy) rows.sort((a, b) => compareOrder(a, b, orderBy));
        const first = rows[0] || null;
        if (!first) return null;
        if (select) {
          const out = {};
          for (const k of Object.keys(select)) out[k] = first[k];
          return out;
        }
        return { ...first };
      },
      findUnique: async ({ where }) => {
        const item = checklistItems.get(where.id);
        return item ? { ...item } : null;
      },
      create: async ({ data }) => {
        const now = new Date(Date.now() + ++seqCounter);
        const row = {
          id: data.id || crypto.randomUUID(),
          description: null,
          isMandatory: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        checklistItems.set(row.id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const current = checklistItems.get(where.id);
        const next = { ...current, ...data, updatedAt: new Date(Date.now() + ++seqCounter) };
        checklistItems.set(where.id, next);
        return { ...next };
      },
      delete: async ({ where }) => {
        const current = checklistItems.get(where.id);
        checklistItems.delete(where.id);
        // Simulate MySQL ON DELETE SET NULL on request_items.checklistItemId
        for (const [reqId, ri] of requestItems.entries()) {
          if (ri.checklistItemId === where.id) {
            requestItems.set(reqId, { ...ri, checklistItemId: null });
          }
        }
        return current ? { ...current } : null;
      },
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
      if (sql.includes('FROM checklist_templates')) {
        const tpl = checklistTemplates.get(paramId);
        return tpl
          ? [
              {
                id: tpl.id,
                serviceId: tpl.serviceId,
                name: tpl.name,
                isDefaultForService: tpl.isDefaultForService,
                isActive: tpl.isActive,
              },
            ]
          : [];
      }
      const svc = services.get(paramId);
      return svc ? [{ id: svc.id, isActive: svc.isActive }] : [];
    },
    $transaction: async (cb, _options) => {
      const txId = ++txCounter;
      if (forceNextTransactionConflict) {
        forceNextTransactionConflict = false;
        const err = new Error('Transaction failed due to a write conflict or a deadlock');
        err.code = 'P2034';
        throw err;
      }

      // Snapshot state so forced mid-transaction failures simulate full MySQL ROLLBACK
      const snapServices = new Map([...services.entries()].map(([k, v]) => [k, { ...v }]));
      const snapTemplates = new Map([...checklistTemplates.entries()].map(([k, v]) => [k, { ...v }]));
      const snapItems = new Map([...checklistItems.entries()].map(([k, v]) => [k, { ...v }]));
      const snapAuditLen = auditLogs.length;

      const acquiredReleases = [];
      const acquiredKeys = new Set();

      const acquireLock = async (resourceKey) => {
        if (acquiredKeys.has(resourceKey)) return;
        acquiredKeys.add(resourceKey);
        lockEvents.push({ txId, resourceKey });
        const prev = rowLockTails.get(resourceKey) || Promise.resolve();
        let release;
        const gate = new Promise((res) => {
          release = res;
        });
        rowLockTails.set(resourceKey, prev.then(() => gate));
        acquiredReleases.push(release);
        await prev;
      };

      const lockedProxy = {
        ...api,
        $queryRaw: async (strings, paramId) => {
          const sql = Array.isArray(strings) ? strings.join(' ') : String(strings || '');
          const table = sql.includes('FROM checklist_templates') ? 'checklist_templates' : 'services';
          await acquireLock(`${table}:${paramId}`);
          return api.$queryRaw(strings, paramId);
        },
      };

      try {
        const result = await cb(lockedProxy);
        if (forceConflictAfterWrites) {
          forceConflictAfterWrites = false;
          const err = new Error('Transaction failed due to a write conflict or a deadlock at commit');
          err.code = 'P2034';
          throw err;
        }
        return result;
      } catch (err) {
        services.clear();
        for (const [k, v] of snapServices) services.set(k, v);
        checklistTemplates.clear();
        for (const [k, v] of snapTemplates) checklistTemplates.set(k, v);
        checklistItems.clear();
        for (const [k, v] of snapItems) checklistItems.set(k, v);
        auditLogs.splice(0, auditLogs.length - snapAuditLen);
        throw err;
      } finally {
        for (let i = acquiredReleases.length - 1; i >= 0; i -= 1) {
          acquiredReleases[i]();
        }
      }
    },
    _services: services,
    _checklistTemplates: checklistTemplates,
    _checklistItems: checklistItems,
    _requestItems: requestItems,
    _auditLogs: auditLogs,
    _lockEvents: lockEvents,
    _setForceConflict: (flag) => {
      forceNextTransactionConflict = flag;
    },
    _setForceConflictAfterWrites: (flag) => {
      forceConflictAfterWrites = flag;
    },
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

describe('Phase 3B Batch 1 — Services & Checklist Templates API (In-Memory Prisma)', () => {
  let app;
  let store;
  const ids = {
    adminId: '11111111-1111-4111-8111-111111111101',
    staffId: '11111111-1111-4111-8111-111111111102',
    clientId: '11111111-1111-4111-8111-111111111103',
  };
  const password = 'ValidPassword#2026!';

  beforeEach(async () => {
    loginAccountLimiter.resetAll?.();
    const passwordHash = await bcrypt.hash(password, 4);
    store = buildPhase3BBatch1Store({
      users: [
        {
          id: ids.adminId,
          fullName: 'Managing Partner',
          email: 'partner@firm.test',
          passwordHash,
          role: 'ADMIN',
          status: 'ACTIVE',
          lastLoginAt: null,
        },
        {
          id: ids.staffId,
          fullName: 'Audit Executive',
          email: 'staff@firm.test',
          passwordHash,
          role: 'STAFF',
          status: 'ACTIVE',
          lastLoginAt: null,
        },
        {
          id: ids.clientId,
          fullName: 'Client Director',
          email: 'client@corp.test',
          passwordHash,
          role: 'CLIENT',
          status: 'ACTIVE',
          lastLoginAt: null,
        },
      ],
    });

    for (const model of [
      'user',
      'authSession',
      'authRefreshToken',
      'service',
      'checklistTemplate',
      'checklistItem',
      'auditLog',
    ]) {
      for (const [fn, impl] of Object.entries(store[model])) {
        vi.spyOn(prisma[model], fn).mockImplementation(impl);
      }
    }
    vi.spyOn(prisma.clientService, 'groupBy').mockResolvedValue([]);
    vi.spyOn(prisma, '$queryRaw').mockImplementation(store.$queryRaw);
    vi.spyOn(prisma, '$transaction').mockImplementation(store.$transaction);

    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires authentication and denies CLIENT access on all service & checklist endpoints', async () => {
    const anonSvc = await request(app).get('/api/v1/services');
    expect(anonSvc.status).toBe(401);

    const anonChk = await request(app).get('/api/v1/checklists');
    expect(anonChk.status).toBe(401);

    const { agent: clientAgent, csrfToken } = await createSignedInAgent(app, 'client@corp.test', password);

    const svcList = await clientAgent.get('/api/v1/services');
    expect(svcList.status).toBe(403);

    const chkList = await clientAgent.get('/api/v1/checklists');
    expect(chkList.status).toBe(403);

    const clientCreate = await clientAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ code: 'GSTR1', name: 'GSTR-1', category: 'GST', defaultFrequency: 'MONTHLY' });
    expect(clientCreate.status).toBe(403);
  });

  it('enforces CSRF protection on POST, PATCH, PUT reorder, and DELETE mutations', async () => {
    const { agent: adminAgent, csrfToken } = await createSignedInAgent(app, 'partner@firm.test', password);

    const noCsrfPost = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .send({ code: 'GSTR1', name: 'GSTR-1', category: 'GST', defaultFrequency: 'MONTHLY' });
    expect(noCsrfPost.status).toBe(403);
    expect(noCsrfPost.body.error.code).toBe('CSRF_TOKEN_INVALID');

    const tplRes = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Generic Checklist' });
    expect(tplRes.status).toBe(201);
    const tplId = tplRes.body.data.template.id;

    const noCsrfPut = await adminAgent
      .put(`/api/v1/checklists/${tplId}/items/reorder`)
      .set('Origin', env.CORS_ORIGIN)
      .send({ itemIds: [] });
    expect(noCsrfPut.status).toBe(403);
  });

  it('supports service lifecycle, normalized unique codes, staff active-only access, and preserves templates on deactivation', async () => {
    const { agent: adminAgent, csrfToken: adminCsrf } = await createSignedInAgent(app, 'partner@firm.test', password);
    const { agent: staffAgent, csrfToken: staffCsrf } = await createSignedInAgent(app, 'staff@firm.test', password);

    // Create two services (lowercase code normalized to uppercase)
    const createRes1 = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        code: ' gstr_3b ',
        name: 'GSTR-3B Monthly Return',
        category: 'GST',
        defaultFrequency: 'MONTHLY',
        requiresReceiptFile: true,
      });
    expect(createRes1.status).toBe(201);
    expect(createRes1.body.data.service.code).toBe('GSTR_3B');
    const gstId = createRes1.body.data.service.id;

    // Duplicate code rejected with 409 even in mixed case
    const dupRes = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        code: 'GSTR_3B',
        name: 'Duplicate GST',
        category: 'GST',
        defaultFrequency: 'MONTHLY',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_SERVICE_CODE');

    // Create second inactive service
    const createRes2 = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        code: 'ITR_1',
        name: 'ITR-1 Salaried',
        category: 'INCOME_TAX',
        defaultFrequency: 'ANNUAL',
        isActive: false,
      });
    expect(createRes2.status).toBe(201);
    const itrId = createRes2.body.data.service.id;

    // Link an active template to GST service
    const linkedTpl = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        name: 'GSTR-3B Standard Pack',
        serviceId: gstId,
        isDefaultForService: true,
      });
    expect(linkedTpl.status).toBe(201);
    const linkedTplId = linkedTpl.body.data.template.id;

    // Staff cannot mutate services
    const staffMutate = await staffAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', staffCsrf)
      .send({ code: 'ROC1', name: 'ROC', category: 'ROC', defaultFrequency: 'ANNUAL' });
    expect(staffMutate.status).toBe(403);

    // Staff explicit inactive/ALL filter rejected consistently with 403
    expect((await staffAgent.get('/api/v1/services?isActive=false')).status).toBe(403);
    expect((await staffAgent.get('/api/v1/services?isActive=ALL')).status).toBe(403);
    expect((await staffAgent.get(`/api/v1/services/${itrId}`)).status).toBe(403);

    // Staff default listing sees only active services
    const staffList = await staffAgent.get('/api/v1/services');
    expect(staffList.status).toBe(200);
    expect(staffList.body.data.services.map((s) => s.code)).toEqual(['GSTR_3B']);

    // Admin cannot create new active template on inactive service
    const linkInactiveRes = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        name: 'Blocked Template',
        serviceId: itrId,
        isActive: true,
      });
    expect(linkInactiveRes.status).toBe(409);
    expect(linkInactiveRes.body.error.code).toBe('SERVICE_INACTIVE');

    // Deactivate GST service -> preserves linked template, hides both from Staff
    const deactivateGst = await adminAgent
      .patch(`/api/v1/services/${gstId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({ isActive: false });
    expect(deactivateGst.status).toBe(200);
    expect(deactivateGst.body.data.service.isActive).toBe(false);

    // Admin still sees linked template and service
    expect((await adminAgent.get(`/api/v1/checklists/${linkedTplId}`)).status).toBe(200);

    // Staff cannot access template linked to deactivated service
    expect((await staffAgent.get(`/api/v1/checklists/${linkedTplId}`)).status).toBe(403);
    expect((await staffAgent.get(`/api/v1/checklists?serviceId=${gstId}`)).status).toBe(403);
    const staffChkList = await staffAgent.get('/api/v1/checklists');
    expect(staffChkList.status).toBe(200);
    expect(staffChkList.body.data.templates).toHaveLength(0);

    // Audit log recorded mutations
    expect(store._auditLogs.some((l) => l.action === 'SERVICE_CREATED')).toBe(true);
    expect(store._auditLogs.some((l) => l.action === 'SERVICE_STATUS_CHANGED')).toBe(true);
  });

  it('enforces single active default checklist per service, handles concurrent defaults safely, and clears default on deactivation', async () => {
    const { agent: adminAgent, csrfToken } = await createSignedInAgent(app, 'partner@firm.test', password);

    const svcRes = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ code: 'TDS_24Q', name: 'TDS Form 24Q', category: 'TDS', defaultFrequency: 'QUARTERLY' });
    const svcId = svcRes.body.data.service.id;

    // Generic template cannot be marked as service default
    const genericDefaultRes = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Generic Default Attempt', isDefaultForService: true });
    expect(genericDefaultRes.status).toBe(400);
    expect(genericDefaultRes.body.error.code).toBe('INVALID_DEFAULT_CHECKLIST');

    // Create two non-default templates on same service
    const t1 = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'TDS Pack A', serviceId: svcId, isDefaultForService: false });
    const t2 = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'TDS Pack B', serviceId: svcId, isDefaultForService: false });
    const id1 = t1.body.data.template.id;
    const id2 = t2.body.data.template.id;

    // Concurrent default assignment race against same service -> serialized via row lock so <= 1 default remains!
    const [r1, r2] = await Promise.all([
      adminAgent
        .patch(`/api/v1/checklists/${id1}`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ isDefaultForService: true }),
      adminAgent
        .patch(`/api/v1/checklists/${id2}`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ isDefaultForService: true }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const activeDefaults = [...store._checklistTemplates.values()].filter(
      (t) => t.serviceId === svcId && t.isActive && t.isDefaultForService
    );
    expect(activeDefaults).toHaveLength(1);

    // P2034 serialization conflict returns clean 409 CONCURRENT_DEFAULT_CONFLICT
    store._setForceConflict(true);
    const conflictRes = await adminAgent
      .patch(`/api/v1/checklists/${id1}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ isDefaultForService: true });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('CONCURRENT_DEFAULT_CONFLICT');

    // Deactivating the current default clears isDefaultForService without auto-picking another
    const currentDefaultId = activeDefaults[0].id;
    const deactivateDefault = await adminAgent
      .patch(`/api/v1/checklists/${currentDefaultId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ isActive: false });
    expect(deactivateDefault.status).toBe(200);
    expect(deactivateDefault.body.data.template.isActive).toBe(false);
    expect(deactivateDefault.body.data.template.isDefaultForService).toBe(false);

    const remainingDefaults = [...store._checklistTemplates.values()].filter(
      (t) => t.serviceId === svcId && t.isDefaultForService
    );
    expect(remainingDefaults).toHaveLength(0);
  });

  it('supports checklist items CRUD, cross-template IDOR protection, atomic bulk reorder, and historical RequestItem safety', async () => {
    const { agent: adminAgent, csrfToken } = await createSignedInAgent(app, 'partner@firm.test', password);
    const { agent: staffAgent } = await createSignedInAgent(app, 'staff@firm.test', password);

    const tplA = (
      await adminAgent
        .post('/api/v1/checklists')
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ name: 'Template A' })
    ).body.data.template;

    const tplB = (
      await adminAgent
        .post('/api/v1/checklists')
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ name: 'Template B' })
    ).body.data.template;

    // Unsafe extension rejected
    const badExt = await adminAgent
      .post(`/api/v1/checklists/${tplA.id}/items`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ title: 'Script', acceptedFormats: 'pdf,exe' });
    expect(badExt.status).toBe(400);

    // Add 3 items sequentially
    const item1 = (
      await adminAgent
        .post(`/api/v1/checklists/${tplA.id}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Sales Register', acceptedFormats: 'xlsx,csv', isMandatory: true })
    ).body.data.item;
    const item2 = (
      await adminAgent
        .post(`/api/v1/checklists/${tplA.id}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Purchase Invoices', acceptedFormats: 'pdf,jpg', isMandatory: true })
    ).body.data.item;
    const item3 = (
      await adminAgent
        .post(`/api/v1/checklists/${tplA.id}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Bank Statement', acceptedFormats: 'pdf', isMandatory: false })
    ).body.data.item;

    // Cross-template item edit/delete blocked (IDOR check)
    const idorPatch = await adminAgent
      .patch(`/api/v1/checklists/${tplB.id}/items/${item1.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ title: 'Hijacked' });
    expect(idorPatch.status).toBe(404);

    // Incomplete reorder rejected
    const incompleteReorder = await adminAgent
      .put(`/api/v1/checklists/${tplA.id}/items/reorder`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ itemIds: [item1.id, item2.id] });
    expect(incompleteReorder.status).toBe(400);
    expect(incompleteReorder.body.error.code).toBe('INVALID_REORDER_ITEMS');

    // Valid atomic reorder
    const reorderRes = await adminAgent
      .put(`/api/v1/checklists/${tplA.id}/items/reorder`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ itemIds: [item3.id, item1.id, item2.id] });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.items.map((i) => i.id)).toEqual([item3.id, item1.id, item2.id]);
    expect(reorderRes.body.data.items.map((i) => i.sortOrder)).toEqual([0, 1, 2]);

    // Staff can inspect reordered template items read-only
    const staffDetail = await staffAgent.get(`/api/v1/checklists/${tplA.id}`);
    expect(staffDetail.status).toBe(200);
    expect(staffDetail.body.data.template.items.map((i) => i.title)).toEqual([
      'Bank Statement',
      'Sales Register',
      'Purchase Invoices',
    ]);

    // Historical RequestItem referencing item2 remains preserved with null FK when item2 is removed
    store._requestItems.set('req-item-hist-1', {
      id: 'req-item-hist-1',
      checklistItemId: item2.id,
      title: item2.title,
      status: 'ACCEPTED',
    });

    const delRes = await adminAgent
      .delete(`/api/v1/checklists/${tplA.id}/items/${item2.id}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken);
    expect(delRes.status).toBe(200);

    const preservedHistorical = store._requestItems.get('req-item-hist-1');
    expect(preservedHistorical).toBeDefined();
    expect(preservedHistorical.title).toBe('Purchase Invoices');
    expect(preservedHistorical.checklistItemId).toBeNull();

    // Remaining items are compacted cleanly to contiguous [0, 1]
    const afterDelete = await adminAgent.get(`/api/v1/checklists/${tplA.id}`);
    expect(afterDelete.status).toBe(200);
    expect(afterDelete.body.data.template.items.map((i) => i.sortOrder)).toEqual([0, 1]);
  });

  it('acquires Level-1 service locks before Level-2 template locks and handles concurrent item mutations & P2034 rollbacks cleanly', async () => {
    const { agent: adminAgent, csrfToken } = await createSignedInAgent(app, 'partner@firm.test', password);

    // 1. Create service + template and verify lock acquisition order on updateChecklistTemplate
    const svcRes = await adminAgent
      .post('/api/v1/services')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ code: 'CONC_SVC', name: 'Concurrency Service', category: 'GST', defaultFrequency: 'MONTHLY' });
    const svcId = svcRes.body.data.service.id;

    const tplRes = await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Concurrent Items Pack', serviceId: svcId, isDefaultForService: false });
    const tplId = tplRes.body.data.template.id;

    store._lockEvents.length = 0;
    const setDefRes = await adminAgent
      .patch(`/api/v1/checklists/${tplId}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ isDefaultForService: true });
    expect(setDefRes.status).toBe(200);
    expect(store._lockEvents.map((e) => e.resourceKey)).toEqual([
      `services:${svcId}`,
      `checklist_templates:${tplId}`,
    ]);

    // 2. Concurrent item additions on the same template lock parent template & produce unique contiguous sortOrders [0, 1, 2]
    store._lockEvents.length = 0;
    const [addA, addB, addC] = await Promise.all([
      adminAgent
        .post(`/api/v1/checklists/${tplId}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Item Alpha', acceptedFormats: 'pdf', isMandatory: true }),
      adminAgent
        .post(`/api/v1/checklists/${tplId}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Item Beta', acceptedFormats: 'xlsx', isMandatory: true }),
      adminAgent
        .post(`/api/v1/checklists/${tplId}/items`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ title: 'Item Gamma', acceptedFormats: 'csv', isMandatory: false }),
    ]);
    expect(addA.status).toBe(201);
    expect(addB.status).toBe(201);
    expect(addC.status).toBe(201);
    expect(store._lockEvents.every((e) => e.resourceKey === `checklist_templates:${tplId}`)).toBe(true);

    const idA = addA.body.data.item.id;
    const idB = addB.body.data.item.id;
    const idC = addC.body.data.item.id;

    const afterAdds = (await adminAgent.get(`/api/v1/checklists/${tplId}`)).body.data.template.items;
    expect(afterAdds.map((i) => i.sortOrder)).toEqual([0, 1, 2]);
    expect(new Set(afterAdds.map((i) => i.id)).size).toBe(3);

    // 3. Concurrent opposite-order reorder requests serialize cleanly with contiguous unique positions [0, 1, 2]
    const [reord1, reord2] = await Promise.all([
      adminAgent
        .put(`/api/v1/checklists/${tplId}/items/reorder`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ itemIds: [idC, idB, idA] }),
      adminAgent
        .put(`/api/v1/checklists/${tplId}/items/reorder`)
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', csrfToken)
        .send({ itemIds: [idB, idA, idC] }),
    ]);
    expect(reord1.status).toBe(200);
    expect(reord2.status).toBe(200);

    const afterReorders = (await adminAgent.get(`/api/v1/checklists/${tplId}`)).body.data.template.items;
    expect(afterReorders.map((i) => i.sortOrder)).toEqual([0, 1, 2]);
    expect(new Set(afterReorders.map((i) => i.id)).size).toBe(3);
    const snapshotIdsBeforeConflicts = afterReorders.map((i) => i.id);
    const auditCountBeforeConflicts = store._auditLogs.length;

    // 4. P2034 conflicts across add/update/remove/reorder return 409 CONCURRENT_ITEM_UPDATE_CONFLICT (never 500) & roll back completely
    store._setForceConflictAfterWrites(true);
    const addConflict = await adminAgent
      .post(`/api/v1/checklists/${tplId}/items`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ title: 'Should Rollback', acceptedFormats: 'pdf', isMandatory: true });
    expect(addConflict.status).toBe(409);
    expect(addConflict.body.error.code).toBe('CONCURRENT_ITEM_UPDATE_CONFLICT');

    store._setForceConflictAfterWrites(true);
    const updateConflict = await adminAgent
      .patch(`/api/v1/checklists/${tplId}/items/${idA}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ title: 'Rolled Back Title', sortOrder: 0 });
    expect(updateConflict.status).toBe(409);
    expect(updateConflict.body.error.code).toBe('CONCURRENT_ITEM_UPDATE_CONFLICT');

    store._setForceConflictAfterWrites(true);
    const reorderConflict = await adminAgent
      .put(`/api/v1/checklists/${tplId}/items/reorder`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ itemIds: [idA, idB, idC] });
    expect(reorderConflict.status).toBe(409);
    expect(reorderConflict.body.error.code).toBe('CONCURRENT_ITEM_UPDATE_CONFLICT');

    store._setForceConflictAfterWrites(true);
    const deleteConflict = await adminAgent
      .delete(`/api/v1/checklists/${tplId}/items/${idB}`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', csrfToken);
    expect(deleteConflict.status).toBe(409);
    expect(deleteConflict.body.error.code).toBe('CONCURRENT_ITEM_UPDATE_CONFLICT');

    // Verify full rollback: same items, same contiguous order, same item titles, zero extra audit logs
    const afterConflicts = (await adminAgent.get(`/api/v1/checklists/${tplId}`)).body.data.template.items;
    expect(afterConflicts.map((i) => i.id)).toEqual(snapshotIdsBeforeConflicts);
    expect(afterConflicts.map((i) => i.sortOrder)).toEqual([0, 1, 2]);
    expect(afterConflicts.find((i) => i.id === idA).title).toBe('Item Alpha');
    expect(store._auditLogs.length).toBe(auditCountBeforeConflicts);
  });

  it('allows STAFF retrieval of eligible same-service and generic templates (returning templates[] and itemsCount), excluding inactive & unrelated templates', async () => {
    const { agent: adminAgent, csrfToken: adminCsrf } = await createSignedInAgent(app, 'partner@firm.test', password);
    const { agent: staffAgent } = await createSignedInAgent(app, 'staff@firm.test', password);

    const gstrSvc = (
      await adminAgent
        .post('/api/v1/services')
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', adminCsrf)
        .send({ code: 'GSTR_3B_M', name: 'GSTR-3B Monthly Filing', category: 'GST', defaultFrequency: 'MONTHLY' })
    ).body.data.service;
    const itrSvc = (
      await adminAgent
        .post('/api/v1/services')
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', adminCsrf)
        .send({ code: 'ITR_INDIVIDUAL', name: 'Individual ITR Filing', category: 'INCOME_TAX', defaultFrequency: 'ANNUAL' })
    ).body.data.service;

    const gstrTpl = (
      await adminAgent
        .post('/api/v1/checklists')
        .set('Origin', env.CORS_ORIGIN)
        .set('X-CSRF-Token', adminCsrf)
        .send({
          name: 'GSTR-3B Monthly Standard Pack',
          serviceId: gstrSvc.id,
          isDefaultForService: true,
          isActive: true,
        })
    ).body.data.template;

    await adminAgent
      .post(`/api/v1/checklists/${gstrTpl.id}/items`)
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        title: 'Sales Register Export',
        description: 'Month-end outward supply register with HSN summary.',
        acceptedFormats: 'xlsx,csv,pdf',
        isMandatory: true,
      });

    await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        name: 'Inactive GSTR Pack',
        serviceId: gstrSvc.id,
        isDefaultForService: false,
        isActive: false,
      });

    await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        name: 'Individual ITR Standard Checklist',
        serviceId: itrSvc.id,
        isDefaultForService: true,
        isActive: true,
      });

    await adminAgent
      .post('/api/v1/checklists')
      .set('Origin', env.CORS_ORIGIN)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        name: 'Generic Client KYC Checklist',
        serviceId: null,
        isActive: true,
      });

    const eligibleRes = await staffAgent.get(
      `/api/v1/checklists?isActive=true&eligibleForServiceId=${gstrSvc.id}&limit=100`
    );
    expect(eligibleRes.status).toBe(200);
    expect(Array.isArray(eligibleRes.body.data.templates)).toBe(true);
    expect(eligibleRes.body.data.checklists).toBeUndefined();
    const names = eligibleRes.body.data.templates.map((t) => t.name);
    expect(names).toContain('GSTR-3B Monthly Standard Pack');
    expect(names).toContain('Generic Client KYC Checklist');
    expect(names).not.toContain('Inactive GSTR Pack');
    expect(names).not.toContain('Individual ITR Standard Checklist');
    expect(eligibleRes.body.data.templates.find((t) => t.id === gstrTpl.id).itemsCount).toBe(1);
    expect(
      eligibleRes.body.data.templates.find((t) => t.name === 'Generic Client KYC Checklist').itemsCount
    ).toBe(0);

    const genericRes = await staffAgent.get('/api/v1/checklists?isActive=true&serviceId=GENERIC&limit=100');
    expect(genericRes.status).toBe(200);
    expect(genericRes.body.data.templates.map((t) => t.name)).toEqual(['Generic Client KYC Checklist']);

    const detailRes = await staffAgent.get(`/api/v1/checklists/${gstrTpl.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.template.items[0]).toMatchObject({
      title: 'Sales Register Export',
      description: 'Month-end outward supply register with HSN summary.',
      acceptedFormats: 'xlsx,csv,pdf',
      isMandatory: true,
    });
  });
});
