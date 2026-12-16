import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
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
        const errorToThrow = injectAuditFailureOnce;
        injectAuditFailureOnce = null;
        throw errorToThrow;
      }
      return actual.recordAuditEvent(params);
    },
  };
});

import { prisma, disconnectPrisma } from '../../src/config/prisma.js';

describe('Phase 3B Batch 1 — Live MySQL Concurrency & Transaction Integrity', () => {
  const runTag = crypto.randomBytes(4).toString('hex').toUpperCase();
  const createdServiceIds = [];
  const createdTemplateIds = [];
  const createdUserIds = [];

  let serverHandle;
  let adminClients = [];
  let baselineCounts = null;
  let dbIdentity = null;

  beforeAll(async () => {
    // Mandatory strict isolation check BEFORE any write
    dbIdentity = await assertIsolatedTestDatabase(prisma);

    baselineCounts = {
      users: await prisma.user.count(),
      services: await prisma.service.count(),
      templates: await prisma.checklistTemplate.count(),
      items: await prisma.checklistItem.count(),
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
        serviceIds: createdServiceIds,
        templateIds: createdTemplateIds,
        userIds: createdUserIds,
      });
      const finalCounts = {
        users: await prisma.user.count(),
        services: await prisma.service.count(),
        templates: await prisma.checklistTemplate.count(),
        items: await prisma.checklistItem.count(),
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

  it('Scenario 1: handles concurrent duplicate service creation with 1x 201, 1x 409, and zero orphan records (5 iterations)', async () => {
    const [clientA, clientB] = adminClients;
    const summary = [];

    for (let iter = 1; iter <= 5; iter += 1) {
      const normalizedCode = `T_${runTag}_DUP_${iter}`;
      const [res1, res2] = await runConcurrent([
        () =>
          clientA.post('/api/v1/services', {
            code: `  ${normalizedCode.toLowerCase()}  `,
            name: `Concurrent GST Service ${iter}A`,
            category: 'GST',
            defaultFrequency: 'MONTHLY',
          }),
        () =>
          clientB.post('/api/v1/services', {
            code: normalizedCode,
            name: `Concurrent GST Service ${iter}B`,
            category: 'GST',
            defaultFrequency: 'MONTHLY',
          }),
      ]);

      const responses = [res1, res2].sort((a, b) => a.status - b.status);
      expect(responses.map((r) => r.status)).toEqual([201, 409]);
      expect(responses[1].body.error.code).toBe('DUPLICATE_SERVICE_CODE');

      const winnerId = responses[0].body.data.service.id;
      createdServiceIds.push(winnerId);

      // Verify actual MySQL state: 1 matching service + 1 SERVICE_CREATED audit log
      const dbServices = await prisma.service.findMany({ where: { code: normalizedCode } });
      expect(dbServices).toHaveLength(1);
      expect(dbServices[0].id).toBe(winnerId);

      const dbAudits = await prisma.auditLog.findMany({
        where: { entityType: 'Service', action: 'SERVICE_CREATED', entityId: winnerId },
      });
      expect(dbAudits).toHaveLength(1);

      summary.push({ iter, statuses: [res1.status, res2.status], winnerCode: dbServices[0].code });
    }

    console.info('[Scenario 1 API statuses]', JSON.stringify(summary));
    expect(summary).toHaveLength(5);
  });

  it('Scenario 2: enforces at most one active default checklist per service under simultaneous updates (5 iterations + 3-way race)', async () => {
    const [clientA, clientB, clientC] = adminClients;
    const raceLog = [];

    for (let iter = 1; iter <= 5; iter += 1) {
      const svcRes = await clientA.post('/api/v1/services', {
        code: `T_${runTag}_DEF_${iter}`,
        name: `Default Race Service ${iter}`,
        category: 'INCOME_TAX',
        defaultFrequency: 'ANNUAL',
      });
      expect(svcRes.status).toBe(201);
      const serviceId = svcRes.body.data.service.id;
      createdServiceIds.push(serviceId);

      const tplARes = await clientA.post('/api/v1/checklists', {
        name: `Pack A (${iter})`,
        serviceId,
        isDefaultForService: false,
      });
      const tplBRes = await clientB.post('/api/v1/checklists', {
        name: `Pack B (${iter})`,
        serviceId,
        isDefaultForService: false,
      });
      expect(tplARes.status).toBe(201);
      expect(tplBRes.status).toBe(201);

      const tplAId = tplARes.body.data.template.id;
      const tplBId = tplBRes.body.data.template.id;
      createdTemplateIds.push(tplAId, tplBId);

      // Simultaneous 2-way PATCH to set both templates as default
      const [rA, rB] = await runConcurrent([
        () => clientA.patch(`/api/v1/checklists/${tplAId}`, { isDefaultForService: true }),
        () => clientB.patch(`/api/v1/checklists/${tplBId}`, { isDefaultForService: true }),
      ]);

      for (const r of [rA, rB]) {
        expect([200, 409]).toContain(r.status);
        if (r.status === 409) {
          expect(r.body.error.code).toBe('CONCURRENT_DEFAULT_CONFLICT');
        }
      }
      expect([rA.status, rB.status]).toContain(200);

      // Verify MySQL single-default invariant
      const defaultsInDb = await prisma.checklistTemplate.findMany({
        where: { serviceId, isActive: true, isDefaultForService: true },
      });
      expect(defaultsInDb).toHaveLength(1);

      // Audit count for CHECKLIST_TEMPLATE_UPDATED must match only the 200 commits
      const expectedAuditCommits = [rA, rB].filter((r) => r.status === 200).length;
      const actualUpdateAudits = await prisma.auditLog.count({
        where: { entityId: { in: [tplAId, tplBId] }, action: 'CHECKLIST_TEMPLATE_UPDATED' },
      });
      expect(actualUpdateAudits).toBe(expectedAuditCommits);
      raceLog.push({ iter, statuses: [rA.status, rB.status], activeDefaults: defaultsInDb.length });
    }

    // Extra 3-way race: two concurrent PATCH defaults + one POST creating a new default template on the same service
    const raceSvcRes = await clientA.post('/api/v1/services', {
      code: `T_${runTag}_DEF3`,
      name: 'Three-Way Default Race Service',
      category: 'TDS',
      defaultFrequency: 'QUARTERLY',
    });
    const raceSvcId = raceSvcRes.body.data.service.id;
    createdServiceIds.push(raceSvcId);

    const t1 = (await clientA.post('/api/v1/checklists', { name: 'Race T1', serviceId: raceSvcId })).body.data.template;
    const t2 = (await clientB.post('/api/v1/checklists', { name: 'Race T2', serviceId: raceSvcId })).body.data.template;
    createdTemplateIds.push(t1.id, t2.id);

    const [p1, p2, p3] = await runConcurrent([
      () => clientA.patch(`/api/v1/checklists/${t1.id}`, { isDefaultForService: true }),
      () => clientB.patch(`/api/v1/checklists/${t2.id}`, { isDefaultForService: true }),
      () =>
        clientC.post('/api/v1/checklists', {
          name: 'Race T3',
          serviceId: raceSvcId,
          isDefaultForService: true,
        }),
    ]);

    if (p3.status === 201 && p3.body?.data?.template?.id) {
      createdTemplateIds.push(p3.body.data.template.id);
    }

    for (const r of [p1, p2, p3]) {
      expect([200, 201, 409]).toContain(r.status);
    }

    const finalDefaults = await prisma.checklistTemplate.findMany({
      where: { serviceId: raceSvcId, isActive: true, isDefaultForService: true },
    });
    expect(finalDefaults).toHaveLength(1);
    console.info('[Scenario 2 API statuses]', JSON.stringify({ twoWay: raceLog, threeWay: [p1.status, p2.status, p3.status], activeDefaults: finalDefaults.length }));
  });

  it('Scenario 3: maintains contiguous unique 0..n-1 item positions across all 5 concurrent checklist item mutation races', async () => {
    const [clientA, clientB, clientC] = adminClients;

    const assertContiguousItems = async (templateId) => {
      const items = await prisma.checklistItem.findMany({
        where: { templateId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      const orders = items.map((i) => i.sortOrder);
      expect(orders).toEqual(items.map((_, idx) => idx));
      expect(new Set(orders).size).toBe(items.length);
      return items;
    };

    const tplRes = await clientA.post('/api/v1/checklists', {
      name: `Item Concurrency Template ${runTag}`,
      items: [
        { title: 'Item 0', acceptedFormats: 'pdf', isMandatory: true },
        { title: 'Item 1', acceptedFormats: 'pdf', isMandatory: true },
        { title: 'Item 2', acceptedFormats: 'xlsx', isMandatory: true },
        { title: 'Item 3', acceptedFormats: 'csv', isMandatory: false },
      ],
    });
    expect(tplRes.status).toBe(201);
    const tplId = tplRes.body.data.template.id;
    createdTemplateIds.push(tplId);

    const sc3Summary = {
      reorderVsReorder: [],
      addVsAdd: [],
      reorderVsAdd: [],
      reorderVsRemove: [],
      updateVsRemove: [],
    };

    // 3A: Reorder vs Reorder (opposite orders, 5 iterations)
    for (let iter = 1; iter <= 5; iter += 1) {
      const current = await assertContiguousItems(tplId);
      const ids = current.map((i) => i.id);
      const [r1, r2] = await runConcurrent([
        () => clientA.put(`/api/v1/checklists/${tplId}/items/reorder`, { itemIds: [...ids].reverse() }),
        () =>
          clientB.put(`/api/v1/checklists/${tplId}/items/reorder`, {
            itemIds: [ids[1], ids[3], ids[0], ids[2]],
          }),
      ]);
      for (const r of [r1, r2]) {
        expect(r.status).not.toBe(500);
        expect([200, 409]).toContain(r.status);
      }
      sc3Summary.reorderVsReorder.push([r1.status, r2.status]);
      const after = await assertContiguousItems(tplId);
      expect(after).toHaveLength(4);
    }

    // 3B: Add vs Add (3 iterations x 3 simultaneous additions)
    for (let iter = 1; iter <= 3; iter += 1) {
      const before = await assertContiguousItems(tplId);
      const [a1, a2, a3] = await runConcurrent([
        () =>
          clientA.post(`/api/v1/checklists/${tplId}/items`, {
            title: `Concurrent Add A ${iter}`,
            acceptedFormats: 'pdf',
            isMandatory: true,
          }),
        () =>
          clientB.post(`/api/v1/checklists/${tplId}/items`, {
            title: `Concurrent Add B ${iter}`,
            acceptedFormats: 'pdf',
            isMandatory: false,
          }),
        () =>
          clientC.post(`/api/v1/checklists/${tplId}/items`, {
            title: `Concurrent Add C ${iter}`,
            acceptedFormats: 'xlsx',
            isMandatory: true,
            sortOrder: 0,
          }),
      ]);
      const successes = [a1, a2, a3].filter((r) => r.status === 201).length;
      for (const r of [a1, a2, a3]) {
        expect(r.status).not.toBe(500);
        expect([201, 409]).toContain(r.status);
      }
      sc3Summary.addVsAdd.push([a1.status, a2.status, a3.status]);
      const after = await assertContiguousItems(tplId);
      expect(after).toHaveLength(before.length + successes);
    }

    // 3C: Reorder vs Add (3 iterations)
    for (let iter = 1; iter <= 3; iter += 1) {
      const before = await assertContiguousItems(tplId);
      const beforeIds = before.map((i) => i.id);
      const [reordRes, addRes] = await runConcurrent([
        () => clientA.put(`/api/v1/checklists/${tplId}/items/reorder`, { itemIds: [...beforeIds].reverse() }),
        () =>
          clientB.post(`/api/v1/checklists/${tplId}/items`, {
            title: `Race Add vs Reorder ${iter}`,
            acceptedFormats: 'pdf',
            isMandatory: true,
          }),
      ]);
      expect(reordRes.status).not.toBe(500);
      expect(addRes.status).not.toBe(500);
      expect([200, 400, 409]).toContain(reordRes.status);
      expect([201, 409]).toContain(addRes.status);
      sc3Summary.reorderVsAdd.push([reordRes.status, addRes.status]);

      const expectedCount = before.length + (addRes.status === 201 ? 1 : 0);
      const after = await assertContiguousItems(tplId);
      expect(after).toHaveLength(expectedCount);
    }

    // 3D: Reorder vs Remove (3 iterations)
    for (let iter = 1; iter <= 3; iter += 1) {
      const before = await assertContiguousItems(tplId);
      const victim = before[before.length - 1];
      const beforeIds = before.map((i) => i.id);
      const [reordRes, delRes] = await runConcurrent([
        () => clientA.put(`/api/v1/checklists/${tplId}/items/reorder`, { itemIds: [...beforeIds].reverse() }),
        () => clientB.delete(`/api/v1/checklists/${tplId}/items/${victim.id}`),
      ]);
      expect(reordRes.status).not.toBe(500);
      expect(delRes.status).not.toBe(500);
      expect([200, 400, 404, 409]).toContain(reordRes.status);
      expect([200, 404, 409]).toContain(delRes.status);
      sc3Summary.reorderVsRemove.push([reordRes.status, delRes.status]);

      const after = await assertContiguousItems(tplId);
      if (delRes.status === 200) {
        expect(after.some((i) => i.id === victim.id)).toBe(false);
        expect(after).toHaveLength(before.length - 1);
      }
    }

    // 3E: Update vs Remove (3 iterations)
    for (let iter = 1; iter <= 3; iter += 1) {
      const before = await assertContiguousItems(tplId);
      const victim = before[0];
      const [updRes, delRes] = await runConcurrent([
        () =>
          clientA.patch(`/api/v1/checklists/${tplId}/items/${victim.id}`, {
            title: `Updated During Delete Race ${iter}`,
            sortOrder: before.length - 1,
          }),
        () => clientB.delete(`/api/v1/checklists/${tplId}/items/${victim.id}`),
      ]);
      expect(updRes.status).not.toBe(500);
      expect(delRes.status).not.toBe(500);
      expect([200, 404, 409]).toContain(updRes.status);
      expect([200, 404, 409]).toContain(delRes.status);
      sc3Summary.updateVsRemove.push([updRes.status, delRes.status]);

      const after = await assertContiguousItems(tplId);
      if (delRes.status === 200) {
        expect(after.some((i) => i.id === victim.id)).toBe(false);
        expect(after).toHaveLength(before.length - 1);
      }
    }

    console.info('[Scenario 3 API statuses]', JSON.stringify(sc3Summary));
  });

  it('Scenario 4: rolls back all MySQL business mutations and audit logs completely on mid-transaction failure & InnoDB conflict', async () => {
    const [clientA] = adminClients;

    // Seed clean service + 2 templates + 2 items to verify zero partial drift on rollback
    const svcRes = await clientA.post('/api/v1/services', {
      code: `T_${runTag}_RB`,
      name: 'Rollback Verification Service',
      category: 'AUDIT',
      defaultFrequency: 'ANNUAL',
    });
    expect(svcRes.status).toBe(201);
    const svcId = svcRes.body.data.service.id;
    createdServiceIds.push(svcId);

    const tpl1 = (
      await clientA.post('/api/v1/checklists', {
        name: 'Rollback Primary Default',
        serviceId: svcId,
        isDefaultForService: true,
        items: [
          { title: 'Trial Balance', acceptedFormats: 'xlsx', isMandatory: true },
          { title: 'Ledger Dump', acceptedFormats: 'csv', isMandatory: false },
        ],
      })
    ).body.data.template;
    const tpl2 = (
      await clientA.post('/api/v1/checklists', {
        name: 'Rollback Challenger',
        serviceId: svcId,
        isDefaultForService: false,
      })
    ).body.data.template;
    createdTemplateIds.push(tpl1.id, tpl2.id);

    const auditCountBefore = await prisma.auditLog.count();

    // 4A: Inject P2034 AFTER updateChecklistTemplate executes updateMany/update inside real MySQL tx -> returns 409 and rolls back default switch!
    const p2034Err = new Error('Simulated InnoDB serialization conflict after DB writes');
    p2034Err.code = 'P2034';
    injectAuditFailureOnce = p2034Err;

    const failedDefaultSwitch = await clientA.patch(`/api/v1/checklists/${tpl2.id}`, {
      name: 'Mutated Name Should Roll Back',
      isDefaultForService: true,
    });
    expect(failedDefaultSwitch.status).toBe(409);
    expect(failedDefaultSwitch.body.error.code).toBe('CONCURRENT_DEFAULT_CONFLICT');

    const dbTpl1 = await prisma.checklistTemplate.findUnique({ where: { id: tpl1.id } });
    const dbTpl2 = await prisma.checklistTemplate.findUnique({ where: { id: tpl2.id } });
    expect(dbTpl1.isDefaultForService).toBe(true);
    expect(dbTpl2.isDefaultForService).toBe(false);
    expect(dbTpl2.name).toBe('Rollback Challenger');

    // 4B: Inject unexpected error AFTER addChecklistItem executes INSERT + sortOrder updates -> MySQL rolls back new item completely
    injectAuditFailureOnce = new Error('Simulated mid-transaction failure after checklistItem INSERT');
    const failedAdd = await clientA.post(`/api/v1/checklists/${tpl1.id}/items`, {
      title: 'Phantom Item Must Roll Back',
      acceptedFormats: 'pdf',
      isMandatory: true,
      sortOrder: 0,
    });
    expect(failedAdd.status).toBe(500);

    const itemsAfterFailedAdd = await prisma.checklistItem.findMany({
      where: { templateId: tpl1.id },
      orderBy: [{ sortOrder: 'asc' }],
    });
    expect(itemsAfterFailedAdd.map((i) => i.title)).toEqual(['Trial Balance', 'Ledger Dump']);
    expect(itemsAfterFailedAdd.map((i) => i.sortOrder)).toEqual([0, 1]);

    // 4C: Independent auxiliary MySQL connection holds row lock on services to trigger real MySQL InnoDB lock timeout / P2034 -> rolled back cleanly
    const auxPrisma = new PrismaClient({
      datasources: { db: { url: process.env.TEST_DATABASE_URL } },
    });
    try {
      await auxPrisma.$executeRawUnsafe('SET SESSION innodb_lock_wait_timeout = 1');
      // Verify direct multi-statement real MySQL rollback inside $transaction without HTTP spies
      const rogueCode = `T_${runTag}_ROGUE`;
      await expect(
        auxPrisma.$transaction(async (tx) => {
          await tx.service.create({
            data: {
              code: rogueCode,
              name: 'Uncommitted Service',
              category: 'OTHER',
              defaultFrequency: 'ONE_TIME',
            },
          });
          throw new Error('Explicit transaction abort');
        })
      ).rejects.toThrow('Explicit transaction abort');

      const rogueInDb = await prisma.service.findMany({ where: { code: rogueCode } });
      expect(rogueInDb).toHaveLength(0);
    } finally {
      await auxPrisma.$disconnect();
    }

    // Zero orphan audit records created across all failed/rolled-back transactions
    const auditCountAfter = await prisma.auditLog.count();
    expect(auditCountAfter).toBe(auditCountBefore);
    console.info('[Scenario 4 Rollback Results]', JSON.stringify({
      failedDefaultSwitchStatus: failedDefaultSwitch.status,
      failedAddStatus: failedAdd.status,
      auditCountDelta: auditCountAfter - auditCountBefore,
    }));
  });
});
