import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, disconnectPrisma } from '../../src/config/prisma.js';
import {
  assertIsolatedTestDatabase,
  cleanupTempTestFixtures,
  createCookieHttpClient,
  createTempAdminSessions,
  runConcurrent,
  startRealTestServer,
} from './mysqlHarness.js';

async function signInUserClient(baseUrl, email, password) {
  const client = createCookieHttpClient(baseUrl);
  const csrfRes = await client.get('/api/v1/auth/csrf-token');
  expect(csrfRes.status).toBe(200);
  const loginRes = await client.post('/api/v1/auth/login', { email, password });
  expect(loginRes.status).toBe(200);
  return client;
}

describe('Phase 3B Batch 5 — Cross-Module Live MySQL Integration & Concurrency Verification', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdClientIds = [];
  const createdServiceIds = [];
  const createdTemplateIds = [];
  const createdClientServiceIds = [];
  const createdFilingIds = [];
  const createdTaskIds = [];
  const createdUserIds = [];

  let serverHandle;
  let admin1;
  let admin2;
  let admin2User;
  let staffUser;
  let staffProfile;
  let staffClient;
  let portalUser;
  let portalClient;
  let baselineCounts = null;

  beforeAll(async () => {
    await assertIsolatedTestDatabase(prisma);

    baselineCounts = {
      users: await prisma.user.count(),
      staffProfiles: await prisma.staffProfile.count(),
      clients: await prisma.client.count(),
      clientAssignments: await prisma.clientAssignment.count(),
      clientUsers: await prisma.clientUser.count(),
      services: await prisma.service.count(),
      checklistTemplates: await prisma.checklistTemplate.count(),
      checklistItems: await prisma.checklistItem.count(),
      clientServices: await prisma.clientService.count(),
      filings: await prisma.filing.count(),
      filingStatusHistory: await prisma.filingStatusHistory.count(),
      tasks: await prisma.task.count(),
      audits: await prisma.auditLog.count(),
    };

    serverHandle = await startRealTestServer();
    const { user: primaryAdmin, clients: adminClients } = await createTempAdminSessions(
      prisma,
      serverHandle.baseUrl,
      `${runTag}_A1`,
      1
    );
    createdUserIds.push(primaryAdmin.id);
    admin1 = adminClients[0];

    const tempAdmin2 = await createTempAdminSessions(prisma, serverHandle.baseUrl, `${runTag}_A2`, 1);
    admin2User = tempAdmin2.user;
    createdUserIds.push(admin2User.id);
    admin2 = tempAdmin2.clients[0];

    const staffPass = `StaffPass!${crypto.randomBytes(4).toString('hex')}9`;
    const staffHash = await bcrypt.hash(staffPass, 4);
    staffUser = await prisma.user.create({
      data: {
        fullName: `Batch5 Staff ${runTag}`,
        email: `__b5_staff_${runTag}@test.local`,
        passwordHash: staffHash,
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(staffUser.id);

    staffProfile = await prisma.staffProfile.create({
      data: {
        userId: staffUser.id,
        designation: 'Senior Audit Associate',
        isAvailable: true,
      },
    });
    staffClient = await signInUserClient(serverHandle.baseUrl, staffUser.email, staffPass);

    const portalPass = `PortalPass!${crypto.randomBytes(4).toString('hex')}9`;
    const portalHash = await bcrypt.hash(portalPass, 4);
    portalUser = await prisma.user.create({
      data: {
        fullName: `Batch5 Client Portal ${runTag}`,
        email: `__b5_portal_${runTag}@test.local`,
        passwordHash: portalHash,
        role: 'CLIENT',
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(portalUser.id);
    portalClient = await signInUserClient(serverHandle.baseUrl, portalUser.email, portalPass);
  });

  afterAll(async () => {
    try {
      if (createdClientIds.length > 0 || createdUserIds.length > 0) {
        await prisma.clientUser.deleteMany({
          where: {
            OR: [
              ...(createdClientIds.length > 0 ? [{ clientId: { in: createdClientIds } }] : []),
              ...(createdUserIds.length > 0 ? [{ userId: { in: createdUserIds } }] : []),
            ],
          },
        });
      }

      await cleanupTempTestFixtures(prisma, {
        serviceIds: createdServiceIds,
        templateIds: createdTemplateIds,
        clientIds: createdClientIds,
        clientServiceIds: createdClientServiceIds,
        filingIds: createdFilingIds,
        taskIds: createdTaskIds,
        userIds: createdUserIds,
      });

      const finalCounts = {
        users: await prisma.user.count(),
        staffProfiles: await prisma.staffProfile.count(),
        clients: await prisma.client.count(),
        clientAssignments: await prisma.clientAssignment.count(),
        clientUsers: await prisma.clientUser.count(),
        services: await prisma.service.count(),
        checklistTemplates: await prisma.checklistTemplate.count(),
        checklistItems: await prisma.checklistItem.count(),
        clientServices: await prisma.clientService.count(),
        filings: await prisma.filing.count(),
        filingStatusHistory: await prisma.filingStatusHistory.count(),
        tasks: await prisma.task.count(),
        audits: await prisma.auditLog.count(),
      };
      expect(finalCounts).toEqual(baselineCounts);
    } finally {
      if (serverHandle) {
        await serverHandle.close();
      }
      await disconnectPrisma();
    }
  });

  it('executes complete cross-module lifecycle, Staff scoped metrics, deactivated-service checklist edit, and filing reopen clearing/preservation in MySQL', async () => {
    // 1. Service + Default Checklist + Checklist Item
    const svcRes = await admin1.post('/api/v1/services', {
      code: `B5_GST_${runTag}`,
      name: `Batch5 GSTR-3B (${runTag})`,
      category: 'GST',
      defaultFrequency: 'MONTHLY',
      requiresReceiptFile: true,
      isActive: true,
    });
    expect(svcRes.status).toBe(201);
    const serviceId = svcRes.body.data.service.id;
    createdServiceIds.push(serviceId);

    const tplRes = await admin1.post('/api/v1/checklists', {
      name: `B5 Checklist ${runTag}`,
      serviceId,
      isDefaultForService: true,
      isActive: true,
    });
    expect(tplRes.status).toBe(201);
    const templateId = tplRes.body.data.template.id;
    createdTemplateIds.push(templateId);

    const itemRes = await admin1.post(`/api/v1/checklists/${templateId}/items`, {
      title: 'Sales Register CSV',
      isMandatory: true,
      acceptedFormats: 'PDF,XLSX',
    });
    expect(itemRes.status).toBe(201);

    // 2. Onboarding Client (allowed for filings!) + Inactive Client (excluded from Staff service counts!)
    const client1Res = await admin1.post('/api/v1/clients', {
      clientCode: `B5C1_${runTag}`,
      legalName: `Onboarding Corp ${runTag}`,
      entityType: 'PRIVATE_LIMITED',
      status: 'ONBOARDING',
    });
    expect(client1Res.status).toBe(201);
    const client1Id = client1Res.body.data.client.id;
    createdClientIds.push(client1Id);

    const client2Res = await admin1.post('/api/v1/clients', {
      clientCode: `B5C2_${runTag}`,
      legalName: `Inactive Corp ${runTag}`,
      entityType: 'PROPRIETORSHIP',
      status: 'ACTIVE',
    });
    expect(client2Res.status).toBe(201);
    const client2Id = client2Res.body.data.client.id;
    createdClientIds.push(client2Id);

    // Assign Staff to BOTH clients & deactivate client2
    const asgn1Res = await admin1.post(`/api/v1/clients/${client1Id}/assignments`, {
      staffProfileId: staffProfile.id,
      assignmentRole: 'PRIMARY',
    });
    expect(asgn1Res.status).toBe(201);
    const asgn1Id = asgn1Res.body.data.assignment.id;

    const asgn2Res = await admin1.post(`/api/v1/clients/${client2Id}/assignments`, {
      staffProfileId: staffProfile.id,
      assignmentRole: 'PRIMARY',
    });
    expect(asgn2Res.status).toBe(201);

    // Link Client Portal user to client1
    const linkPortalRes = await admin1.post(`/api/v1/clients/${client1Id}/users`, {
      userId: portalUser.id,
      isPrimaryContact: true,
    });
    expect(linkPortalRes.status).toBe(201);

    // Enroll BOTH client1 (ACTIVE) and client2 (PAUSED initially, then client2 made INACTIVE)
    const enr1Res = await admin1.post(`/api/v1/clients/${client1Id}/services`, {
      serviceId,
      startDate: '2026-04-01',
    });
    expect(enr1Res.status).toBe(201);
    const enr1Id = enr1Res.body.data.enrollment.id;
    createdClientServiceIds.push(enr1Id);
    expect(enr1Res.body.data.enrollment.checklistTemplateId).toBe(templateId);

    const enr2Res = await admin1.post(`/api/v1/clients/${client2Id}/services`, {
      serviceId,
      startDate: '2026-04-01',
    });
    expect(enr2Res.status).toBe(201);
    const enr2Id = enr2Res.body.data.enrollment.id;
    createdClientServiceIds.push(enr2Id);

    // Set client2 INACTIVE -> Staff service count must ONLY count client1's ACTIVE enrollment (1), never total/filings counts
    const deactivateC2 = await admin1.patch(`/api/v1/clients/${client2Id}/status`, {
      status: 'INACTIVE',
      reason: 'Dormant client entity',
    });
    expect(deactivateC2.status).toBe(200);

    const staffSvcDetail = await staffClient.get(`/api/v1/services/${serviceId}`);
    expect(staffSvcDetail.status).toBe(200);
    expect(staffSvcDetail.body.data.service.activeEnrollmentsCount).toBe(1);
    expect(staffSvcDetail.body.data.service.totalEnrollmentsCount).toBeUndefined();
    expect(staffSvcDetail.body.data.service.filingsCount).toBeUndefined();

    // Staff profile view hides INACTIVE client2 assignment while keeping ACTIVE/ONBOARDING client1 assignment
    const staffProfileRes = await staffClient.get(`/api/v1/staff/${staffProfile.id}`);
    expect(staffProfileRes.status).toBe(200);
    const visibleAssignedClientIds = (staffProfileRes.body.data.staff?.assignedClients || []).map(
      (a) => a.client?.id
    );
    expect(visibleAssignedClientIds).toContain(client1Id);
    expect(visibleAssignedClientIds).not.toContain(client2Id);

    const adminSvcDetail = await admin1.get(`/api/v1/services/${serviceId}`);
    expect(adminSvcDetail.status).toBe(200);
    expect(adminSvcDetail.body.data.service.activeEnrollmentsCount).toBe(2);
    expect(adminSvcDetail.body.data.service.totalEnrollmentsCount).toBe(2);

    // 3. Inactive client blocks new tasks for BOTH Staff (403) and Admin (409)
    const staffInactiveTask = await staffClient.post('/api/v1/tasks', {
      clientId: client2Id,
      title: 'Blocked inactive staff task',
    });
    expect(staffInactiveTask.status).toBe(403);
    const adminInactiveTask = await admin1.post('/api/v1/tasks', {
      clientId: client2Id,
      title: 'Blocked inactive admin task',
    });
    expect(adminInactiveTask.status).toBe(409);

    // 4. Create Filing on ONBOARDING client1 with Staff & Admin2 reviewer -> verify inheritance & Client Portal scoping
    const filingRes = await admin1.post('/api/v1/filings', {
      clientServiceId: enr1Id,
      filingPeriodKey: '2026-10',
      priority: 'HIGH',
      internalDueDate: '2026-11-10',
      statutoryDueDate: '2026-11-20',
      assignedStaffId: staffProfile.id,
      reviewerAdminId: admin2User.id,
    });
    expect(filingRes.status).toBe(201);
    const filing = filingRes.body.data.filing;
    createdFilingIds.push(filing.id);
    expect(filing.checklistTemplateId).toBe(templateId);

    const taskRes = await staffClient.post('/api/v1/tasks', {
      filingId: filing.id,
      title: 'Reconcile GSTR-2B ITC',
      priority: 'URGENT',
    });
    expect(taskRes.status).toBe(201);
    createdTaskIds.push(taskRes.body.data.task.id);

    // Verify consistent 403 existence-hiding on nonexistent IDs for STAFF and CLIENT
    const randomUuid = '00000000-0000-4000-8000-000000000999';
    expect((await staffClient.get(`/api/v1/clients/${randomUuid}`)).status).toBe(403);
    expect((await staffClient.get(`/api/v1/services/${randomUuid}`)).status).toBe(403);
    expect((await staffClient.get(`/api/v1/checklists/${randomUuid}`)).status).toBe(403);
    expect((await staffClient.get(`/api/v1/client-services/${randomUuid}`)).status).toBe(403);
    expect((await staffClient.get(`/api/v1/filings/${randomUuid}`)).status).toBe(403);
    expect((await staffClient.get(`/api/v1/tasks/${randomUuid}`)).status).toBe(403);
    expect((await portalClient.get(`/api/v1/filings/${randomUuid}`)).status).toBe(403);
    expect((await portalClient.get(`/api/v1/tasks/${taskRes.body.data.task.id}`)).status).toBe(403);

    // 5. Cancel filing -> Remove staff assignment & suspend admin2 -> ADMIN reopens CANCELLED filing -> auto-clears ineligible staff & reviewer!
    const cancelRes = await admin1.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Temporarily halted pending client confirmation',
    });
    expect(cancelRes.status).toBe(200);
    const cancelledFiling = cancelRes.body.data.filing;

    expect((await admin1.delete(`/api/v1/clients/${client1Id}/assignments/${asgn1Id}`)).status).toBe(200);
    await prisma.user.update({ where: { id: admin2User.id }, data: { status: 'SUSPENDED' } });

    const reopenRes = await admin1.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: cancelledFiling.updatedAt,
      toStatus: 'CREATED',
      reason: 'Client confirmed engagement restart',
    });
    expect(reopenRes.status).toBe(200);
    const reopenedFiling = reopenRes.body.data.filing;
    expect(reopenedFiling.status).toBe('CREATED');
    expect(reopenedFiling.assignedStaffId).toBeNull();
    expect(reopenedFiling.reviewerAdminId).toBeNull();
    expect(reopenRes.body.data.historyEntry.metadata.clearedAssignedStaffId).toBe(staffProfile.id);
    expect(reopenRes.body.data.historyEntry.metadata.clearedReviewerAdminId).toBe(admin2User.id);

    // Re-enable admin2 & restore assignment -> cancel and reopen second filing -> preserves eligible staff & reviewer!
    await prisma.user.update({ where: { id: admin2User.id }, data: { status: 'ACTIVE' } });
    const reAssignRes = await admin1.post(`/api/v1/clients/${client1Id}/assignments`, {
      staffProfileId: staffProfile.id,
      assignmentRole: 'PRIMARY',
    });
    expect(reAssignRes.status).toBe(201);

    const f2Res = await admin1.post('/api/v1/filings', {
      clientServiceId: enr1Id,
      filingPeriodKey: '2026-11',
      priority: 'MEDIUM',
      internalDueDate: '2026-12-10',
      statutoryDueDate: '2026-12-20',
      assignedStaffId: staffProfile.id,
      reviewerAdminId: admin2User.id,
    });
    expect(f2Res.status).toBe(201);
    const filing2 = f2Res.body.data.filing;
    createdFilingIds.push(filing2.id);

    const cancel2 = await admin1.post(`/api/v1/filings/${filing2.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing2.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Hold cycle',
    });
    expect(cancel2.status).toBe(200);

    const reopen2 = await admin1.post(`/api/v1/filings/${filing2.id}/transition`, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: cancel2.body.data.filing.updatedAt,
      toStatus: 'CREATED',
      reason: 'Immediate reopen while assignees active',
    });
    expect(reopen2.status).toBe(200);
    expect(reopen2.body.data.filing.assignedStaffId).toBe(staffProfile.id);
    expect(reopen2.body.data.filing.reviewerAdminId).toBe(admin2User.id);
    expect(reopen2.body.data.historyEntry.metadata.clearedAssignedStaffId).toBeUndefined();

    // 6. Deactivate service -> Admin can STILL edit checklist metadata (name/description/deactivate), while linking new inactive service blocked
    const svcDeactRes = await admin1.patch(`/api/v1/services/${serviceId}`, { isActive: false });
    expect(svcDeactRes.status).toBe(200);

    const metaEditChk = await admin1.patch(`/api/v1/checklists/${templateId}`, {
      description: 'Updated checklist notes after service deactivation',
      isActive: false,
    });
    expect(metaEditChk.status).toBe(200);

    const blockedReactivateChk = await admin1.patch(`/api/v1/checklists/${templateId}`, {
      isActive: true,
    });
    expect(blockedReactivateChk.status).toBe(409);
    expect(blockedReactivateChk.body.error.code).toBe('SERVICE_INACTIVE');

    // 7. Pending-activation user lifecycle hardening (requires password before ACTIVE; allows SUSPENDED -> PENDING_ACTIVATION recovery)
    const pendingRes = await admin1.post('/api/v1/users', {
      role: 'CLIENT',
      fullName: `Pending Portal ${runTag}`,
      email: `__b5_pending_${runTag}@test.local`,
    });
    expect(pendingRes.status).toBe(201);
    const pendingUserId = pendingRes.body.data.user.id;
    createdUserIds.push(pendingUserId);
    expect(pendingRes.body.data.user.hasPassword).toBe(false);

    const forceActive = await admin1.patch(`/api/v1/users/${pendingUserId}/status`, { status: 'ACTIVE' });
    expect(forceActive.status).toBe(400);
    expect(forceActive.body.error.code).toBe('PENDING_ACTIVATION_REQUIRED');

    expect((await admin1.patch(`/api/v1/users/${pendingUserId}/status`, { status: 'SUSPENDED' })).status).toBe(200);
    expect(
      (await admin1.patch(`/api/v1/users/${pendingUserId}/status`, { status: 'PENDING_ACTIVATION' })).status
    ).toBe(200);

    // Active user with password cannot be downgraded to PENDING_ACTIVATION
    const badDowngrade = await admin1.patch(`/api/v1/users/${staffUser.id}/status`, {
      status: 'PENDING_ACTIVATION',
    });
    expect(badDowngrade.status).toBe(400);
    expect(badDowngrade.body.error.code).toBe('PASSWORD_ALREADY_SET');
  });

  it('maintains strict MySQL transactional integrity across parallel cross-module concurrency races', async () => {
    // Prepare isolated fixtures for concurrency tests
    const svc = await admin1.post('/api/v1/services', {
      code: `B5_RACE_${runTag}`,
      name: `Race Service ${runTag}`,
      category: 'INCOME_TAX',
      defaultFrequency: 'MONTHLY',
    });
    expect(svc.status).toBe(201);
    const serviceId = svc.body.data.service.id;
    createdServiceIds.push(serviceId);

    const cli = await admin1.post('/api/v1/clients', {
      clientCode: `B5RC_${runTag}`,
      legalName: `Race Client ${runTag}`,
      entityType: 'PRIVATE_LIMITED',
      status: 'ACTIVE',
    });
    expect(cli.status).toBe(201);
    const clientId = cli.body.data.client.id;
    createdClientIds.push(clientId);

    const asgn = await admin1.post(`/api/v1/clients/${clientId}/assignments`, {
      staffProfileId: staffProfile.id,
      assignmentRole: 'PRIMARY',
    });
    expect(asgn.status).toBe(201);
    const assignmentId = asgn.body.data.assignment.id;

    const enr = await admin1.post(`/api/v1/clients/${clientId}/services`, {
      serviceId,
      startDate: '2026-04-01',
    });
    expect(enr.status).toBe(201);
    const clientServiceId = enr.body.data.enrollment.id;
    createdClientServiceIds.push(clientServiceId);

    const f1 = await admin1.post('/api/v1/filings', {
      clientServiceId,
      filingPeriodKey: '2026-09',
      priority: 'MEDIUM',
      internalDueDate: '2026-10-10',
      statutoryDueDate: '2026-10-20',
      assignedStaffId: staffProfile.id,
    });
    expect(f1.status).toBe(201);
    const filing1 = f1.body.data.filing;
    createdFilingIds.push(filing1.id);

    // Race 1: Concurrent task creation vs filing cancellation (must never 500 or create orphan contradiction)
    const [taskCreateRace, cancelRace] = await runConcurrent([
      () =>
        admin1.post('/api/v1/tasks', {
          filingId: filing1.id,
          title: 'Concurrent Filing Task',
        }),
      () =>
        admin2.post(`/api/v1/filings/${filing1.id}/transition`, {
          expectedCurrentStatus: 'CREATED',
          expectedUpdatedAt: filing1.updatedAt,
          toStatus: 'CANCELLED',
          reason: 'Concurrent cancel race',
        }),
    ]);

    expect([201, 409]).toContain(taskCreateRace.status);
    expect([200, 409]).toContain(cancelRace.status);
    expect(taskCreateRace.status).not.toBe(500);
    expect(cancelRace.status).not.toBe(500);
    if (taskCreateRace.status === 201) {
      createdTaskIds.push(taskCreateRace.body.data.task.id);
    }

    // Race 2: Concurrent assignment removal vs filing reopen + duplicate period check
    // Ensure a fresh CANCELLED filing for period 2026-08
    const f2 = await admin1.post('/api/v1/filings', {
      clientServiceId,
      filingPeriodKey: '2026-08',
      priority: 'MEDIUM',
      internalDueDate: '2026-09-10',
      statutoryDueDate: '2026-09-20',
      assignedStaffId: staffProfile.id,
    });
    expect(f2.status).toBe(201);
    const f2Created = f2.body.data.filing;
    createdFilingIds.push(f2Created.id);

    const f2Cancel = await admin1.post(`/api/v1/filings/${f2Created.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: f2Created.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Cancelled before concurrent reopen vs assignment removal',
    });
    expect(f2Cancel.status).toBe(200);

    const [reopenRace, removeAsgnRace] = await runConcurrent([
      () =>
        admin1.post(`/api/v1/filings/${f2Created.id}/transition`, {
          expectedCurrentStatus: 'CANCELLED',
          expectedUpdatedAt: f2Cancel.body.data.filing.updatedAt,
          toStatus: 'CREATED',
          reason: 'Concurrent reopen vs assignment removal',
        }),
      () => admin2.delete(`/api/v1/clients/${clientId}/assignments/${assignmentId}`),
    ]);

    expect([200, 409]).toContain(reopenRace.status);
    expect([200, 409]).toContain(removeAsgnRace.status);
    expect(reopenRace.status).not.toBe(500);
    expect(removeAsgnRace.status).not.toBe(500);

    // Post-race invariant: if assignment removal ran before reopen, reopen cleared assignedStaffId cleanly!
    const finalF2 = await prisma.filing.findUnique({ where: { id: f2Created.id } });
    const finalAsgn = await prisma.clientAssignment.findUnique({ where: { id: assignmentId } });
    if (finalF2.status === 'CREATED' && (!finalAsgn || !finalAsgn.isActive) && removeAsgnRace.status === 200) {
      // If reopen won first, it still had valid assignment; if remove won first, reopen cleared assignedStaffId.
      // Verify no stale active status mismatch occurred without history.
      const histCount = await prisma.filingStatusHistory.count({ where: { filingId: f2Created.id } });
      expect(histCount).toBe(3);
    }

    // Race 3: Concurrent reopen vs duplicate filing creation on same period 2026-07 -> exactly one non-cancelled filing!
    const f3 = await admin1.post('/api/v1/filings', {
      clientServiceId,
      filingPeriodKey: '2026-07',
      priority: 'LOW',
      internalDueDate: '2026-08-10',
      statutoryDueDate: '2026-08-20',
    });
    expect(f3.status).toBe(201);
    const f3Created = f3.body.data.filing;
    createdFilingIds.push(f3Created.id);

    const [dupRes1, dupRes2] = await runConcurrent([
      () =>
        admin1.post('/api/v1/filings', {
          clientServiceId,
          filingPeriodKey: '2026-07',
          priority: 'LOW',
          internalDueDate: '2026-08-10',
          statutoryDueDate: '2026-08-20',
        }),
      () =>
        admin2.post('/api/v1/filings', {
          clientServiceId,
          filingPeriodKey: '2026-07',
          priority: 'HIGH',
          internalDueDate: '2026-08-10',
          statutoryDueDate: '2026-08-20',
        }),
    ]);

    expect([dupRes1.status, dupRes2.status]).toEqual([409, 409]);

    // Race 4: Concurrent Staff suspension vs Client assignment (tests users -> staff_profiles -> client_assignments lock hierarchy)
    const s2Pass = `S2Pass!${crypto.randomBytes(4).toString('hex')}9`;
    const s2User = await prisma.user.create({
      data: {
        fullName: `Race Staff Two ${runTag}`,
        email: `__b5_s2_${runTag}@test.local`,
        passwordHash: await bcrypt.hash(s2Pass, 4),
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(s2User.id);
    const s2Profile = await prisma.staffProfile.create({
      data: { userId: s2User.id, designation: 'Junior Associate', isAvailable: true },
    });

    const [suspRace, asgnRace] = await runConcurrent([
      () => admin1.patch(`/api/v1/users/${s2User.id}/status`, { status: 'SUSPENDED' }),
      () =>
        admin2.post(`/api/v1/clients/${clientId}/assignments`, {
          staffProfileId: s2Profile.id,
          assignmentRole: 'SECONDARY',
        }),
    ]);
    expect([200, 409]).toContain(suspRace.status);
    expect([201, 409]).toContain(asgnRace.status);
    expect(suspRace.status).not.toBe(500);
    expect(asgnRace.status).not.toBe(500);

    // Race 5: Concurrent Activation vs Admin Suspension on passwordless account
    const rawActToken = crypto.randomBytes(24).toString('hex');
    const actTokenHash = crypto.createHash('sha256').update(rawActToken).digest('hex');
    const pendRaceUser = await prisma.user.create({
      data: {
        fullName: `Race Pending User ${runTag}`,
        email: `__b5_pend_race_${runTag}@test.local`,
        passwordHash: null,
        role: 'CLIENT',
        status: 'PENDING_ACTIVATION',
      },
    });
    createdUserIds.push(pendRaceUser.id);
    await prisma.accountToken.create({
      data: {
        userId: pendRaceUser.id,
        type: 'ACTIVATION',
        tokenHash: actTokenHash,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const actClient = createCookieHttpClient(serverHandle.baseUrl);
    await actClient.get('/api/v1/auth/csrf-token');

    const raceActPass = `Activated!${crypto.randomBytes(4).toString('hex')}9`;
    const [actRace, suspPendRace] = await runConcurrent([
      () =>
        actClient.post('/api/v1/auth/activate', {
          token: rawActToken,
          password: raceActPass,
          confirmPassword: raceActPass,
        }),
      () => admin1.patch(`/api/v1/users/${pendRaceUser.id}/status`, { status: 'SUSPENDED' }),
    ]);
    expect([200, 400, 403, 409]).toContain(actRace.status);
    expect(actRace.body?.error?.code).not.toBe('VALIDATION_ERROR');
    expect([200, 409]).toContain(suspPendRace.status);
    expect(actRace.status).not.toBe(500);
    expect(suspPendRace.status).not.toBe(500);

    const pendAfter = await prisma.user.findUnique({ where: { id: pendRaceUser.id } });
    // If suspension won before activation, activation must NOT flip it back to ACTIVE
    if (actRace.status !== 200) {
      expect(pendAfter.status).toBe('SUSPENDED');
      expect(pendAfter.passwordHash).toBeNull();
    }

    // Race 6: Enrollment checklist update racing with Filing creation (tests L3/L4 drift guard)
    const altTplRes = await admin1.post('/api/v1/checklists', {
      name: `Alt Race Checklist ${runTag}`,
      serviceId,
      isDefaultForService: false,
      isActive: true,
    });
    expect(altTplRes.status).toBe(201);
    const altTplId = altTplRes.body.data.template.id;
    createdTemplateIds.push(altTplId);

    const [enrPatchRace, filingChecklistRace] = await runConcurrent([
      () => admin1.patch(`/api/v1/client-services/${clientServiceId}`, { checklistTemplateId: altTplId }),
      () =>
        admin2.post('/api/v1/filings', {
          clientServiceId,
          filingPeriodKey: '2026-05',
          priority: 'MEDIUM',
          internalDueDate: '2026-06-10',
          statutoryDueDate: '2026-06-20',
        }),
    ]);
    expect([200, 409]).toContain(enrPatchRace.status);
    expect([201, 409]).toContain(filingChecklistRace.status);
    expect(enrPatchRace.status).not.toBe(500);
    expect(filingChecklistRace.status).not.toBe(500);
    if (filingChecklistRace.status === 201) {
      createdFilingIds.push(filingChecklistRace.body.data.filing.id);
    }

    // Race 7: Concurrent Client archival (INACTIVE) vs dependent Filing creation
    const [archiveRace, archiveFilingRace] = await runConcurrent([
      () => admin1.patch(`/api/v1/clients/${clientId}/status`, { status: 'INACTIVE', reason: 'Archive race test' }),
      () =>
        admin2.post('/api/v1/filings', {
          clientServiceId,
          filingPeriodKey: '2026-06',
          priority: 'MEDIUM',
          internalDueDate: '2026-07-10',
          statutoryDueDate: '2026-07-20',
        }),
    ]);
    expect([200, 409]).toContain(archiveRace.status);
    expect([201, 409]).toContain(archiveFilingRace.status);
    expect(archiveRace.status).not.toBe(500);
    expect(archiveFilingRace.status).not.toBe(500);
    if (archiveFilingRace.status === 201) {
      createdFilingIds.push(archiveFilingRace.body.data.filing.id);
    }
  });
});
