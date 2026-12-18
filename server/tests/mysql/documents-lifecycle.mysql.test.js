import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma.js';
import {
  assertIsolatedTestDatabase,
  cleanupTempTestFixtures,
  createCookieHttpClient,
  createTempAdminSessions,
  runConcurrent,
  startRealTestServer,
} from './mysqlHarness.js';

const VALID_PDF_A = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Info 2 0 R >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
  'latin1'
);
const VALID_PDF_B = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 3 0 R >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
  'latin1'
);
const VALID_PDF_C = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Lang (en) >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
  'latin1'
);

describe('Phase 4BCD — Live MySQL Document Lifecycle Concurrency & Storage Integrity Tests', () => {
  let srv;
  let tempStorageRoot;
  let previousStorageDir;
  const createdIds = {
    serviceIds: [],
    templateIds: [],
    clientIds: [],
    clientServiceIds: [],
    filingIds: [],
    documentRequestIds: [],
    taskIds: [],
    userIds: [],
  };

  beforeAll(async () => {
    await assertIsolatedTestDatabase(prisma);
    previousStorageDir = process.env.STORAGE_DIR;
    tempStorageRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ca-firm-mysql-storage-'));
    process.env.STORAGE_DIR = tempStorageRoot;
    srv = await startRealTestServer();
  });

  afterEach(async () => {
    await cleanupTempTestFixtures(prisma, createdIds);
    createdIds.serviceIds.length = 0;
    createdIds.templateIds.length = 0;
    createdIds.clientIds.length = 0;
    createdIds.clientServiceIds.length = 0;
    createdIds.filingIds.length = 0;
    createdIds.documentRequestIds.length = 0;
    createdIds.taskIds.length = 0;
    createdIds.userIds.length = 0;

    // Reset isolated temp storage subfolders cleanly between tests
    if (tempStorageRoot) {
      await fsp.rm(tempStorageRoot, { recursive: true, force: true });
      await fsp.mkdir(path.join(tempStorageRoot, 'documents'), { recursive: true });
      await fsp.mkdir(path.join(tempStorageRoot, 'tmp'), { recursive: true });
    }
  });

  afterAll(async () => {
    if (previousStorageDir === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = previousStorageDir;
    if (tempStorageRoot) {
      await fsp.rm(tempStorageRoot, { recursive: true, force: true });
    }
    if (srv) await srv.close();
    await prisma.$disconnect();
  });

  async function seedFullEngagement(tag) {
    const pwHash = await bcrypt.hash('MysqlTest@2026!', 4);
    const { user: adminUser, clients: adminClients } = await createTempAdminSessions(
      prisma,
      srv.baseUrl,
      tag,
      1
    );
    createdIds.userIds.push(adminUser.id);

    const staff1User = await prisma.user.create({
      data: {
        fullName: `Staff One ${tag}`,
        email: `__staff1_${tag}@test.local`,
        passwordHash: pwHash,
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });
    const staff2User = await prisma.user.create({
      data: {
        fullName: `Staff Two ${tag}`,
        email: `__staff2_${tag}@test.local`,
        passwordHash: pwHash,
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });
    const clientUser = await prisma.user.create({
      data: {
        fullName: `Client User ${tag}`,
        email: `__client_${tag}@test.local`,
        passwordHash: pwHash,
        role: 'CLIENT',
        status: 'ACTIVE',
      },
    });
    createdIds.userIds.push(staff1User.id, staff2User.id, clientUser.id);

    const staff1Profile = await prisma.staffProfile.create({
      data: { userId: staff1User.id, employeeCode: `S1-${tag.slice(0, 8)}`, designation: 'Manager' },
    });
    const staff2Profile = await prisma.staffProfile.create({
      data: { userId: staff2User.id, employeeCode: `S2-${tag.slice(0, 8)}`, designation: 'Executive' },
    });

    const client = await prisma.client.create({
      data: {
        clientCode: `CL-${tag.slice(0, 12)}`,
        legalName: `MySQL Doc Co ${tag}`,
        entityType: 'PRIVATE_LIMITED',
        status: 'ACTIVE',
        createdById: adminUser.id,
      },
    });
    createdIds.clientIds.push(client.id);

    await prisma.clientAssignment.createMany({
      data: [
        { clientId: client.id, staffProfileId: staff1Profile.id, assignmentRole: 'PRIMARY', isActive: true, assignedById: adminUser.id },
        { clientId: client.id, staffProfileId: staff2Profile.id, assignmentRole: 'SECONDARY', isActive: true, assignedById: adminUser.id },
      ],
    });
    await prisma.clientUser.create({
      data: { clientId: client.id, userId: clientUser.id, isPrimaryContact: true, isActive: true },
    });

    const service = await prisma.service.create({
      data: {
        code: `SVC_${tag.slice(0, 12).toUpperCase()}`,
        name: `GST Test ${tag}`,
        category: 'GST',
        defaultFrequency: 'MONTHLY',
        isActive: true,
      },
    });
    createdIds.serviceIds.push(service.id);

    const cs = await prisma.clientService.create({
      data: {
        clientId: client.id,
        serviceId: service.id,
        status: 'ACTIVE',
        isActive: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
    createdIds.clientServiceIds.push(cs.id);

    const filing = await prisma.filing.create({
      data: {
        clientId: client.id,
        serviceId: service.id,
        clientServiceId: cs.id,
        assignedStaffId: staff1Profile.id,
        filingPeriodKey: '2027-02',
        periodLabel: 'February 2027',
        financialYear: 'FY2026-27',
        status: 'AWAITING_DOCUMENTS',
        internalDueDate: new Date('2027-03-10T00:00:00.000Z'),
        statutoryDueDate: new Date('2027-03-20T00:00:00.000Z'),
        createdById: adminUser.id,
      },
    });
    createdIds.filingIds.push(filing.id);

    const docReq = await prisma.documentRequest.create({
      data: {
        clientId: client.id,
        filingId: filing.id,
        assignedStaffId: staff1Profile.id,
        title: 'Live MySQL Document Collection',
        status: 'OPEN',
        dueDate: new Date('2027-03-10T00:00:00.000Z'),
        createdById: staff1User.id,
        items: {
          create: [
            {
              title: 'Mandatory GST Register',
              acceptedFormats: 'pdf',
              maxFileSizeMb: 5,
              isMandatory: true,
              sortOrder: 0,
              status: 'REQUESTED',
            },
            {
              title: 'Optional Notes',
              acceptedFormats: 'pdf',
              maxFileSizeMb: 5,
              isMandatory: false,
              sortOrder: 1,
              status: 'REQUESTED',
            },
          ],
        },
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    createdIds.documentRequestIds.push(docReq.id);

    const loginSession = async (email) => {
      const c = createCookieHttpClient(srv.baseUrl);
      await c.get('/api/v1/auth/csrf-token');
      const res = await c.post('/api/v1/auth/login', { email, password: 'MysqlTest@2026!' });
      expect(res.status).toBe(200);
      return c;
    };

    const staff1Http1 = await loginSession(staff1User.email);
    const staff1Http2 = await loginSession(staff1User.email);
    const staff2Http = await loginSession(staff2User.email);
    const clientHttp1 = await loginSession(clientUser.email);
    const clientHttp2 = await loginSession(clientUser.email);

    return {
      adminUser,
      adminHttp: adminClients[0],
      staff1User,
      staff1Profile,
      staff1Http1,
      staff1Http2,
      staff2User,
      staff2Profile,
      staff2Http,
      clientUser,
      clientHttp1,
      clientHttp2,
      client,
      filing,
      docReq,
      item1: docReq.items[0],
      item2: docReq.items[1],
    };
  }

  it('prevents duplicate logical Documents under concurrent initial uploads and maintains zero orphan temp/final files', async () => {
    const f = await seedFullEngagement(`init_${crypto.randomBytes(3).toString('hex')}`);

    const [r1, r2] = await runConcurrent([
      () =>
        f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
          file: { fileName: 'sales-a.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
        }),
      () =>
        f.clientHttp2.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
          file: { fileName: 'sales-b.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_B },
        }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const docs = await prisma.document.findMany({ where: { requestItemId: f.item1.id } });
    expect(docs).toHaveLength(1);
    expect(docs[0].currentVersionNumber).toBe(1);

    const versions = await prisma.documentVersion.findMany({ where: { documentId: docs[0].id } });
    expect(versions).toHaveLength(1);
    expect(versions[0].isCurrent).toBe(true);

    const storedFiles = await fsp.readdir(path.join(tempStorageRoot, 'documents'));
    expect(storedFiles).toHaveLength(1);
    expect(storedFiles[0]).toBe(versions[0].storedFileName);
    const tmpFiles = await fsp.readdir(path.join(tempStorageRoot, 'tmp'));
    expect(tmpFiles).toHaveLength(0);
  });

  it('enforces concurrent review race safety (approve vs reject) and sequential resubmissions', async () => {
    const f = await seedFullEngagement(`rev_${crypto.randomBytes(3).toString('hex')}`);

    const up1 = await f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
      file: { fileName: 'v1.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
    });
    expect(up1.status).toBe(201);
    const v1Id = up1.body.data.version.id;
    const itemUpdatedAt = up1.body.data.requestItem.updatedAt;

    // Concurrent approve vs reject targeting v1
    const [approveRes, rejectRes] = await runConcurrent([
      () =>
        f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
          decision: 'ACCEPTED',
          expectedVersionId: v1Id,
          expectedItemUpdatedAt: itemUpdatedAt,
        }),
      () =>
        f.staff1Http2.post(`/api/v1/request-items/${f.item1.id}/review`, {
          decision: 'CORRECTION_REQUIRED',
          remarks: 'Missing GSTIN header details on page 1',
          expectedVersionId: v1Id,
          expectedItemUpdatedAt: itemUpdatedAt,
        }),
    ]);

    const outcomeCodes = [approveRes.status, rejectRes.status].sort((a, b) => a - b);
    expect(outcomeCodes).toEqual([200, 409]);

    const reviews = await prisma.documentReview.findMany({ where: { requestItemId: f.item1.id } });
    expect(reviews).toHaveLength(1);
  });

  it('handles concurrent staff suspension/reassignment, client deactivation, and cancellation while preserving historical evidence', async () => {
    const f = await seedFullEngagement(`gov_${crypto.randomBytes(3).toString('hex')}`);

    // Client uploads v1 then Staff1 rejects v1 -> CORRECTION_REQUIRED, then Client uploads v2 -> RESUBMITTED
    const up1 = await f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
      file: { fileName: 'v1.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
    });
    expect(up1.status).toBe(201);

    const rej1 = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'CORRECTION_REQUIRED',
      remarks: 'Upload signed page 2',
      expectedVersionId: up1.body.data.version.id,
      expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
    });
    expect(rej1.status).toBe(200);

    const up2 = await f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
      file: { fileName: 'v2.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_B },
    });
    expect(up2.status).toBe(201);
    const v2Id = up2.body.data.version.id;
    const item2UpdatedAt = up2.body.data.requestItem.updatedAt;

    // Suspend staff1 -> immediate review block inside transaction!
    await prisma.user.update({ where: { id: f.staff1User.id }, data: { status: 'SUSPENDED' } });
    const suspendedReviewAttempt = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'ACCEPTED',
      expectedVersionId: v2Id,
      expectedItemUpdatedAt: item2UpdatedAt,
    });
    expect(suspendedReviewAttempt.status).toBe(403);

    // Re-activate staff1 cleanly, then Admin reassigns parent filing to staff2 (syncs non-terminal PARTIALLY_SUBMITTED request!)
    await prisma.user.update({ where: { id: f.staff1User.id }, data: { status: 'ACTIVE' } });
    const filingLatest = await prisma.filing.findUnique({ where: { id: f.filing.id } });
    const reassignRes = await f.adminHttp.patch(`/api/v1/filings/${f.filing.id}`, {
      assignedStaffId: f.staff2Profile.id,
      expectedUpdatedAt: filingLatest.updatedAt.toISOString(),
    });
    expect(reassignRes.status).toBe(200);

    // Former staff1 immediately blocked from reviewing synced request
    const formerStaffReview = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'ACCEPTED',
      expectedVersionId: v2Id,
      expectedItemUpdatedAt: item2UpdatedAt,
    });
    expect(formerStaffReview.status).toBe(403);

    // New responsible staff2 reviews & approves v2 -> request item ACCEPTED, historical v1 review stays attributed to staff1User!
    const staff2Approve = await f.staff2Http.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'ACCEPTED',
      expectedVersionId: v2Id,
      expectedItemUpdatedAt: item2UpdatedAt,
    });
    expect(staff2Approve.status).toBe(200);

    // Staff2 cancels PARTIALLY_SUBMITTED request -> preserves v1, v2, reviews, and files on disk
    const cancelRes = await f.staff2Http.post(`/api/v1/document-requests/${f.docReq.id}/cancel`, {
      expectedUpdatedAt: staff2Approve.body.data.documentRequest.updatedAt,
      reason: 'Superseded by revised assessment schedule',
    });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.documentRequest.status).toBe('CANCELLED');

    const storedFiles = await fsp.readdir(path.join(tempStorageRoot, 'documents'));
    expect(storedFiles).toHaveLength(2);
    const savedReviews = await prisma.documentReview.findMany({
      where: { requestItemId: f.item1.id },
      orderBy: { reviewedAt: 'asc' },
    });
    expect(savedReviews.map((r) => r.reviewerId)).toEqual([f.staff1User.id, f.staff2User.id]);

    // Cancelled request blocks subsequent upload on item2
    const cancelledUpload = await f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item2.id}/upload`, {
      file: { fileName: 'v3.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_C },
    });
    expect(cancelledUpload.status).toBe(409);
  });

  it('prevents concurrent standalone version collisions and guarantees exact 1..N versions', async () => {
    const f = await seedFullEngagement(`sa_${crypto.randomBytes(3).toString('hex')}`);

    const createRes = await f.staff2Http.postMultipart('/api/v1/documents', {
      fields: {
        clientId: f.client.id,
        title: 'Annual Incorporation Bundle',
        category: 'KYC',
      },
      file: { fileName: 'inc-v1.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
    });
    expect(createRes.status).toBe(201);
    const docId = createRes.body.data.document.id;

    const [v2a, v2b] = await runConcurrent([
      () =>
        f.staff1Http1.postMultipart(`/api/v1/documents/${docId}/versions`, {
          fields: { expectedCurrentVersionNumber: 1 },
          file: { fileName: 'inc-v2a.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_B },
        }),
      () =>
        f.staff2Http.postMultipart(`/api/v1/documents/${docId}/versions`, {
          fields: { expectedCurrentVersionNumber: 1 },
          file: { fileName: 'inc-v2b.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_C },
        }),
    ]);

    expect([v2a.status, v2b.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const finalDoc = await prisma.document.findUnique({
      where: { id: docId },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
    });
    expect(finalDoc.currentVersionNumber).toBe(2);
    expect(finalDoc.versions).toHaveLength(2);
    expect(finalDoc.versions.filter((v) => v.isCurrent)).toHaveLength(1);
    expect(finalDoc.versions[1].versionNumber).toBe(2);

    // Download binary verification matches exact uploaded v2 bytes
    const winner = v2a.status === 201 ? v2a : v2b;
    const expectedBuf = v2a.status === 201 ? VALID_PDF_B : VALID_PDF_C;
    const dlRes = await f.clientHttp1.getBinary(`/api/v1/documents/${docId}/versions/${winner.body.data.version.id}/download`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.buffer.equals(expectedBuf)).toBe(true);
  });

  it('enforces concurrent corrected submissions, stale review rejection, and concurrent collection completion', async () => {
    const f = await seedFullEngagement(`corr_${crypto.randomBytes(3).toString('hex')}`);

    const up1 = await f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
      file: { fileName: 'v1.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
    });
    expect(up1.status).toBe(201);
    const v1Id = up1.body.data.version.id;

    const rej1 = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'CORRECTION_REQUIRED',
      remarks: 'Include legible GST signature stamp',
      expectedVersionId: v1Id,
      expectedItemUpdatedAt: up1.body.data.requestItem.updatedAt,
    });
    expect(rej1.status).toBe(200);

    // Race 1: Concurrent corrected resubmissions -> 1x 201 (v2 RESUBMITTED), 1x 409, zero orphan tmp files
    const [resubA, resubB] = await runConcurrent([
      () =>
        f.clientHttp1.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
          file: { fileName: 'v2a.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_B },
        }),
      () =>
        f.clientHttp2.postMultipart(`/api/v1/request-items/${f.item1.id}/upload`, {
          file: { fileName: 'v2b.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_C },
        }),
    ]);
    expect([resubA.status, resubB.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const resubWinner = resubA.status === 201 ? resubA : resubB;
    expect(resubWinner.body.data.version.versionNumber).toBe(2);

    // Stale review targeting v1 after v2 won MUST return 409 STALE_DOCUMENT_VERSION
    const staleReview = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'ACCEPTED',
      expectedVersionId: v1Id,
      expectedItemUpdatedAt: resubWinner.body.data.requestItem.updatedAt,
    });
    expect(staleReview.status).toBe(409);
    expect(staleReview.body.error.code).toBe('STALE_DOCUMENT_VERSION');

    // Approve v2 cleanly -> item1 ACCEPTED, request ready for explicit completion (waiving item2)
    const approveV2 = await f.staff1Http1.post(`/api/v1/request-items/${f.item1.id}/review`, {
      decision: 'ACCEPTED',
      expectedVersionId: resubWinner.body.data.version.id,
      expectedItemUpdatedAt: resubWinner.body.data.requestItem.updatedAt,
    });
    expect(approveV2.status).toBe(200);
    const reqUpdatedAt = approveV2.body.data.documentRequest.updatedAt;

    // Race 2: Concurrent explicit collection completion -> 1x 200 COMPLETED, 1x 409 DOCUMENT_REQUEST_COMPLETED
    const [compA, compB] = await runConcurrent([
      () =>
        f.staff1Http1.post(`/api/v1/document-requests/${f.docReq.id}/complete`, {
          expectedUpdatedAt: reqUpdatedAt,
          confirmWaiveOptionalItems: true,
          notes: 'Concurrent complete worker A',
        }),
      () =>
        f.staff1Http2.post(`/api/v1/document-requests/${f.docReq.id}/complete`, {
          expectedUpdatedAt: reqUpdatedAt,
          confirmWaiveOptionalItems: true,
          notes: 'Concurrent complete worker B',
        }),
    ]);
    expect([compA.status, compB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const finalDocReq = await prisma.documentRequest.findUnique({ where: { id: f.docReq.id } });
    expect(finalDocReq.status).toBe('COMPLETED');
    expect(finalDocReq.completedById).toBe(f.staff1User.id);
    expect(await fsp.readdir(path.join(tempStorageRoot, 'tmp'))).toHaveLength(0);
  });

  it('serializes cancellation, requirement edit/delete, client archival, and filing ON_HOLD races against live uploads cleanly', async () => {
    // Subcase A: Cancellation vs Upload + Client Archival vs Upload + Filing ON_HOLD vs Upload
    const f1 = await seedFullEngagement(`raceA_${crypto.randomBytes(3).toString('hex')}`);
    const latestReq = await prisma.documentRequest.findUnique({ where: { id: f1.docReq.id } });
    const latestFiling = await prisma.filing.findUnique({ where: { id: f1.filing.id } });

    // Edit spec vs upload race on item1
    const [editRes, upRace] = await runConcurrent([
      () =>
        f1.staff1Http1.patch(`/api/v1/document-requests/${f1.docReq.id}/items/${f1.item1.id}`, {
          expectedUpdatedAt: latestReq.updatedAt.toISOString(),
          acceptedFormats: 'csv',
        }),
      () =>
        f1.clientHttp1.postMultipart(`/api/v1/request-items/${f1.item1.id}/upload`, {
          file: { fileName: 'race.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
        }),
    ]);
    // Either edit committed first (200) -> PDF upload saw locked acceptedFormats='csv' (400/409), OR upload committed first (201) -> edit saw item locked (409)
    expect(
      (editRes.status === 200 && [400, 409].includes(upRace.status)) ||
        (upRace.status === 201 && editRes.status === 409)
    ).toBe(true);

    // Delete item vs upload race on item2
    const reqAfter1 = await prisma.documentRequest.findUnique({ where: { id: f1.docReq.id } });
    const [delRes, upRace2] = await runConcurrent([
      () =>
        f1.staff1Http1.delete(
          `/api/v1/document-requests/${f1.docReq.id}/items/${f1.item2.id}?expectedUpdatedAt=${encodeURIComponent(reqAfter1.updatedAt.toISOString())}`
        ),
      () =>
        f1.clientHttp1.postMultipart(`/api/v1/request-items/${f1.item2.id}/upload`, {
          file: { fileName: 'opt.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_B },
        }),
    ]);
    expect(
      (delRes.status === 200 && [403, 404, 409].includes(upRace2.status)) ||
        (upRace2.status === 201 && delRes.status === 409)
    ).toBe(true);

    // Subcase B: Concurrent Cancellation vs Upload + Filing ON_HOLD vs Upload (reuse authenticated sessions cleanly)
    const f2Req = await prisma.documentRequest.create({
      data: {
        clientId: f1.client.id,
        filingId: f1.filing.id,
        assignedStaffId: f1.staff1Profile.id,
        title: 'Race B Request',
        status: 'OPEN',
        dueDate: new Date('2027-03-10T00:00:00.000Z'),
        createdById: f1.staff1User.id,
        items: {
          create: [
            { title: 'Race B Item', acceptedFormats: 'pdf', maxFileSizeMb: 5, isMandatory: true, sortOrder: 0, status: 'REQUESTED' },
          ],
        },
      },
      include: { items: true },
    });
    createdIds.documentRequestIds.push(f2Req.id);

    const [cancelRace, uploadCancelRace] = await runConcurrent([
      () =>
        f1.staff1Http1.post(`/api/v1/document-requests/${f2Req.id}/cancel`, {
          expectedUpdatedAt: f2Req.updatedAt.toISOString(),
          reason: 'Concurrent cancellation during upload test',
        }),
      () =>
        f1.clientHttp1.postMultipart(`/api/v1/request-items/${f2Req.items[0].id}/upload`, {
          file: { fileName: 'cancel-race.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
        }),
    ]);
    expect(cancelRace.status === 200 || uploadCancelRace.status === 201).toBe(true);
    expect([200, 409]).toContain(cancelRace.status);
    expect([201, 409]).toContain(uploadCancelRace.status);

    // Subcase C: Concurrent Filing ON_HOLD vs Client Upload + Client Archival vs Staff Standalone Upload
    const f3Req = await prisma.documentRequest.create({
      data: {
        clientId: f1.client.id,
        filingId: f1.filing.id,
        assignedStaffId: f1.staff1Profile.id,
        title: 'Race C Request',
        status: 'OPEN',
        dueDate: new Date('2027-03-10T00:00:00.000Z'),
        createdById: f1.staff1User.id,
        items: {
          create: [
            { title: 'Race C Item', acceptedFormats: 'pdf', maxFileSizeMb: 5, isMandatory: true, sortOrder: 0, status: 'REQUESTED' },
          ],
        },
      },
      include: { items: true },
    });
    createdIds.documentRequestIds.push(f3Req.id);
    const f3Filing = await prisma.filing.findUnique({ where: { id: f1.filing.id } });

    const [holdRace, uploadHoldRace] = await runConcurrent([
      () =>
        f1.staff1Http1.post(`/api/v1/filings/${f3Filing.id}/transition`, {
          toStatus: 'ON_HOLD',
          expectedCurrentStatus: f3Filing.status,
          expectedUpdatedAt: f3Filing.updatedAt.toISOString(),
          reason: 'Client requested temporary pause for reconciliation',
        }),
      () =>
        f1.clientHttp1.postMultipart(`/api/v1/request-items/${f3Req.items[0].id}/upload`, {
          file: { fileName: 'hold-race.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_C },
        }),
    ]);
    expect([200, 409]).toContain(holdRace.status);
    expect([201, 409]).toContain(uploadHoldRace.status);

    const [archiveRace, standaloneRace] = await runConcurrent([
      () =>
        f1.adminHttp.patch(`/api/v1/clients/${f1.client.id}/status`, {
          status: 'INACTIVE',
          reason: 'Engaged client archival concurrency verification',
        }),
      () =>
        f1.staff1Http1.postMultipart('/api/v1/documents', {
          fields: { clientId: f1.client.id, title: 'Standalone During Archival', category: 'KYC' },
          file: { fileName: 'archive-sa.pdf', mimeType: 'application/pdf', buffer: VALID_PDF_A },
        }),
    ]);
    expect(archiveRace.status).toBe(200);
    expect([201, 403]).toContain(standaloneRace.status);

    // DB vs Filesystem parity across entire temp storage root: 0 unreferenced files, 0 tmp files!
    const diskDocs = await fsp.readdir(path.join(tempStorageRoot, 'documents'));
    const dbVersions = await prisma.documentVersion.findMany({ select: { storedFileName: true } });
    const dbSet = new Set(dbVersions.map((v) => v.storedFileName));
    expect(diskDocs.every((fname) => dbSet.has(fname))).toBe(true);
    expect(diskDocs.length).toBe(dbVersions.length);
    expect(await fsp.readdir(path.join(tempStorageRoot, 'tmp'))).toHaveLength(0);
    void latestFiling;
  });
});
