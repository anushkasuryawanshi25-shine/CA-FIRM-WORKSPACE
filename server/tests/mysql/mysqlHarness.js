import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';

/**
 * Mandatory pre-flight isolation check before any live MySQL test executes mutations.
 */
export async function assertIsolatedTestDatabase(prisma) {
  if (!env.TEST_DATABASE_URL || !env.TEST_DATABASE_URL.trim()) {
    throw new Error('ABORT: TEST_DATABASE_URL is missing in environment configuration');
  }

  if (process.env.DATABASE_URL !== env.TEST_DATABASE_URL) {
    throw new Error('ABORT: Process DATABASE_URL must match TEST_DATABASE_URL during MySQL integration runs');
  }

  const rows = await prisma.$queryRawUnsafe('SELECT DATABASE() AS dbName, CURRENT_USER() AS currentUser');
  const dbName = rows?.[0]?.dbName;
  const currentUser = String(rows?.[0]?.currentUser || '');

  if (dbName !== 'ca_firm_workspace_test') {
    throw new Error(`ABORT: Connected database "${dbName}" is not "ca_firm_workspace_test"`);
  }

  if (!currentUser.startsWith('ca_test_user@')) {
    throw new Error(`ABORT: Connected user "${currentUser}" is not "ca_test_user@..."`);
  }

  return { dbName, currentUser };
}

/**
 * Starts a real ephemeral HTTP server over loopback for genuine parallel socket requests.
 */
export async function startRealTestServer() {
  const app = createApp();
  const server = await new Promise((resolve, reject) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    srv.on('error', reject);
  });

  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    server,
    async close() {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

/**
 * Lightweight cookie-jar HTTP client using Node fetch for independent concurrent browser-like sessions.
 */
export function createCookieHttpClient(baseUrl) {
  const cookies = new Map();
  const originHeader = env.allowedOrigins[0] || 'http://localhost:5173';

  function absorbCookies(headers) {
    const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0];
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1);
      if (!val || raw.toLowerCase().includes('max-age=0')) {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    }
  }

  function buildCookieHeader() {
    if (cookies.size === 0) return '';
    return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async function requestJson(method, urlPath, body) {
    const headers = {
      Origin: originHeader,
    };
    const cookieHeader = buildCookieHeader();
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const csrfToken = cookies.get(env.CSRF_COOKIE_NAME);
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    absorbCookies(res.headers);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { rawText: text };
    }
    return { status: res.status, body: json };
  }

    async function requestMultipart(urlPath, { fields = {}, file = null } = {}) {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) {
        if (v !== undefined && v !== null) {
          form.append(k, String(v));
        }
      }
      if (file) {
        const blob = new Blob([file.buffer], { type: file.mimeType || 'application/octet-stream' });
        form.append(file.fieldName || 'file', blob, file.fileName);
      }

      const headers = {
        Origin: originHeader,
      };
      const cookieHeader = buildCookieHeader();
      if (cookieHeader) headers.Cookie = cookieHeader;
      const csrfToken = cookies.get(env.CSRF_COOKIE_NAME);
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers,
        body: form,
      });

      absorbCookies(res.headers);
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = { rawText: text };
      }
      return { status: res.status, body: json };
    }

    async function requestBinary(urlPath) {
      const headers = {
        Origin: originHeader,
      };
      const cookieHeader = buildCookieHeader();
      if (cookieHeader) headers.Cookie = cookieHeader;

      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'GET',
        headers,
      });
      absorbCookies(res.headers);
      const arrayBuf = await res.arrayBuffer();
      return {
        status: res.status,
        headers: res.headers,
        buffer: Buffer.from(arrayBuf),
      };
    }

    return {
      get: (p) => requestJson('GET', p),
      post: (p, b) => requestJson('POST', p, b),
      patch: (p, b) => requestJson('PATCH', p, b),
      put: (p, b) => requestJson('PUT', p, b),
      delete: (p, b) => requestJson('DELETE', p, b),
      postMultipart: (p, opts) => requestMultipart(p, opts),
      getBinary: (p) => requestBinary(p),
    };
}

/**
 * Provisions a temporary test ADMIN user in the isolated test DB and signs in two independent sessions.
 */
