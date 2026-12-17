import crypto from 'node:crypto';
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

describe('Phase 3B Batch 3 Part 4 — Live MySQL State Machine Concurrency & Integrity', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdClientIds = [];
  const createdServiceIds = [];
  const createdClientServiceIds = [];
  const createdFilingIds = [];
  const createdUserIds = [];

  let serverHandle;
  let adminClients = [];
  let baselineCounts = null;
  let dbIdentity = null;

  beforeAll(async () => {
    dbIdentity = await assertIsolatedTestDatabase(prisma);

    baselineCounts = {
      users: await prisma.user.count(),
      clients: await prisma.client.count(),
      services: await prisma.service.count(),
      clientServices: await prisma.clientService.count(),
      filings: await prisma.filing.count(),
      history: await prisma.filingStatusHistory.count(),
      audits: await prisma.auditLog.count(),
    };

    serverHandle = await startRealTestServer();
    const { user, clients } = await createTempAdminSessions(prisma, serverHandle.baseUrl, runTag, 2);
    createdUserIds.push(user.id);
    adminClients = clients;
  });

  afterAll(async () => {
    injectAuditFailureOnce = null;
    try {
      await cleanupTempTestFixtures(prisma, {
        clientIds: createdClientIds,
        serviceIds: createdServiceIds,
        clientServiceIds: createdClientServiceIds,
        filingIds: createdFilingIds,
        userIds: createdUserIds,
      });

      const finalCounts = {
        users: await prisma.user.count(),
        clients: await prisma.client.count(),
        services: await prisma.service.count(),
        clientServices: await prisma.clientService.count(),
        filings: await prisma.filing.count(),
        history: await prisma.filingStatusHistory.count(),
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

  async function seedOperationalFiling(clientA, suffix, periodKey = '2026-12') {
    const cli = (
      await clientA.post('/api/v1/clients', {
        clientCode: `FTCLI_${runTag}_${suffix}`,
        legalName: `Filing Transition Client ${suffix}`,
        entityType: 'LLP',
      })
    ).body.data.client;
    const svc = (
      await clientA.post('/api/v1/services', {
        code: `FTSVC_${runTag}_${suffix}`,
        name: `Filing Transition Service ${suffix}`,
        category: 'GST',
        defaultFrequency: 'MONTHLY',
      })
    ).body.data.service;
    createdClientIds.push(cli.id);
    createdServiceIds.push(svc.id);

    const enr = (
      await clientA.post(`/api/v1/clients/${cli.id}/services`, {
        serviceId: svc.id,
        startDate: '2026-04-01',
      })
    ).body.data.enrollment;
    createdClientServiceIds.push(enr.id);

    const filing = (
      await clientA.post('/api/v1/filings', {
        clientServiceId: enr.id,
        filingPeriodKey: periodKey,
        internalDueDate: '2027-01-10',
        statutoryDueDate: '2027-01-20',
      })
    ).body.data.filing;
    createdFilingIds.push(filing.id);

    return { cli, svc, enr, filing };
  }

  it('Scenario 0: confirms isolated live MySQL database connection', () => {
    expect(dbIdentity.dbName).toBe('ca_firm_workspace_test');
    expect(dbIdentity.currentUser).toBe('ca_test_user@localhost');
  });

  it('Scenario 1: concurrent transitions with same expectedCurrentStatus & expectedUpdatedAt allow exactly 1x 200 and 1x 409', async () => {
    const [clientA, clientB] = adminClients;
    const { filing } = await seedOperationalFiling(clientA, 'T1');

    const [t1, t2] = await runConcurrent([
      () =>
        clientA.post(`/api/v1/filings/${filing.id}/transition`, {
          expectedCurrentStatus: filing.status,
          expectedUpdatedAt: filing.updatedAt,
          toStatus: 'AWAITING_DOCUMENTS',
          reason: 'Transition A',
        }),
      () =>
        clientB.post(`/api/v1/filings/${filing.id}/transition`, {
          expectedCurrentStatus: filing.status,
          expectedUpdatedAt: filing.updatedAt,
          toStatus: 'ON_HOLD',
          reason: 'Transition B',
        }),
    ]);

    const sorted = [t1, t2].sort((a, b) => a.status - b.status);
    expect(sorted.map((r) => r.status)).toEqual([200, 409]);
    expect(['STALE_STATUS_CONFLICT', 'STALE_FILING_CONFLICT', 'CONCURRENT_FILING_CONFLICT']).toContain(
      sorted[1].body.error.code
    );

    const histCount = await prisma.filingStatusHistory.count({ where: { filingId: filing.id } });
    expect(histCount).toBe(2); // Initial CREATED + 1 winning transition
    console.info('[Batch 3 Part 4 Scenario 1]', JSON.stringify({ statuses: [t1.status, t2.status], loserCode: sorted[1].body.error.code }));
  });

  it('Scenario 2: metadata PATCH racing with status transition yields 1x 200 and 1x 409 with consistent state', async () => {
    const [clientA, clientB] = adminClients;
    const { filing } = await seedOperationalFiling(clientA, 'M1');

    const [patchRes, transRes] = await runConcurrent([
      () =>
        clientA.patch(`/api/v1/filings/${filing.id}`, {
          expectedUpdatedAt: filing.updatedAt,
          priority: 'URGENT',
        }),
      () =>
        clientB.post(`/api/v1/filings/${filing.id}/transition`, {
          expectedCurrentStatus: filing.status,
          expectedUpdatedAt: filing.updatedAt,
          toStatus: 'AWAITING_DOCUMENTS',
        }),
    ]);

    const sorted = [patchRes, transRes].sort((a, b) => a.status - b.status);
    expect(sorted.map((r) => r.status)).toEqual([200, 409]);
    console.info('[Batch 3 Part 4 Scenario 2]', JSON.stringify({ patchStatus: patchRes.status, transStatus: transRes.status }));
  });

  it('Scenario 3: rejects stale request after status cycle returns to the same status via expectedUpdatedAt', async () => {
    const [clientA] = adminClients;
    const { filing } = await seedOperationalFiling(clientA, 'C1');

    const firstMove = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing.updatedAt,
      toStatus: 'ON_HOLD',
      reason: 'Hold temporarily',
    });
    expect(firstMove.status).toBe(200);
    const heldFiling = firstMove.body.data.filing;

    const resumeMove = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'ON_HOLD',
      expectedUpdatedAt: heldFiling.updatedAt,
      toStatus: 'CREATED',
      reason: 'Back to CREATED',
    });
    expect(resumeMove.status).toBe(200);
    expect(resumeMove.body.data.filing.status).toBe('CREATED');

    // Original CREATED token now fails because updatedAt advanced monotonically across the cycle
    const staleAttempt = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing.updatedAt,
      toStatus: 'AWAITING_DOCUMENTS',
    });
    expect(staleAttempt.status).toBe(409);
    expect(staleAttempt.body.error.code).toBe('STALE_FILING_CONFLICT');
  });

  it('Scenario 4: concurrent CANCELLED -> CREATED reopen racing with overlapping period creation never produces two overlapping active filings', async () => {
    const [clientA, clientB] = adminClients;
    const { cli, svc, enr, filing } = await seedOperationalFiling(clientA, 'RO1', '2026-10');

    const cancelledRes = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing.updatedAt,
      toStatus: 'CANCELLED',
      reason: 'Temporarily cancelled before switch',
    });
    expect(cancelledRes.status).toBe(200);
    const cancelledFiling = cancelledRes.body.data.filing;

    // Switch enrollment frequency to QUARTERLY while keeping historical 2026-10 cancelled
    const switchFreq = await clientA.patch(`/api/v1/client-services/${enr.id}`, {
      recurrence: {
        frequency: 'QUARTERLY',
        generationDayOfMonth: 1,
        internalDueDayOffset: 10,
        statutoryDueDayOffset: 20,
      },
    });
    expect(switchFreq.status).toBe(200);

    const [reopenRes, q3CreateRes] = await runConcurrent([
      () =>
        clientA.post(`/api/v1/filings/${filing.id}/transition`, {
          expectedCurrentStatus: 'CANCELLED',
          expectedUpdatedAt: cancelledFiling.updatedAt,
          toStatus: 'CREATED',
          reason: 'Reopen monthly Oct filing',
        }),
      () =>
        clientB.post('/api/v1/filings', {
          clientServiceId: enr.id,
          filingPeriodKey: 'FY2026-27-Q3',
          internalDueDate: '2027-01-10',
          statutoryDueDate: '2027-01-20',
        }),
    ]);

    if (q3CreateRes.status === 201) {
      createdFilingIds.push(q3CreateRes.body.data.filing.id);
    }

    const activeCount = await prisma.filing.count({
      where: { clientServiceId: enr.id, status: { not: 'CANCELLED' } },
    });
    expect(activeCount).toBe(1);
    const statuses = [reopenRes.status, q3CreateRes.status].sort((a, b) => a - b);
    expect(statuses[1]).toBe(409);
    expect([200, 201]).toContain(statuses[0]);
    expect(cli.id && svc.id).toBeTruthy();
    console.info('[Batch 3 Part 4 Scenario 4]', JSON.stringify({ reopenStatus: reopenRes.status, q3CreateStatus: q3CreateRes.status, activeCount }));
  });

  it('Scenario 5: concurrent assignment revocation racing with transition into IN_PREPARATION preserves assignment invariant', async () => {
    const [clientA, clientB] = adminClients;
    const { cli, filing } = await seedOperationalFiling(clientA, 'AR1');

    // Create a temp staff user & active client assignment
    const staffEmail = `ftstf_${runTag.toLowerCase()}@test.local`;
    const staffUser = await prisma.user.create({
      data: {
        email: staffEmail,
        fullName: 'Race Staff',
        role: 'STAFF',
        status: 'ACTIVE',
        passwordHash: 'placeholder-hash-only',
      },
    });
    createdUserIds.push(staffUser.id);

    const sp = await prisma.staffProfile.create({
      data: { userId: staffUser.id, employeeCode: `FTR_${runTag}`, designation: 'Executive' },
    });

    const assignRes = await clientA.post(`/api/v1/clients/${cli.id}/assignments`, {
      staffProfileId: sp.id,
      assignmentRole: 'PRIMARY',
    });
    expect(assignRes.status).toBe(201);
    const assignmentId = assignRes.body.data.assignment.id;

    const assignOnFiling = await clientA.patch(`/api/v1/filings/${filing.id}`, {
      expectedUpdatedAt: filing.updatedAt,
      assignedStaffId: sp.id,
    });
    expect(assignOnFiling.status).toBe(200);

    const bypassToPrep = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: assignOnFiling.body.data.filing.updatedAt,
      toStatus: 'READY_FOR_PREPARATION',
      reason: 'Ready for prep',
    });
    expect(bypassToPrep.status).toBe(200);
    const readyFiling = bypassToPrep.body.data.filing;

    const [revokeRes, prepRes] = await runConcurrent([
      () => clientA.patch(`/api/v1/clients/${cli.id}/assignments/${assignmentId}`, { isActive: false }),
      () =>
        clientB.post(`/api/v1/filings/${filing.id}/transition`, {
          expectedCurrentStatus: 'READY_FOR_PREPARATION',
          expectedUpdatedAt: readyFiling.updatedAt,
          toStatus: 'IN_PREPARATION',
        }),
    ]);

    expect([200, 409]).toContain(revokeRes.status);
    expect([200, 409]).toContain(prepRes.status);

    // Ensure post-race invariant: if assignment is inactive, no subsequent entry into UNDER_CA_REVIEW is allowed
    const asgnRow = await prisma.clientAssignment.findUnique({ where: { id: assignmentId } });
    if (asgnRow.isActive) {
      const finalizeRevoke = await clientA.patch(`/api/v1/clients/${cli.id}/assignments/${assignmentId}`, { isActive: false });
      expect(finalizeRevoke.status).toBe(200);
    }

    const latest = await prisma.filing.findUnique({ where: { id: filing.id } });
    const nextRes = await clientB.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: latest.status,
      expectedUpdatedAt: latest.updatedAt.toISOString(),
      toStatus: latest.status === 'READY_FOR_PREPARATION' ? 'IN_PREPARATION' : 'UNDER_CA_REVIEW',
      ...(latest.status === 'IN_PREPARATION' ? { confirmPreparationComplete: true, reason: 'Submit review' } : {}),
    });
    expect(nextRes.status).toBe(409);
    expect(nextRes.body.error.code).toBe('INVALID_STAFF_ASSIGNMENT');
    console.info('[Batch 3 Part 4 Scenario 5]', JSON.stringify({ revokeStatus: revokeRes.status, prepStatus: prepRes.status }));
  });

  it('Scenario 6: transaction rollback on transition failure leaves zero orphan history or audit rows', async () => {
    const [clientA] = adminClients;
    const { filing } = await seedOperationalFiling(clientA, 'RB1');

    const histBefore = await prisma.filingStatusHistory.count({ where: { filingId: filing.id } });
    const auditsBefore = await prisma.auditLog.count();

    injectAuditFailureOnce = new Error('Simulated transition audit failure before commit');
    const failedTransition = await clientA.post(`/api/v1/filings/${filing.id}/transition`, {
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: filing.updatedAt,
      toStatus: 'AWAITING_DOCUMENTS',
      reason: 'Should roll back',
    });
    expect(failedTransition.status).toBe(500);

    const persisted = await prisma.filing.findUnique({ where: { id: filing.id } });
    expect(persisted.status).toBe('CREATED');
    expect(await prisma.filingStatusHistory.count({ where: { filingId: filing.id } })).toBe(histBefore);
    expect(await prisma.auditLog.count()).toBe(auditsBefore);
  });
});
