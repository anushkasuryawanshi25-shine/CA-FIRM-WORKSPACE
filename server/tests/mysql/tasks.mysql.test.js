import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
  assertIsolatedTestDatabase,
  cleanupTempTestFixtures,
  createTempAdminSessions,
  runConcurrent,
  startRealTestServer,
} from './mysqlHarness.js';

let injectAuditFailureOnce = null;

vi.mock('../../src/modules/audit/audit.service.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    recordAuditEvent: async (params) => {
      if (injectAuditFailureOnce) {
        const err = injectAuditFailureOnce;
        injectAuditFailureOnce = null;
        throw err;
      }
      return actual.recordAuditEvent(params);
    },
  };
});

import { prisma, disconnectPrisma } from '../../src/config/prisma.js';

describe('Phase 3B Batch 4 — Live MySQL Task Concurrency & Integrity', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdClientIds = [];
  const createdServiceIds = [];
  const createdClientServiceIds = [];
  const createdFilingIds = [];
  const createdTaskIds = [];
  const createdUserIds = [];

  let serverHandle;
  let adminClients = [];
  let baselineCounts = null;
  let dbIdentity = null;

  let testClient;
  let testService;
  let testEnrollment;
  let testFiling;
  let staff1User;
  let staff1Profile;

  beforeAll(async () => {
    dbIdentity = await assertIsolatedTestDatabase(prisma);

    baselineCounts = {
      users: await prisma.user.count(),
      clients: await prisma.client.count(),
      filings: await prisma.filing.count(),
      tasks: await prisma.task.count(),
      audits: await prisma.auditLog.count(),
    };

    serverHandle = await startRealTestServer();
    const { user, clients } = await createTempAdminSessions(prisma, serverHandle.baseUrl, runTag, 2);
    createdUserIds.push(user.id);
    adminClients = clients;

    const pwHash = await bcrypt.hash('Test@123456', 10);
    staff1User = await prisma.user.create({
      data: {
        email: `task-staff-${runTag}@test.local`,
        passwordHash: pwHash,
        fullName: `Task Staff ${runTag}`,
        role: 'STAFF',
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(staff1User.id);

    staff1Profile = await prisma.staffProfile.create({
      data: {
        userId: staff1User.id,
        employeeCode: `TS-${runTag}`,
        designation: 'Audit Executive',
        isAvailable: true,
      },
    });

    testClient = await prisma.client.create({
      data: {
        clientCode: `TC-${runTag}`,
        legalName: `Task Corp ${runTag}`,
        entityType: 'PRIVATE_LIMITED',
        status: 'ACTIVE',
        createdById: user.id,
      },
    });
    createdClientIds.push(testClient.id);

    await prisma.clientAssignment.create({
      data: {
        clientId: testClient.id,
        staffProfileId: staff1Profile.id,
        assignmentRole: 'PRIMARY',
        isActive: true,
        assignedById: user.id,
      },
    });

    testService = await prisma.service.create({
      data: {
        code: `TSVC-${runTag}`,
        name: `Task Service ${runTag}`,
        category: 'GST',
        defaultFrequency: 'MONTHLY',
        isActive: true,
      },
    });
    createdServiceIds.push(testService.id);

    testEnrollment = await prisma.clientService.create({
      data: {
        clientId: testClient.id,
        serviceId: testService.id,
        status: 'ACTIVE',
        isActive: true,
        startDate: new Date('2026-01-01T00:00:00Z'),
      },
    });
    createdClientServiceIds.push(testEnrollment.id);

    testFiling = await prisma.filing.create({
      data: {
        clientId: testClient.id,
        serviceId: testService.id,
        clientServiceId: testEnrollment.id,
        assignedStaffId: staff1Profile.id,
        filingPeriodKey: '2026-11',
        periodLabel: 'November 2026',
        financialYear: 'FY2026-27',
        status: 'IN_PREPARATION',
        priority: 'MEDIUM',
        internalDueDate: new Date('2026-12-10T00:00:00Z'),
        statutoryDueDate: new Date('2026-12-20T00:00:00Z'),
        createdById: user.id,
      },
    });
    createdFilingIds.push(testFiling.id);
  });

  afterAll(async () => {
    injectAuditFailureOnce = null;
    try {
      await cleanupTempTestFixtures(prisma, {
        clientIds: createdClientIds,
        serviceIds: createdServiceIds,
        clientServiceIds: createdClientServiceIds,
        filingIds: createdFilingIds,
        taskIds: createdTaskIds,
        userIds: createdUserIds,
      });

      const finalCounts = {
        users: await prisma.user.count(),
        clients: await prisma.client.count(),
        filings: await prisma.filing.count(),
        tasks: await prisma.task.count(),
        audits: await prisma.auditLog.count(),
      };
      expect(finalCounts).toEqual(baselineCounts);
    } finally {
      if (serverHandle) await serverHandle.close();
      await disconnectPrisma();
    }
  });

  it('rejects concurrent conflicting task metadata updates and preserves single winner under live MySQL', async () => {
    expect(dbIdentity.dbName).toBe('ca_firm_workspace_test');

    const createRes = await adminClients[0].post('/api/v1/tasks', {
      filingId: testFiling.id,
      title: `Concurrent Update Target ${runTag}`,
      assignedToId: staff1Profile.id,
    });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data.task;
    createdTaskIds.push(task.id);

    const [r1, r2] = await runConcurrent([
      () =>
        adminClients[0].patch(`/api/v1/tasks/${task.id}`, {
          expectedUpdatedAt: task.updatedAt,
          priority: 'HIGH',
        }),
      () =>
        adminClients[1].patch(`/api/v1/tasks/${task.id}`, {
          expectedUpdatedAt: task.updatedAt,
          priority: 'URGENT',
        }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(['STALE_TASK_CONFLICT', 'CONCURRENT_TASK_CONFLICT']).toContain(loser.body.error.code);
  });

  it('prevents concurrent task assignment while staff assignment is concurrently removed', async () => {
    const createRes = await adminClients[0].post('/api/v1/tasks', {
      clientId: testClient.id,
      title: `Concurrent Assignment Target ${runTag}`,
    });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data.task;
    createdTaskIds.push(task.id);

    const assignment = await prisma.clientAssignment.findUnique({
      where: {
        clientId_staffProfileId: {
          clientId: testClient.id,
          staffProfileId: staff1Profile.id,
        },
      },
    });
    expect(assignment.isActive).toBe(true);

    const [assignTaskRes, removeAssignmentRes] = await runConcurrent([
      () =>
        adminClients[0].patch(`/api/v1/tasks/${task.id}`, {
          expectedUpdatedAt: task.updatedAt,
          assignedToId: staff1Profile.id,
        }),
      () => adminClients[1].delete(`/api/v1/clients/${testClient.id}/assignments/${assignment.id}`),
    ]);

    expect(removeAssignmentRes.status).toBe(200);
    // Either task assigned cleanly BEFORE removal committed, or removal won & task returned 409 INVALID_STAFF_ASSIGNMENT / P2034
    expect([200, 409]).toContain(assignTaskRes.status);
    if (assignTaskRes.status === 409) {
      expect(['INVALID_STAFF_ASSIGNMENT', 'CONCURRENT_TASK_CONFLICT']).toContain(
        assignTaskRes.body.error.code
      );
    }

    // Restore active assignment for remaining tests
    await prisma.clientAssignment.update({
      where: { id: assignment.id },
      data: { isActive: true, unassignedAt: null },
    });
  });

  it('rolls back entire task transition and audit record when audit persistence throws mid-transaction', async () => {
    const createRes = await adminClients[0].post('/api/v1/tasks', {
      filingId: testFiling.id,
      title: `Rollback Test ${runTag}`,
    });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data.task;
    createdTaskIds.push(task.id);

    const auditBefore = await prisma.auditLog.count();
    injectAuditFailureOnce = new Error('Simulated MySQL audit failure');

    const failRes = await adminClients[0].post(`/api/v1/tasks/${task.id}/transition`, {
      expectedCurrentStatus: 'TODO',
      expectedUpdatedAt: task.updatedAt,
      toStatus: 'DONE',
    });
    expect(failRes.status).toBe(500);

    const persisted = await prisma.task.findUnique({ where: { id: task.id } });
    const auditAfter = await prisma.auditLog.count();
    expect(persisted.status).toBe('TODO');
    expect(persisted.completedAt).toBeNull();
    expect(auditAfter).toBe(auditBefore);
  });

  it('blocks task creation during concurrent parent filing completion transition', async () => {
    // Move testFiling into FILED -> COMPLETED concurrently with task creation attempt
    const fReady = await prisma.filing.update({
      where: { id: testFiling.id },
      data: { status: 'FILED', filedAt: new Date('2026-12-12T00:00:00Z') },
    });

    const [closeFilingRes, createTaskRes] = await runConcurrent([
      () =>
        adminClients[0].post(`/api/v1/filings/${testFiling.id}/transition`, {
          expectedCurrentStatus: 'FILED',
          expectedUpdatedAt: fReady.updatedAt.toISOString(),
          toStatus: 'COMPLETED',
          reason: 'Completed filing verification',
          confirmFilingWorkComplete: true,
        }),
      () =>
        adminClients[1].post('/api/v1/tasks', {
          filingId: testFiling.id,
          title: `Race Against Filing Close ${runTag}`,
        }),
    ]);

    expect([200, 409]).toContain(closeFilingRes.status);
    expect([201, 409]).toContain(createTaskRes.status);
    if (createTaskRes.status === 201) {
      createdTaskIds.push(createTaskRes.body.data.task.id);
    }
    if (createTaskRes.status === 409) {
      expect(['PARENT_FILING_COMPLETED', 'CONCURRENT_TASK_CONFLICT']).toContain(
        createTaskRes.body.error.code
      );
    }
  });

  it('prevents concurrent task assignment against staff deactivation and auto-clears ineligible assignee on live reopen', async () => {
    const createRes = await adminClients[0].post('/api/v1/tasks', {
      clientId: testClient.id,
      title: `Staff Suspend Race ${runTag}`,
    });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data.task;
    createdTaskIds.push(task.id);

    const [assignRes, suspendRes] = await runConcurrent([
      () =>
        adminClients[0].patch(`/api/v1/tasks/${task.id}`, {
          expectedUpdatedAt: task.updatedAt,
          assignedToId: staff1Profile.id,
        }),
      () =>
        adminClients[1].patch(`/api/v1/users/${staff1User.id}/status`, {
          status: 'SUSPENDED',
          reason: 'Concurrent suspension test',
        }),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([200, 409]).toContain(assignRes.status);
    if (assignRes.status === 409) {
      expect(['STAFF_ACCOUNT_NOT_ACTIVE', 'CONCURRENT_TASK_CONFLICT']).toContain(
        assignRes.body.error.code
      );
    }

    // Now test live concurrency on task transitions + live reopen clearing ineligible retained assignee:
    // Re-activate staff1 temporarily to assign, cancel, then suspend and reopen
    await adminClients[0].patch(`/api/v1/users/${staff1User.id}/status`, {
      status: 'ACTIVE',
      reason: 'Restore for reopen check',
    });
    const latest1 = (await adminClients[0].get(`/api/v1/tasks/${task.id}`)).body.data.task;
    const assigned = await adminClients[0].patch(`/api/v1/tasks/${task.id}`, {
      expectedUpdatedAt: latest1.updatedAt,
      assignedToId: staff1Profile.id,
    });
    expect(assigned.status).toBe(200);

    // Race two concurrent transitions using identical expectedUpdatedAt & expectedCurrentStatus
    const [tr1, tr2] = await runConcurrent([
      () =>
        adminClients[0].post(`/api/v1/tasks/${task.id}/transition`, {
          expectedCurrentStatus: 'TODO',
          expectedUpdatedAt: assigned.body.data.task.updatedAt,
          toStatus: 'IN_PROGRESS',
        }),
      () =>
        adminClients[1].post(`/api/v1/tasks/${task.id}/transition`, {
          expectedCurrentStatus: 'TODO',
          expectedUpdatedAt: assigned.body.data.task.updatedAt,
          toStatus: 'CANCELLED',
          reason: 'Concurrent transition race',
        }),
    ]);
    expect([tr1.status, tr2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const currentAfterRace = (await adminClients[0].get(`/api/v1/tasks/${task.id}`)).body.data.task;
    const cancelledTask =
      currentAfterRace.status === 'CANCELLED'
        ? currentAfterRace
        : (
            await adminClients[0].post(`/api/v1/tasks/${task.id}/transition`, {
              expectedCurrentStatus: currentAfterRace.status,
              expectedUpdatedAt: currentAfterRace.updatedAt,
              toStatus: 'CANCELLED',
              reason: 'Prepare reopen clearing check',
            })
          ).body.data.task;

    await adminClients[0].patch(`/api/v1/users/${staff1User.id}/status`, {
      status: 'SUSPENDED',
      reason: 'Deactivate before reopen',
    });

    const reopened = await adminClients[0].post(`/api/v1/tasks/${task.id}/transition`, {
      expectedCurrentStatus: 'CANCELLED',
      expectedUpdatedAt: cancelledTask.updatedAt,
      toStatus: 'TODO',
      reason: 'Reopen cleanly',
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.task.assignedToId).toBeNull();
    expect(reopened.body.data.task.activityHistory.at(-1).details.clearedIneligibleAssigneeId).toBe(
      staff1Profile.id
    );
  });

  it('blocks task creation during concurrent parent filing cancellation transition', async () => {
    // Create a fresh operational filing for cancellation race
    const fCancel = await prisma.filing.create({
      data: {
        clientId: testClient.id,
        serviceId: testService.id,
        clientServiceId: testEnrollment.id,
        filingPeriodKey: '2026-12',
        periodLabel: 'December 2026',
        financialYear: 'FY2026-27',
        status: 'CREATED',
        priority: 'MEDIUM',
        internalDueDate: new Date('2027-01-10T00:00:00Z'),
        statutoryDueDate: new Date('2027-01-20T00:00:00Z'),
        createdById: createdUserIds[0],
      },
    });
    createdFilingIds.push(fCancel.id);

    const [cancelFilingRes, createTaskRes] = await runConcurrent([
      () =>
        adminClients[0].post(`/api/v1/filings/${fCancel.id}/transition`, {
          expectedCurrentStatus: 'CREATED',
          expectedUpdatedAt: fCancel.updatedAt.toISOString(),
          toStatus: 'CANCELLED',
          reason: 'Concurrent filing cancellation race',
        }),
      () =>
        adminClients[1].post('/api/v1/tasks', {
          filingId: fCancel.id,
          title: `Race Against Filing Cancel ${runTag}`,
        }),
    ]);

    expect([200, 409]).toContain(cancelFilingRes.status);
    expect([201, 409]).toContain(createTaskRes.status);
    if (createTaskRes.status === 201) {
      createdTaskIds.push(createTaskRes.body.data.task.id);
    }
    if (createTaskRes.status === 409) {
      expect(['PARENT_FILING_CANCELLED', 'CONCURRENT_TASK_CONFLICT']).toContain(
        createTaskRes.body.error.code
      );
    }
  });
});
