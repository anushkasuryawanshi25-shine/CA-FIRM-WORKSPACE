import { describe, expect, it } from 'vitest';
import {
  createTaskSchema,
  listTasksSchema,
  parseUtcDateString,
  transitionTaskSchema,
  updateTaskSchema,
} from '../../src/modules/tasks/tasks.validation.js';
import {
  computeAvailableTaskTransitions,
  resolveTaskTransitionRule,
  validateAndPrepareTaskTransition,
} from '../../src/modules/tasks/tasks.transitions.js';

const CLIENT_UUID = '11111111-1111-4111-8111-111111111111';
const FILING_UUID = '22222222-2222-4222-8222-222222222222';
const STAFF_UUID = '33333333-3333-4333-8333-333333333333';
const ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STAFF_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER_STAFF_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('Phase 3B Batch 4 — Tasks Validation & State Machine Unit Tests', () => {
  it('validates canonical UTC dueDate strings and rejects invalid calendar dates', () => {
    const valid = parseUtcDateString('2026-12-31');
    expect(valid).toBeInstanceOf(Date);
    expect(valid.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(parseUtcDateString('2026-02-30')).toBeNull();
    expect(parseUtcDateString('31-12-2026')).toBeNull();
  });

  it('requires filingId or clientId on create and rejects direct status on create/patch', () => {
    const missingTarget = createTaskSchema.body.safeParse({
      title: 'Missing client/filing target',
    });
    expect(missingTarget.success).toBe(false);

    const standalone = createTaskSchema.body.safeParse({
      clientId: CLIENT_UUID,
      title: 'Prepare KYC working file',
      priority: 'HIGH',
      dueDate: '2026-12-31',
    });
    expect(standalone.success).toBe(true);
    expect(standalone.data.dueDate.toISOString()).toBe('2026-12-31T00:00:00.000Z');

    const directStatusOnCreate = createTaskSchema.body.safeParse({
      clientId: CLIENT_UUID,
      title: 'Direct status test',
      status: 'DONE',
    });
    expect(directStatusOnCreate.success).toBe(false);

    const directStatusOnPatch = updateTaskSchema.body.safeParse({
      expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
      title: 'Updated title',
      status: 'DONE',
    });
    expect(directStatusOnPatch.success).toBe(false);

    const emptyPatch = updateTaskSchema.body.safeParse({
      expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
    });
    expect(emptyPatch.success).toBe(false);

    const listQuery = listTasksSchema.query.safeParse({
      scope: 'MY_TASKS',
      taskType: 'STANDALONE',
      dueBucket: 'OVERDUE',
    });
    expect(listQuery.success).toBe(true);
  });

  it('blocks ordinary BLOCKED -> DONE transitions while allowing ADMIN cleanup under COMPLETED parent filing', () => {
    const ordinaryBlockedToDone = resolveTaskTransitionRule({
      fromStatus: 'BLOCKED',
      toStatus: 'DONE',
      clientStatus: 'ACTIVE',
      filingStatus: 'IN_PREPARATION',
      actorRole: 'ADMIN',
    });
    expect(ordinaryBlockedToDone.error).toBeDefined();
    expect(ordinaryBlockedToDone.error.code).toBe('INVALID_TASK_TRANSITION');

    const cancelledFilingBlockedToDone = resolveTaskTransitionRule({
      fromStatus: 'BLOCKED',
      toStatus: 'DONE',
      clientStatus: 'ACTIVE',
      filingStatus: 'CANCELLED',
      actorRole: 'ADMIN',
    });
    expect(cancelledFilingBlockedToDone.error).toBeDefined();
    expect(cancelledFilingBlockedToDone.error.code).toBe('PARENT_FILING_CANCELLED');

    const completedFilingBlockedToDone = resolveTaskTransitionRule({
      fromStatus: 'BLOCKED',
      toStatus: 'DONE',
      clientStatus: 'ACTIVE',
      filingStatus: 'COMPLETED',
      actorRole: 'ADMIN',
    });
    expect(completedFilingBlockedToDone.error).toBeUndefined();
    expect(completedFilingBlockedToDone.rule.actionType).toBe('CLEANUP_COMPLETE_TASK');
    expect(completedFilingBlockedToDone.rule.reasonRequired).toBe(true);
    expect(completedFilingBlockedToDone.rule.setsCompletedAt).toBe(true);
  });

  it('enforces creator + current assignee rule for STAFF task cancellation and ADMIN-only reopen', () => {
    const baseTask = {
      id: '44444444-4444-4444-8444-444444444444',
      clientId: CLIENT_UUID,
      filingId: FILING_UUID,
      status: 'IN_PROGRESS',
      createdById: ADMIN_USER_ID,
      assignedToId: STAFF_UUID,
    };

    // Staff assigned to Admin-created task cannot cancel
    expect(() =>
      validateAndPrepareTaskTransition({
        existing: baseTask,
        client: { status: 'ACTIVE' },
        filing: { status: 'IN_PREPARATION' },
        actor: { id: STAFF_USER_ID, role: 'STAFF' },
        actorStaffProfile: { id: STAFF_UUID },
        payload: { toStatus: 'CANCELLED', reason: 'Trying to cancel admin task' },
      })
    ).toThrow(/both its creator and current responsible assignee/i);

    // Staff who is BOTH creator and current assignee can cancel under active operational filing
    const staffCreatedTask = { ...baseTask, createdById: STAFF_USER_ID };
    const prepared = validateAndPrepareTaskTransition({
      existing: staffCreatedTask,
      client: { status: 'ACTIVE' },
      filing: { status: 'IN_PREPARATION' },
      actor: { id: STAFF_USER_ID, role: 'STAFF' },
      actorStaffProfile: { id: STAFF_UUID },
      payload: { toStatus: 'CANCELLED', reason: 'Duplicate working task' },
    });
    expect(prepared.updateData.status).toBe('CANCELLED');
    expect(prepared.rule.actionType).toBe('CANCEL_TASK');

    // Reopen CANCELLED -> TODO is ADMIN-only
    const cancelledTask = { ...staffCreatedTask, status: 'CANCELLED' };
    expect(() =>
      validateAndPrepareTaskTransition({
        existing: cancelledTask,
        client: { status: 'ACTIVE' },
        filing: { status: 'IN_PREPARATION' },
        actor: { id: STAFF_USER_ID, role: 'STAFF' },
        actorStaffProfile: { id: STAFF_UUID },
        payload: { toStatus: 'TODO', reason: 'Staff attempt reopen' },
      })
    ).toThrow(/Only ADMIN users/i);

    const adminActionsOnCompletedParent = computeAvailableTaskTransitions({
      task: { ...baseTask, status: 'BLOCKED' },
      actorUserId: ADMIN_USER_ID,
      actorRole: 'ADMIN',
      clientStatus: 'ACTIVE',
      filingStatus: 'COMPLETED',
    });
    expect(adminActionsOnCompletedParent.map((a) => a.toStatus)).toEqual(['DONE', 'CANCELLED']);
    expect(adminActionsOnCompletedParent.every((a) => a.isCleanup && a.reasonRequired)).toBe(true);
  });

  it('rejects INACTIVE client normal progress and allows ADMIN cleanup cancellation only', () => {
    const openTask = {
      id: '44444444-4444-4444-8444-444444444444',
      clientId: CLIENT_UUID,
      filingId: null,
      status: 'TODO',
      createdById: ADMIN_USER_ID,
      assignedToId: STAFF_UUID,
    };

    const inactiveComplete = resolveTaskTransitionRule({
      fromStatus: 'TODO',
      toStatus: 'DONE',
      clientStatus: 'INACTIVE',
      filingStatus: null,
      actorRole: 'ADMIN',
    });
    expect(inactiveComplete.error).toBeDefined();
    expect(inactiveComplete.error.code).toBe('CLIENT_INACTIVE');

    const adminActions = computeAvailableTaskTransitions({
      task: openTask,
      actorUserId: ADMIN_USER_ID,
      actorRole: 'ADMIN',
      clientStatus: 'INACTIVE',
    });
    expect(adminActions.map((a) => a.toStatus)).toEqual(['CANCELLED']);

    const staffActions = computeAvailableTaskTransitions({
      task: openTask,
      actorUserId: OTHER_STAFF_USER_ID,
      actorRole: 'STAFF',
      actorStaffProfileId: STAFF_UUID,
      actorHasActiveAssignment: true,
      clientStatus: 'INACTIVE',
    });
    expect(staffActions).toEqual([]);

    expect(
      transitionTaskSchema.body.safeParse({
        expectedCurrentStatus: 'TODO',
        expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
        toStatus: 'BLOCKED',
        reason: 'Waiting for statement',
      }).success
    ).toBe(true);
  });
});
