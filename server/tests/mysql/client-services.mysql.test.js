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

describe('Phase 3B Batch 2 — Live MySQL Client-Service Concurrency & Integrity', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdClientIds = [];
  const createdServiceIds = [];
  const createdTemplateIds = [];
  const createdClientServiceIds = [];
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
      recurrenceRules: await prisma.recurrenceRule.count(),
      audits: await prisma.auditLog.count(),
    };

    serverHandle = await startRealTestServer();
    const { user, clients } = await createTempAdminSessions(prisma, serverHandle.baseUrl, runTag, 3);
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
        userIds: createdUserIds,
      });

      const finalCounts = {
        users: await prisma.user.count(),
        clients: await prisma.client.count(),
        services: await prisma.service.count(),
        templates: await prisma.checklistTemplate.count(),
        clientServices: await prisma.clientService.count(),
        recurrenceRules: await prisma.recurrenceRule.count(),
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

  it('Scenario 1: concurrent duplicate enrollment creation yields 1x 201, 1x 409, and zero orphan records (5 iterations)', async () => {
    const [clientA, clientB] = adminClients;
    const summary = [];

    for (let iter = 1; iter <= 5; iter += 1) {
      const cliRes = await clientA.post('/api/v1/clients', {
        clientCode: `CLI_${runTag}_D${iter}`,
        legalName: `MySQL Enroll Client ${iter}`,
        entityType: 'PRIVATE_LIMITED',
      });
      const svcRes = await clientA.post('/api/v1/services', {
        code: `SVC_${runTag}_D${iter}`,
        name: `MySQL Enroll Service ${iter}`,
        category: 'GST',
        defaultFrequency: 'MONTHLY',
      });
      expect(cliRes.status).toBe(201);
      expect(svcRes.status).toBe(201);
      const clientId = cliRes.body.data.client.id;
      const serviceId = svcRes.body.data.service.id;
      createdClientIds.push(clientId);
      createdServiceIds.push(serviceId);

      const tplRes = await clientA.post('/api/v1/checklists', {
        name: `Default Checklist ${runTag} ${iter}`,
        serviceId,
        isDefaultForService: true,
      });
      expect(tplRes.status).toBe(201);
      createdTemplateIds.push(tplRes.body.data.template.id);

      const [r1, r2] = await runConcurrent([
        () =>
          clientA.post(`/api/v1/clients/${clientId}/services`, {
            serviceId,
            startDate: '2026-12-01',
            notes: 'Race A',
          }),
        () =>
          clientB.post(`/api/v1/clients/${clientId}/services`, {
            serviceId,
            startDate: '2026-12-01',
            notes: 'Race B',
          }),
      ]);

      const sorted = [r1, r2].sort((a, b) => a.status - b.status);
      expect(sorted.map((r) => r.status)).toEqual([201, 409]);
      expect(sorted[1].body.error.code).toBe('DUPLICATE_CLIENT_SERVICE');

      const winnerId = sorted[0].body.data.enrollment.id;
      createdClientServiceIds.push(winnerId);

      const dbRows = await prisma.clientService.findMany({ where: { clientId, serviceId } });
      expect(dbRows).toHaveLength(1);
      expect(dbRows[0].checklistTemplateId).toBe(tplRes.body.data.template.id);

      const auditCount = await prisma.auditLog.count({
        where: { entityType: 'ClientService', action: 'CLIENT_SERVICE_CREATED', entityId: winnerId },
      });
      expect(auditCount).toBe(1);
      summary.push({ iter, statuses: [r1.status, r2.status] });
    }
    console.info('[Batch 2 Scenario 1]', JSON.stringify(summary));
  });

  it('Scenario 2: concurrent enrollment edit vs lifecycle pause/discontinue preserves status/isActive/recurrence consistency (5 iterations)', async () => {
    const [clientA, clientB] = adminClients;
    const summary = [];

    for (let iter = 1; iter <= 5; iter += 1) {
      const cli = (
        await clientA.post('/api/v1/clients', {
          clientCode: `CLI_${runTag}_L${iter}`,
          legalName: `Lifecycle Race Client ${iter}`,
          entityType: 'LLP',
        })
      ).body.data.client;
      const svc = (
        await clientA.post('/api/v1/services', {
          code: `SVC_${runTag}_L${iter}`,
          name: `Lifecycle Race Service ${iter}`,
          category: 'TDS',
          defaultFrequency: 'QUARTERLY',
        })
      ).body.data.service;
      createdClientIds.push(cli.id);
      createdServiceIds.push(svc.id);

      const enr = (
        await clientA.post(`/api/v1/clients/${cli.id}/services`, {
          serviceId: svc.id,
          startDate: '2026-12-01',
        })
      ).body.data.enrollment;
      createdClientServiceIds.push(enr.id);

      // Simultaneous Edit (activation / notes / recurrence) vs Pause or Discontinue
      const targetLifecycle = iter % 2 === 0 ? 'DISCONTINUED' : 'PAUSED';
      const [editRes, statusRes] = await runConcurrent([
        () =>
          clientA.patch(`/api/v1/client-services/${enr.id}`, {
            notes: `Updated concurrently ${iter}`,
            recurrence: {
              frequency: 'MONTHLY',
              generationDayOfMonth: 5,
              internalDueDayOffset: 8,
              statutoryDueDayOffset: 18,
              isActive: true,
            },
          }),
        () =>
          clientB.patch(`/api/v1/client-services/${enr.id}/status`, {
            status: targetLifecycle,
            reason: `Concurrent ${targetLifecycle}`,
          }),
      ]);

      expect(editRes.status).not.toBe(500);
      expect(statusRes.status).not.toBe(500);
      expect([200, 409]).toContain(editRes.status);
      expect([200, 409]).toContain(statusRes.status);

      // Verify final MySQL row invariants: status and isActive match, and PAUSED/DISCONTINUED never have active recurrence
      const dbRow = await prisma.clientService.findUnique({
        where: { id: enr.id },
        include: { recurrenceRule: true },
      });
      expect(dbRow.isActive).toBe(dbRow.status === 'ACTIVE');
      if (dbRow.status !== 'ACTIVE' && dbRow.recurrenceRule) {
        expect(dbRow.recurrenceRule.isActive).toBe(false);
      }
      summary.push({ iter, targetLifecycle, statuses: [editRes.status, statusRes.status], finalStatus: dbRow.status });
    }
    console.info('[Batch 2 Scenario 2]', JSON.stringify(summary));
  });

  it('Scenario 3: concurrent service or checklist deactivation vs enrollment creation prevents invalid active links (4 iterations)', async () => {
    const [clientA, clientB] = adminClients;
    const results = [];

    for (let iter = 1; iter <= 4; iter += 1) {
      const cli = (
        await clientA.post('/api/v1/clients', {
          clientCode: `CLI_${runTag}_DACT${iter}`,
          legalName: `Deactivation Race Client ${iter}`,
          entityType: 'PROPRIETORSHIP',
        })
      ).body.data.client;
      const svc = (
        await clientA.post('/api/v1/services', {
          code: `SVC_${runTag}_DACT${iter}`,
          name: `Deactivation Race Service ${iter}`,
          category: 'INCOME_TAX',
          defaultFrequency: 'ANNUAL',
        })
      ).body.data.service;
      createdClientIds.push(cli.id);
      createdServiceIds.push(svc.id);

      const tpl = (
        await clientA.post('/api/v1/checklists', {
          name: `Race Checklist ${runTag} ${iter}`,
          serviceId: svc.id,
          isDefaultForService: true,
        })
      ).body.data.template;
      createdTemplateIds.push(tpl.id);

      const deactivatingService = iter % 2 === 1;
      const [deactRes, enrollRes] = await runConcurrent([
        () =>
          deactivatingService
            ? clientA.patch(`/api/v1/services/${svc.id}`, { isActive: false })
            : clientA.patch(`/api/v1/checklists/${tpl.id}`, { isActive: false }),
        () =>
          clientB.post(`/api/v1/clients/${cli.id}/services`, {
            serviceId: svc.id,
            checklistTemplateId: tpl.id,
            startDate: '2026-12-01',
          }),
      ]);

      expect(deactRes.status).toBe(200);
      expect([201, 409]).toContain(enrollRes.status);
      if (enrollRes.status === 201) {
        createdClientServiceIds.push(enrollRes.body.data.enrollment.id);
      } else {
        expect(['SERVICE_INACTIVE', 'CHECKLIST_INACTIVE', 'CONCURRENT_ENROLLMENT_CONFLICT']).toContain(
          enrollRes.body.error.code
        );
      }
      results.push({ iter, mode: deactivatingService ? 'service' : 'checklist', enrollStatus: enrollRes.status });
    }
    console.info('[Batch 2 Scenario 3]', JSON.stringify(results));
  });

  it('Scenario 4: discontinued reactivation reuses record, preserves recurrence metadata, and rolls back failed writes cleanly', async () => {
    const [clientA] = adminClients;

    const cli = (
      await clientA.post('/api/v1/clients', {
        clientCode: `CLI_${runTag}_RB`,
        legalName: 'Rollback & Reactivate Client',
        entityType: 'PRIVATE_LIMITED',
      })
    ).body.data.client;
    const svc = (
      await clientA.post('/api/v1/services', {
        code: `SVC_${runTag}_RB`,
        name: 'Rollback & Reactivate Service',
        category: 'AUDIT',
        defaultFrequency: 'ANNUAL',
      })
    ).body.data.service;
    createdClientIds.push(cli.id);
    createdServiceIds.push(svc.id);

    const enr = (
      await clientA.post(`/api/v1/clients/${cli.id}/services`, {
        serviceId: svc.id,
        startDate: '2026-01-01',
      })
    ).body.data.enrollment;
    createdClientServiceIds.push(enr.id);

    // Seed lastGeneratedPeriodKey & lastRunAt directly in MySQL to verify edit/reactivation preservation
    await prisma.recurrenceRule.update({
      where: { clientServiceId: enr.id },
      data: { lastGeneratedPeriodKey: 'FY2025-26', lastRunAt: new Date('2026-04-01T01:00:00.000Z') },
    });

    // Discontinue then reactivate same canonical record
    const disc = await clientA.patch(`/api/v1/client-services/${enr.id}/status`, {
      status: 'DISCONTINUED',
      endDate: '2026-10-31',
    });
    expect(disc.status).toBe(200);

    const react = await clientA.patch(`/api/v1/client-services/${enr.id}/status`, {
      status: 'ACTIVE',
      resumeRecurrence: true,
    });
    expect(react.status).toBe(200);
    expect(react.body.data.enrollment.id).toBe(enr.id);
    expect(react.body.data.enrollment.endDate).toBeNull();
    expect(react.body.data.enrollment.recurrenceRule.lastGeneratedPeriodKey).toBe('FY2025-26');

    const auditCountBefore = await prisma.auditLog.count();

    // Inject P2034 right before commit inside updateClientService -> rolls back notes & recurrence update completely
    const p2034 = new Error('Simulated InnoDB write conflict');
    p2034.code = 'P2034';
    injectAuditFailureOnce = p2034;

    const failedEdit = await clientA.patch(`/api/v1/client-services/${enr.id}`, {
      notes: 'MUST ROLL BACK',
      recurrence: {
        frequency: 'MONTHLY',
        generationDayOfMonth: 15,
        internalDueDayOffset: 5,
        statutoryDueDayOffset: 10,
        isActive: true,
      },
    });
    expect(failedEdit.status).toBe(409);
    expect(failedEdit.body.error.code).toBe('CONCURRENT_ENROLLMENT_CONFLICT');

    const afterRollback = await prisma.clientService.findUnique({
      where: { id: enr.id },
      include: { recurrenceRule: true },
    });
    expect(afterRollback.notes).toBeNull();
    expect(afterRollback.recurrenceRule.frequency).toBe('ANNUAL');
    expect(afterRollback.recurrenceRule.lastGeneratedPeriodKey).toBe('FY2025-26');
    expect(await prisma.auditLog.count()).toBe(auditCountBefore);
  });
});