export async function createTempAdminSessions(prisma, baseUrl, runTag, sessionCount = 2) {
  const email = `__mysql_test_${runTag}@test.local`;
  const plainPassword = `MySqlTest!${crypto.randomBytes(6).toString('hex')}9`;
  const passwordHash = await bcrypt.hash(plainPassword, 4);

  const user = await prisma.user.create({
    data: {
      fullName: `MySQL Concurrency Test Admin (${runTag})`,
      email,
      passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  });

  const clients = [];
  for (let i = 0; i < sessionCount; i += 1) {
    const client = createCookieHttpClient(baseUrl);
    const csrfRes = await client.get('/api/v1/auth/csrf-token');
    if (csrfRes.status !== 200) {
      throw new Error(`Failed to fetch CSRF token for test admin: HTTP ${csrfRes.status}`);
    }
    const loginRes = await client.post('/api/v1/auth/login', {
      email,
      password: plainPassword,
    });
    if (loginRes.status !== 200) {
      throw new Error(`Failed to login test admin: HTTP ${loginRes.status} (${JSON.stringify(loginRes.body)})`);
    }
    clients.push(client);
  }

  return { user, clients };
}

/**
 * Synchronizes async callbacks to fire simultaneously after reaching a promise barrier.
 */
export async function runConcurrent(tasks) {
  let releaseBarrier;
  const barrier = new Promise((resolve) => {
    releaseBarrier = resolve;
  });

  const wrapped = tasks.map(async (fn) => {
    await barrier;
    return fn();
  });

  // Yield a tick so all async tasks suspend at the barrier together before releasing
  await new Promise((resolve) => setTimeout(resolve, 10));
  releaseBarrier();
  return Promise.all(wrapped);
}

/**
 * Deletes only records created by a test run in ca_firm_workspace_test without resetting tables.
 */
export async function cleanupTempTestFixtures(
  prisma,
  {
    serviceIds = [],
    templateIds = [],
    clientIds = [],
    clientServiceIds = [],
    filingIds = [],
    documentRequestIds = [],
    taskIds = [],
    userIds = [],
  }
) {
  const entityIds = [
    ...new Set([
      ...serviceIds,
      ...templateIds,
      ...clientIds,
      ...clientServiceIds,
      ...filingIds,
      ...documentRequestIds,
      ...taskIds,
      ...userIds,
    ]),
  ];

  // Collect any checklist item IDs under tracked templates so their audit logs are cleaned up too
  let itemIds = [];
  if (templateIds.length > 0) {
    const items = await prisma.checklistItem.findMany({
      where: { templateId: { in: templateIds } },
      select: { id: true },
    });
    itemIds = items.map((i) => i.id);
  }

  let trackedFilingIds = [...filingIds];
  if (clientIds.length > 0 || clientServiceIds.length > 0) {
    const relatedFilings = await prisma.filing.findMany({
      where: {
        OR: [
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(clientServiceIds.length > 0 ? [{ clientServiceId: { in: clientServiceIds } }] : []),
        ],
      },
      select: { id: true },
    });
    trackedFilingIds = [...new Set([...trackedFilingIds, ...relatedFilings.map((f) => f.id)])];
  }

  let staffProfileIds = [];
  if (userIds.length > 0) {
    const profiles = await prisma.staffProfile.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    staffProfileIds = profiles.map((p) => p.id);
  }

  let trackedAssignmentIds = [];
  if (clientIds.length > 0 || staffProfileIds.length > 0) {
    const assignments = await prisma.clientAssignment.findMany({
      where: {
        OR: [
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(staffProfileIds.length > 0 ? [{ staffProfileId: { in: staffProfileIds } }] : []),
        ],
      },
      select: { id: true },
    });
    trackedAssignmentIds = assignments.map((a) => a.id);
  }

  const trackedTaskSet = new Set(taskIds);
  if (clientIds.length > 0 || trackedFilingIds.length > 0 || userIds.length > 0) {
    const relatedTasks = await prisma.task.findMany({
      where: {
        OR: [
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(trackedFilingIds.length > 0 ? [{ filingId: { in: trackedFilingIds } }] : []),
          ...(userIds.length > 0 ? [{ createdById: { in: userIds } }] : []),
        ],
      },
      select: { id: true },
    });
    for (const t of relatedTasks) trackedTaskSet.add(t.id);
  }
  const trackedTaskIds = [...trackedTaskSet];

  const trackedDocReqSet = new Set(documentRequestIds);
  if (clientIds.length > 0 || trackedFilingIds.length > 0 || userIds.length > 0) {
    const relatedDocReqs = await prisma.documentRequest.findMany({
      where: {
        OR: [
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(trackedFilingIds.length > 0 ? [{ filingId: { in: trackedFilingIds } }] : []),
          ...(userIds.length > 0 ? [{ createdById: { in: userIds } }] : []),
        ],
      },
      select: { id: true },
    });
    for (const dr of relatedDocReqs) trackedDocReqSet.add(dr.id);
  }
  const trackedDocReqIds = [...trackedDocReqSet];

  let trackedRequestItemIds = [];
  if (trackedDocReqIds.length > 0) {
    const reqItems = await prisma.requestItem.findMany({
      where: { documentRequestId: { in: trackedDocReqIds } },
      select: { id: true },
    });
    trackedRequestItemIds = reqItems.map((ri) => ri.id);
  }

  let trackedDocumentIds = [];
  if (clientIds.length > 0 || trackedFilingIds.length > 0 || trackedRequestItemIds.length > 0 || userIds.length > 0) {
    const docs = await prisma.document.findMany({
      where: {
        OR: [
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(trackedFilingIds.length > 0 ? [{ filingId: { in: trackedFilingIds } }] : []),
          ...(trackedRequestItemIds.length > 0 ? [{ requestItemId: { in: trackedRequestItemIds } }] : []),
          ...(userIds.length > 0 ? [{ createdById: { in: userIds } }] : []),
        ],
      },
      select: { id: true },
    });
    trackedDocumentIds = docs.map((d) => d.id);
  }

  let trackedVersionIds = [];
  let trackedReviewIds = [];
  if (trackedDocumentIds.length > 0 || trackedRequestItemIds.length > 0 || userIds.length > 0) {
    const vers = await prisma.documentVersion.findMany({
      where: {
        OR: [
          ...(trackedDocumentIds.length > 0 ? [{ documentId: { in: trackedDocumentIds } }] : []),
          ...(userIds.length > 0 ? [{ uploadedById: { in: userIds } }] : []),
        ],
      },
      select: { id: true },
    });
    trackedVersionIds = vers.map((v) => v.id);

    const revs = await prisma.documentReview.findMany({
      where: {
        OR: [
          ...(trackedRequestItemIds.length > 0 ? [{ requestItemId: { in: trackedRequestItemIds } }] : []),
          ...(trackedVersionIds.length > 0 ? [{ documentVersionId: { in: trackedVersionIds } }] : []),
          ...(userIds.length > 0 ? [{ reviewerId: { in: userIds } }] : []),
        ],
      },
      select: { id: true },
    });
    trackedReviewIds = revs.map((rv) => rv.id);
  }

  const allAuditTargets = [
    ...entityIds,
    ...itemIds,
    ...trackedFilingIds,
    ...trackedDocReqIds,
    ...trackedRequestItemIds,
    ...trackedDocumentIds,
    ...trackedVersionIds,
    ...trackedReviewIds,
    ...trackedTaskIds,
    ...trackedAssignmentIds,
    ...staffProfileIds,
  ];

  if (allAuditTargets.length > 0 || userIds.length > 0 || clientIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          ...(allAuditTargets.length > 0 ? [{ entityId: { in: allAuditTargets } }] : []),
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
          ...(userIds.length > 0 ? [{ actorUserId: { in: userIds } }] : []),
        ],
      },
    });
  }

  if (trackedReviewIds.length > 0) {
    await prisma.documentReview.deleteMany({
      where: { id: { in: trackedReviewIds } },
    });
  }

  if (trackedVersionIds.length > 0) {
    await prisma.documentVersion.deleteMany({
      where: { id: { in: trackedVersionIds } },
    });
  }

  if (trackedDocumentIds.length > 0) {
    await prisma.document.deleteMany({
      where: { id: { in: trackedDocumentIds } },
    });
  }

  if (trackedTaskIds.length > 0) {
    await prisma.task.deleteMany({
      where: { id: { in: trackedTaskIds } },
    });
  }

  if (trackedDocReqIds.length > 0) {
    await prisma.requestItem.deleteMany({
      where: { documentRequestId: { in: trackedDocReqIds } },
    });
    await prisma.documentRequest.deleteMany({
      where: { id: { in: trackedDocReqIds } },
    });
  }

  if (trackedFilingIds.length > 0) {
    await prisma.filingStatusHistory.deleteMany({
      where: { filingId: { in: trackedFilingIds } },
    });
    await prisma.filing.deleteMany({
      where: { id: { in: trackedFilingIds } },
    });
  }

  if (trackedAssignmentIds.length > 0) {
    await prisma.clientAssignment.deleteMany({
      where: { id: { in: trackedAssignmentIds } },
    });
  }

  if (clientServiceIds.length > 0 || clientIds.length > 0) {
    await prisma.clientService.deleteMany({
      where: {
        OR: [
          ...(clientServiceIds.length > 0 ? [{ id: { in: clientServiceIds } }] : []),
          ...(clientIds.length > 0 ? [{ clientId: { in: clientIds } }] : []),
        ],
      },
    });
  }

  if (clientIds.length > 0) {
    await prisma.client.deleteMany({
      where: { id: { in: clientIds } },
    });
  }

  if (templateIds.length > 0) {
    // Cascades ChecklistItem deletion cleanly
    await prisma.checklistTemplate.deleteMany({
      where: { id: { in: templateIds } },
    });
  }

  if (serviceIds.length > 0) {
    await prisma.service.deleteMany({
      where: { id: { in: serviceIds } },
    });
  }

  if (userIds.length > 0) {
    const sessions = await prisma.authSession.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const sessionIds = sessions.map((s) => s.id);
    if (sessionIds.length > 0) {
      await prisma.authRefreshToken.deleteMany({
        where: { sessionId: { in: sessionIds } },
      });
      await prisma.authSession.deleteMany({
        where: { id: { in: sessionIds } },
      });
    }
    await prisma.accountToken.deleteMany({
      where: { userId: { in: userIds } },
    });
    if (staffProfileIds.length > 0) {
      await prisma.staffProfile.deleteMany({
        where: { id: { in: staffProfileIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
  }
}
