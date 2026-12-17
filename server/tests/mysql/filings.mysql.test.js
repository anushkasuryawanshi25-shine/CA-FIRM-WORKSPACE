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

describe('Phase 3B Batch 3 Part 3 — Live MySQL Filing Concurrency & Integrity', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdClientIds = [];
  const createdServiceIds = [];
  const createdTemplateIds = [];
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
      templates: await prisma.checklistTemplate.count(),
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
        templateIds: createdTemplateIds,
        clientServiceIds: createdClientServiceIds,
        filingIds: createdFilingIds,
        userIds: createdUserIds,
      });

      const finalCounts = {
        users: await prisma.user.count(),
        clients: await prisma.client.count(),
        services: await prisma.service.count(),
        templates: await prisma.checklistTemplate.count(),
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

  it('Scenario 0: confirms isolated live MySQL connection (ca_firm_workspace_test as ca_test_user@localhost)', () => {
    expect(dbIdentity.dbName).toBe('ca_firm_workspace_test');
    expect(dbIdentity.currentUser).toBe('ca_test_user@localhost');
  });

  it('Scenario 1: concurrent duplicate filing creation yields 1x 201, 1x 409 DUPLICATE_FILING_PERIOD, and atomic history/audit', async () => {
    const [clientA, clientB] = adminClients;
    const summary = [];

    for (let iter = 1; iter <= 3; iter += 1) {
      const cli = (
        await clientA.post('/api/v1/clients', {
          clientCode: `FCLI_${runTag}_D${iter}`,
          legalName: `Filing Dup Client ${iter}`,
          entityType: 'LLP',
        })
      ).body.data.client;
      const svc = (
        await clientA.post('/api/v1/services', {
          code: `FSVC_${runTag}_D${iter}`,
          name: `Filing Dup Service ${iter}`,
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

      const [r1, r2] = await runConcurrent([
        () =>
          clientA.post('/api/v1/filings', {
            clientServiceId: enr.id,
            filingPeriodKey: '2026-12',
            internalDueDate: '2027-01-10',
            statutoryDueDate: '2027-01-20',
          }),
        () =>
          clientB.post('/api/v1/filings', {
            clientServiceId: enr.id,
            filingPeriodKey: '2026-12',
            internalDueDate: '2027-01-10',
            statutoryDueDate: '2027-01-20',
          }),
      ]);

      const sorted = [r1, r2].sort((a, b) => a.status - b.status);
      expect(sorted.map((r) => r.status)).toEqual([201, 409]);
      expect(sorted[1].body.error.code).toBe('DUPLICATE_FILING_PERIOD');

      const winnerId = sorted[0].body.data.filing.id;
      createdFilingIds.push(winnerId);

      const histCount = await prisma.filingStatusHistory.count({ where: { filingId: winnerId } });
      expect(histCount).toBe(1);
      summary.push({ iter, statuses: [r1.status, r2.status] });
    }
    console.info('[Batch 3 Part 3 Scenario 1]', JSON.stringify(summary));
  });

  it('Scenario 2: concurrent metadata edits enforce expectedUpdatedAt optimistic concurrency (1x 200, 1x 409)', async () => {
    const [clientA, clientB] = adminClients;
    const cli = (
      await clientA.post('/api/v1/clients', {
        clientCode: `FCLI_${runTag}_M1`,
        legalName: 'Filing Meta Race Client',
        entityType: 'PRIVATE_LIMITED',
      })
    ).body.data.client;
    const svc = (
      await clientA.post('/api/v1/services', {
        code: `FSVC_${runTag}_M1`,
        name: 'Filing Meta Race Service',
        category: 'INCOME_TAX',
        defaultFrequency: 'ANNUAL',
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

    const created = (
      await clientA.post('/api/v1/filings', {
        clientServiceId: enr.id,
        filingPeriodKey: 'FY2026-27',
        internalDueDate: '2027-07-10',
        statutoryDueDate: '2027-07-31',
      })
    ).body.data.filing;
    createdFilingIds.push(created.id);

    const [p1, p2] = await runConcurrent([
      () =>
        clientA.patch(`/api/v1/filings/${created.id}`, {
          expectedUpdatedAt: created.updatedAt,
          priority: 'HIGH',
          notes: 'Update A',
        }),
      () =>
        clientB.patch(`/api/v1/filings/${created.id}`, {
          expectedUpdatedAt: created.updatedAt,
          priority: 'URGENT',
          notes: 'Update B',
        }),
    ]);

    const sorted = [p1, p2].sort((a, b) => a.status - b.status);
    expect(sorted.map((r) => r.status)).toEqual([200, 409]);
    expect(['STALE_FILING_CONFLICT', 'CONCURRENT_FILING_CONFLICT']).toContain(sorted[1].body.error.code);
    console.info('[Batch 3 Part 3 Scenario 2]', JSON.stringify({ statuses: [p1.status, p2.status], conflictCode: sorted[1].body.error.code }));
  });

  it('Scenario 3: concurrent enrollment pause vs filing creation preserves valid pre-pause filings and blocks subsequent creation', async () => {
    const [clientA, clientB] = adminClients;
    const summary = [];

    for (let iter = 1; iter <= 3; iter += 1) {
      const cli = (
        await clientA.post('/api/v1/clients', {
          clientCode: `FCLI_${runTag}_R${iter}`,
          legalName: `Race Pause Client ${iter}`,
          entityType: 'LLP',
        })
      ).body.data.client;
      const svc = (
        await clientA.post('/api/v1/services', {
          code: `FSVC_${runTag}_R${iter}`,
          name: `Race Pause Service ${iter}`,
          category: 'TDS',
          defaultFrequency: 'QUARTERLY',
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

      const [pauseRes, createRes] = await runConcurrent([
        () =>
          clientA.patch(`/api/v1/client-services/${enr.id}/status`, {
            status: 'PAUSED',
            reason: 'Concurrent pause test',
          }),
        () =>
          clientB.post('/api/v1/filings', {
            clientServiceId: enr.id,
            filingPeriodKey: 'FY2026-27-Q1',
            internalDueDate: '2026-07-10',
            statutoryDueDate: '2026-07-31',
          }),
      ]);

      expect([200, 409]).toContain(pauseRes.status);
      expect([201, 409]).toContain(createRes.status);
      if (createRes.status === 201) {
        createdFilingIds.push(createRes.body.data.filing.id);
        expect(createRes.body.data.filing.status).toBe('CREATED');
        const histCount = await prisma.filingStatusHistory.count({
          where: { filingId: createRes.body.data.filing.id },
        });
        expect(histCount).toBe(1);
      } else {
        expect(['ENROLLMENT_NOT_OPERATIONAL', 'CONCURRENT_FILING_CONFLICT']).toContain(createRes.body.error.code);
      }

      // Ensure enrollment is PAUSED (either won the race cleanly or retry pause after 409 serialization)
      if (pauseRes.status !== 200) {
        const finalizePause = await clientA.patch(`/api/v1/client-services/${enr.id}/status`, {
          status: 'PAUSED',
          reason: 'Finalize pause after serialization conflict',
        });
        expect(finalizePause.status).toBe(200);
      }

      // Subsequent creation while PAUSED must always fail; pre-pause created filing remains preserved
      const afterPauseRes = await clientB.post('/api/v1/filings', {
        clientServiceId: enr.id,
        filingPeriodKey: 'FY2026-27-Q2',
        internalDueDate: '2026-10-10',
        statutoryDueDate: '2026-10-31',
      });
      expect(afterPauseRes.status).toBe(409);
      expect(afterPauseRes.body.error.code).toBe('ENROLLMENT_NOT_OPERATIONAL');

      if (createRes.status === 201) {
        const persisted = await prisma.filing.findUnique({ where: { id: createRes.body.data.filing.id } });
        expect(persisted?.status).toBe('CREATED');
      }
      summary.push({ iter, pauseStatus: pauseRes.status, createStatus: createRes.status });
    }
    console.info('[Batch 3 Part 3 Scenario 3]', JSON.stringify(summary));
  });

  it('Scenario 4: transaction rollback on mid-tx failure leaves zero orphan Filing or FilingStatusHistory rows', async () => {
    const [clientA] = adminClients;
    const cli = (
      await clientA.post('/api/v1/clients', {
        clientCode: `FCLI_${runTag}_RB1`,
        legalName: 'Filing Rollback Client',
        entityType: 'LLP',
      })
    ).body.data.client;
    const svc = (
      await clientA.post('/api/v1/services', {
        code: `FSVC_${runTag}_RB1`,
        name: 'Filing Rollback Service',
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

    const filingsBefore = await prisma.filing.count();
    const histBefore = await prisma.filingStatusHistory.count();
    const auditsBefore = await prisma.auditLog.count();

    injectAuditFailureOnce = new Error('Simulated audit log failure before commit');
    const failedCreate = await clientA.post('/api/v1/filings', {
      clientServiceId: enr.id,
      filingPeriodKey: '2026-12',
      internalDueDate: '2027-01-10',
      statutoryDueDate: '2027-01-20',
    });
    expect(failedCreate.status).toBe(500);

    expect(await prisma.filing.count()).toBe(filingsBefore);
    expect(await prisma.filingStatusHistory.count()).toBe(histBefore);
    expect(await prisma.auditLog.count()).toBe(auditsBefore);
  });
});
