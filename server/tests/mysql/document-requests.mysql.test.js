import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma.js';
import { MAX_REQUEST_FILE_SIZE_MB } from '../../src/modules/documentRequests/documentRequests.validation.js';
import { syncOpenFilingDocumentRequestsOwnership } from '../../src/modules/documentRequests/documentRequests.service.js';
import {
  assertIsolatedTestDatabase,
  cleanupTempTestFixtures,
  createCookieHttpClient,
  createTempAdminSessions,
  runConcurrent,
  startRealTestServer,
} from './mysqlHarness.js';

describe('Phase 4A — Live MySQL Document Requests Concurrency & Ownership Integrity Tests', () => {
  let srv;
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
  });

  afterAll(async () => {
    if (srv) await srv.close();
    await prisma.$disconnect();
  });

  async function seedLiveFixture(tag) {
    const hash = await bcrypt.hash('MysqlTest@2026!', 10);
    const { user: adminUser, clients: adminClients } = await createTempAdminSessions(
      prisma,
      srv.baseUrl,
      tag,
      1
    );
    const adminUserId = adminUser.id;
    createdIds.userIds.push(adminUserId);

    const makeStaff = async (suffix) => {
      const user = await prisma.user.create({
        data: {
          email: `${tag}-stf-${suffix}@ca-test.local`,
          passwordHash: hash,
          fullName: `MySQL Staff ${suffix}`,
          role: 'STAFF',
          status: 'ACTIVE',
        },
      });
      const sp = await prisma.staffProfile.create({
        data: {
          userId: user.id,
          employeeCode: `${tag}-${suffix}`.slice(0, 20),
          designation: 'Associate',
        },
      });
      createdIds.userIds.push(user.id);
      const client = createCookieHttpClient(srv.baseUrl);
      const csrfRes = await client.get('/api/v1/auth/csrf-token');
      expect(csrfRes.status).toBe(200);
      const loginRes = await client.post('/api/v1/auth/login', {
        email: user.email,
        password: 'MysqlTest@2026!',
      });
      expect(loginRes.status).toBe(200);
      return { user, sp, client };
    };

    const staff1 = await makeStaff('1');
    const staff2 = await makeStaff('2');

    const clientRow = await prisma.client.create({
      data: {
        clientCode: `${tag}-CL`,
        legalName: `MySQL Client ${tag}`,
        entityType: 'PRIVATE_LIMITED',
        status: 'ACTIVE',
        createdById: adminUserId,
      },
    });
    createdIds.clientIds.push(clientRow.id);

    const assign1 = await prisma.clientAssignment.create({
      data: {
        clientId: clientRow.id,
        staffProfileId: staff1.sp.id,
        assignmentRole: 'PRIMARY',
        isActive: true,
        assignedById: adminUserId,
      },
    });
    await prisma.clientAssignment.create({
      data: {
        clientId: clientRow.id,
        staffProfileId: staff2.sp.id,
        assignmentRole: 'SECONDARY',
        isActive: true,
        assignedById: adminUserId,
      },
    });

    const service = await prisma.service.create({
      data: {
        code: `${tag}-SVC`.slice(0, 24),
        name: `MySQL Service ${tag}`,
        category: 'GST',
        defaultFrequency: 'MONTHLY',
        isActive: true,
      },
    });
    createdIds.serviceIds.push(service.id);

    const template = await prisma.checklistTemplate.create({
      data: {
        serviceId: service.id,
        name: `Checklist ${tag}`,
        isDefaultForService: true,
        isActive: true,
        createdById: adminUserId,
        items: {
          create: [
            { title: 'Sales CSV', acceptedFormats: 'csv,xlsx', isMandatory: true, sortOrder: 0 },
            { title: 'Bank PDF', acceptedFormats: 'pdf', isMandatory: false, sortOrder: 1 },
          ],
        },
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    createdIds.templateIds.push(template.id);

    const enrollment = await prisma.clientService.create({
      data: {
        clientId: clientRow.id,
        serviceId: service.id,
        checklistTemplateId: template.id,
        status: 'ACTIVE',
        isActive: true,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
    createdIds.clientServiceIds.push(enrollment.id);

    const filing = await prisma.filing.create({
      data: {
        clientId: clientRow.id,
        serviceId: service.id,
        clientServiceId: enrollment.id,
        checklistTemplateId: template.id,
        assignedStaffId: staff1.sp.id,
        reviewerAdminId: adminUserId,
        filingPeriodKey: '2026-12',
        periodLabel: 'December 2026',
        financialYear: 'FY 2026-27',
        status: 'AWAITING_DOCUMENTS',
        internalDueDate: new Date('2027-01-10T00:00:00.000Z'),
        statutoryDueDate: new Date('2027-01-20T00:00:00.000Z'),
        createdById: adminUserId,
      },
    });
    createdIds.filingIds.push(filing.id);

    return {
      adminUserId,
      adminClient: adminClients[0],
      staff1,
      staff2,
      clientRow,
      assign1,
      service,
      template,
      enrollment,
      filing,
    };
  }

  it('prevents duplicate filing checklist requests under concurrent parallel POST /document-requests calls', async () => {
    const tag = `p4a-dup-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    const payload = {
      filingId: fx.filing.id,
      checklistTemplateId: fx.template.id,
      title: 'Concurrent Checklist Request',
      items: [
        {
          checklistItemId: fx.template.items[0].id,
          title: fx.template.items[0].title,
          isMandatory: true,
          acceptedFormats: 'csv,xlsx',
          maxFileSizeMb: 10,
        },
      ],
    };

    const [resA, resB] = await runConcurrent([
      () => fx.staff1.client.post('/api/v1/document-requests', payload),
      () => fx.staff1.client.post('/api/v1/document-requests', payload),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = resA.status === 201 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;
    createdIds.documentRequestIds.push(winner.body.data.documentRequest.id);

    expect(['DUPLICATE_FILING_CHECKLIST_ITEMS', 'CONCURRENT_DOCUMENT_REQUEST_CONFLICT']).toContain(
      loser.body.error.code
    );

    const countInDb = await prisma.documentRequest.count({
      where: { filingId: fx.filing.id, status: { not: 'CANCELLED' } },
    });
    expect(countInDb).toBe(1);
  });

  it('serializes request creation against concurrent Staff suspension and Client archival cleanly', async () => {
    const tag = `p4a-susp-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    // Race 1: Staff creation vs Admin suspending Staff
    const [reqCreate, suspendRes] = await runConcurrent([
      () =>
        fx.staff1.client.post('/api/v1/document-requests', {
          clientId: fx.clientRow.id,
          title: 'Race vs Suspension',
          items: [{ title: 'KYC Doc', isMandatory: true }],
        }),
      () =>
        fx.adminClient.patch(`/api/v1/users/${fx.staff1.user.id}/status`, {
          status: 'SUSPENDED',
          reason: 'Concurrent suspension test',
        }),
    ]);
    expect(suspendRes.status).toBe(200);
    if (reqCreate.status === 201) {
      createdIds.documentRequestIds.push(reqCreate.body.data.documentRequest.id);
    } else {
      expect([401, 403, 409]).toContain(reqCreate.status);
    }

    // Subsequent call by suspended staff1 must strictly return 401/403
    const afterSuspend = await fx.staff1.client.post('/api/v1/document-requests', {
      clientId: fx.clientRow.id,
      title: 'Post-Suspend Rejected',
      items: [{ title: 'KYC Doc', isMandatory: true }],
    });
    expect([401, 403]).toContain(afterSuspend.status);

    // Race 2: Staff 2 request creation vs Client archival (INACTIVE)
    const [s2Create, archiveRes] = await runConcurrent([
      () =>
        fx.staff2.client.post('/api/v1/document-requests', {
          clientId: fx.clientRow.id,
          title: 'Race vs Client Archival',
          items: [{ title: 'GST Cert', isMandatory: true }],
        }),
      () =>
        fx.adminClient.patch(`/api/v1/clients/${fx.clientRow.id}/status`, {
          status: 'INACTIVE',
          reason: 'Client closed engagement',
        }),
    ]);
    expect(archiveRes.status).toBe(200);
    if (s2Create.status === 201) {
      createdIds.documentRequestIds.push(s2Create.body.data.documentRequest.id);
    } else {
      expect([403, 409]).toContain(s2Create.status);
    }
  });

  it('serializes request creation against concurrent assignment removal, filing cancellation & filing reassignment', async () => {
    const tag = `p4a-fil-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    // Staff1 vs assignment removal on client general request
    const [genRace, removeAssignRes] = await runConcurrent([
      () =>
        fx.staff1.client.post('/api/v1/document-requests', {
          clientId: fx.clientRow.id,
          title: 'Race vs Unassign',
          items: [{ title: 'COI', isMandatory: true }],
        }),
      () => fx.adminClient.delete(`/api/v1/clients/${fx.clientRow.id}/assignments/${fx.assign1.id}`),
    ]);
    expect(removeAssignRes.status).toBe(200);
    if (genRace.status === 201) {
      createdIds.documentRequestIds.push(genRace.body.data.documentRequest.id);
    } else {
      expect([403, 409]).toContain(genRace.status);
    }

    // Staff2 filing creation vs Admin filing reassignment (from staff1 -> staff2) or filing cancel
    const currentFiling = await prisma.filing.findUnique({ where: { id: fx.filing.id } });
    const [fCreate, fCancel] = await runConcurrent([
      () =>
        fx.staff2.client.post('/api/v1/document-requests', {
          filingId: fx.filing.id,
          title: 'Staff2 on Staff1 Filing or Cancelled',
          items: [{ title: 'Sales', isMandatory: true }],
        }),
      () =>
        fx.adminClient.post(`/api/v1/filings/${fx.filing.id}/transition`, {
          expectedCurrentStatus: currentFiling.status,
          expectedUpdatedAt: currentFiling.updatedAt.toISOString(),
          toStatus: 'CANCELLED',
          reason: 'Concurrent filing cancellation test',
        }),
    ]);
    expect(fCancel.status).toBe(200);
    expect([403, 409]).toContain(fCreate.status);
  });

  it('atomically transfers OPEN filing requests on filing reassignment/unassignment, preserves CANCELLED & general requests, and rolls back safely on failure', async () => {
    const tag = `p4a-tx-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    // Create 1 OPEN filing request, 1 CANCELLED filing request, 1 general request
    const rOpen = await fx.staff1.client.post('/api/v1/document-requests', {
      filingId: fx.filing.id,
      title: 'Open Filing Request',
      items: [{ title: 'Sales Ledger', isMandatory: true }],
    });
    expect(rOpen.status).toBe(201);
    const openId = rOpen.body.data.documentRequest.id;
    createdIds.documentRequestIds.push(openId);

    const rCancelCreate = await fx.staff1.client.post('/api/v1/document-requests', {
      filingId: fx.filing.id,
      title: 'Cancelled Historical Filing Request',
      items: [{ title: 'Purchase Ledger', isMandatory: true }],
    });
    expect(rCancelCreate.status).toBe(201);
    const cancelledId = rCancelCreate.body.data.documentRequest.id;
    createdIds.documentRequestIds.push(cancelledId);

    const cancelRes = await fx.staff1.client.post(`/api/v1/document-requests/${cancelledId}/cancel`, {
      expectedUpdatedAt: rCancelCreate.body.data.documentRequest.updatedAt,
      reason: 'Superseded before reassignment',
    });
    expect(cancelRes.status).toBe(200);

    const rGeneral = await fx.staff1.client.post('/api/v1/document-requests', {
      clientId: fx.clientRow.id,
      title: 'General Request Preserved',
      items: [{ title: 'PAN', isMandatory: true }],
    });
    expect(rGeneral.status).toBe(201);
    const generalId = rGeneral.body.data.documentRequest.id;
    createdIds.documentRequestIds.push(generalId);

    // 1. Reassign parent filing staff1 -> staff2
    const filingV1 = await prisma.filing.findUnique({ where: { id: fx.filing.id } });
    const reassignRes = await fx.adminClient.patch(`/api/v1/filings/${fx.filing.id}`, {
      expectedUpdatedAt: filingV1.updatedAt.toISOString(),
      assignedStaffId: fx.staff2.sp.id,
    });
    expect(reassignRes.status).toBe(200);

    const dbOpenAfterReassign = await prisma.documentRequest.findUnique({ where: { id: openId } });
    const dbCancelAfterReassign = await prisma.documentRequest.findUnique({ where: { id: cancelledId } });
    const dbGenAfterReassign = await prisma.documentRequest.findUnique({ where: { id: generalId } });

    expect(dbOpenAfterReassign.assignedStaffId).toBe(fx.staff2.sp.id);
    expect(dbOpenAfterReassign.createdById).toBe(fx.staff1.user.id);
    expect(dbCancelAfterReassign.assignedStaffId).toBe(fx.staff1.sp.id);
    expect(dbGenAfterReassign.assignedStaffId).toBe(fx.staff1.sp.id);

    const transferAudit = await prisma.auditLog.findFirst({
      where: {
        entityId: openId,
        action: 'DOCUMENT_REQUEST_REASSIGNED',
      },
    });
    expect(transferAudit).toBeTruthy();
    expect(transferAudit.metadata.previousAssignedStaffId).toBe(fx.staff1.sp.id);
    expect(transferAudit.metadata.newAssignedStaffId).toBe(fx.staff2.sp.id);
    expect(transferAudit.metadata.transferSource).toBe('FILING_REASSIGNMENT');

    // 2. Unassign filing -> clears OPEN filing request assignedStaffId to null
    const filingV2 = await prisma.filing.findUnique({ where: { id: fx.filing.id } });
    const unassignRes = await fx.adminClient.patch(`/api/v1/filings/${fx.filing.id}`, {
      expectedUpdatedAt: filingV2.updatedAt.toISOString(),
      assignedStaffId: null,
    });
    expect(unassignRes.status).toBe(200);
    const dbOpenAfterUnassign = await prisma.documentRequest.findUnique({ where: { id: openId } });
    expect(dbOpenAfterUnassign.assignedStaffId).toBeNull();

    // 3. Forced rollback inside transaction rolls back both filing and document request changes
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.filing.update({
          where: { id: fx.filing.id },
          data: { assignedStaffId: fx.staff1.sp.id },
        });
        await syncOpenFilingDocumentRequestsOwnership(tx, {
          filing: { id: fx.filing.id },
          newAssignedStaffId: fx.staff1.sp.id,
          actor: { id: fx.adminUserId, role: 'ADMIN' },
          transferSource: 'FILING_REASSIGNMENT',
        });
        throw new Error('SIMULATED_ROLLBACK_FAILURE');
      })
    ).rejects.toThrow('SIMULATED_ROLLBACK_FAILURE');

    const filingAfterRollback = await prisma.filing.findUnique({ where: { id: fx.filing.id } });
    const openAfterRollback = await prisma.documentRequest.findUnique({ where: { id: openId } });
    expect(filingAfterRollback.assignedStaffId).toBeNull();
    expect(openAfterRollback.assignedStaffId).toBeNull();

    // 4. Restore filing assignee back to staff1 -> automatically restores OPEN request ownership
    const filingV3 = await prisma.filing.findUnique({ where: { id: fx.filing.id } });
    const restoreRes = await fx.adminClient.patch(`/api/v1/filings/${fx.filing.id}`, {
      expectedUpdatedAt: filingV3.updatedAt.toISOString(),
      assignedStaffId: fx.staff1.sp.id,
    });
    expect(restoreRes.status).toBe(200);
    const openRestored = await prisma.documentRequest.findUnique({ where: { id: openId } });
    expect(openRestored.assignedStaffId).toBe(fx.staff1.sp.id);
  });

  it('maintains contiguous item sortOrder and rejects stale concurrent edits vs reorder/cancellation', async () => {
    const tag = `p4a-ord-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    const createRes = await fx.staff1.client.post('/api/v1/document-requests', {
      clientId: fx.clientRow.id,
      title: 'Concurrent Item Order Race',
      items: [
        { title: 'Item One', isMandatory: true },
        { title: 'Item Two', isMandatory: false },
      ],
    });
    expect(createRes.status).toBe(201);
    const req = createRes.body.data.documentRequest;
    createdIds.documentRequestIds.push(req.id);

    // Concurrent add item vs reorder with same initial expectedUpdatedAt: only one succeeds, other gets 409
    const [addRes, reorderRes] = await runConcurrent([
      () =>
        fx.staff1.client.post(`/api/v1/document-requests/${req.id}/items`, {
          expectedUpdatedAt: req.updatedAt,
          title: 'Item Three',
          isMandatory: false,
        }),
      () =>
        fx.staff1.client.put(`/api/v1/document-requests/${req.id}/items/reorder`, {
          expectedUpdatedAt: req.updatedAt,
          itemIds: [req.items[1].id, req.items[0].id],
        }),
    ]);

    const statuses = [addRes.status, reorderRes.status].sort((a, b) => a - b);
    expect([
      [200, 409],
      [201, 409],
    ]).toContainEqual(statuses);

    const finalItems = await prisma.requestItem.findMany({
      where: { documentRequestId: req.id },
      orderBy: { sortOrder: 'asc' },
    });
    expect(finalItems.map((i) => i.sortOrder)).toEqual(finalItems.map((_, idx) => idx));

    // Concurrent metadata edit vs cancel
    const latest = await fx.staff1.client.get(`/api/v1/document-requests/${req.id}`);
    const latestUpdatedAt = latest.body.data.documentRequest.updatedAt;

    const [editRace, cancelRace] = await runConcurrent([
      () =>
        fx.staff1.client.patch(`/api/v1/document-requests/${req.id}`, {
          expectedUpdatedAt: latestUpdatedAt,
          title: 'Edited Concurrent Title',
        }),
      () =>
        fx.staff1.client.post(`/api/v1/document-requests/${req.id}/cancel`, {
          expectedUpdatedAt: latestUpdatedAt,
          reason: 'Cancel racing edit',
        }),
    ]);
    expect([editRace.status, cancelRace.status].sort((a, b) => a - b)).toEqual([200, 409]);
  });

  it('auto-clears OPEN filing document requests on cancelled filing reopen (FILING_REOPEN_AUTO_CLEAR) and enforces MAX_REQUEST_FILE_SIZE_MB', async () => {
    const tag = `p4a-reopen-${crypto.randomUUID().slice(0, 6)}`;
    const fx = await seedLiveFixture(tag);

    // 1. Validate MAX_REQUEST_FILE_SIZE_MB boundary (limit + 1 rejected, limit accepted)
    const oversizedRes = await fx.staff1.client.post('/api/v1/document-requests', {
      clientId: fx.clientRow.id,
      title: 'Oversized Requirement Boundary',
      items: [{ title: 'Huge Scan', isMandatory: true, maxFileSizeMb: MAX_REQUEST_FILE_SIZE_MB + 1 }],
    });
    expect(oversizedRes.status).toBe(400);

    // 2. Staff 1 creates an OPEN filing request
    const filingReqRes = await fx.staff1.client.post('/api/v1/document-requests', {
      filingId: fx.filing.id,
      title: 'Reopen Auto-Clear Request',
      items: [{ title: 'GST Sales Register', isMandatory: true, maxFileSizeMb: MAX_REQUEST_FILE_SIZE_MB }],
    });
    expect(filingReqRes.status).toBe(201);
    const openReqId = filingReqRes.body.data.documentRequest.id;
    createdIds.documentRequestIds.push(openReqId);

    // 3. Admin cancels filing
    const cancelFilingRes = await fx.adminClient.post(`/api/v1/filings/${fx.filing.id}/transition`, {
      expectedCurrentStatus: fx.filing.status,
      expectedUpdatedAt: fx.filing.updatedAt.toISOString(),
      toStatus: 'CANCELLED',
      reason: 'Client delayed submission; closing cycle temporarily',
    });
    expect(cancelFilingRes.status).toBe(200);
    const cancelledFiling = cancelFilingRes.body.data.filing;

    // 4. Staff 1 loses active client assignment while filing is cancelled
    await prisma.clientAssignment.updateMany({
      where: { clientId: fx.clientRow.id, staffProfileId: fx.staff1.sp.id },
      data: { isActive: false },
    });

    // 5. Admin reopens cancelled filing -> triggers automatic assignee clearing + FILING_REOPEN_AUTO_CLEAR on OPEN filing requests
    const reopenRes = await fx.adminClient.post(`/api/v1/filings/${fx.filing.id}/transition`, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: cancelledFiling.updatedAt,
      toStatus: 'CREATED',
      reason: 'Reopening compliance filing after client confirmation',
    });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.filing.assignedStaffId).toBeNull();

    const updatedOpenReq = await prisma.documentRequest.findUnique({ where: { id: openReqId } });
    expect(updatedOpenReq.assignedStaffId).toBeNull();

    const reopenAudit = await prisma.auditLog.findFirst({
      where: {
        entityType: 'DocumentRequest',
        entityId: openReqId,
        action: 'DOCUMENT_REQUEST_REASSIGNED',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(reopenAudit).toBeTruthy();
    expect(reopenAudit.metadata?.transferSource).toBe('FILING_REOPEN_AUTO_CLEAR');
  });
});
