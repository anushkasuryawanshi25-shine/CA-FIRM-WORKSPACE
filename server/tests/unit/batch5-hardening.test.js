import { describe, it, expect, vi } from 'vitest';
import { isTransientMysqlLockError } from '../../src/utils/prismaErrors.js';
import { validateAndPrepareTransition } from '../../src/modules/filings/filings.transitions.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('Phase 3B Batch 5 — Hardening & Reopen Recovery Unit Tests', () => {
  it('identifies only genuine P2034 and MySQL 1213/1205 lock/deadlock errors', () => {
    expect(isTransientMysqlLockError({ code: 'P2034' })).toBe(true);
    expect(
      isTransientMysqlLockError({
        code: 'P2010',
        meta: { code: 1213, message: 'Deadlock found when trying to get lock; try restarting transaction' },
      })
    ).toBe(true);
    expect(
      isTransientMysqlLockError({
        code: 'P2010',
        meta: { message: 'Lock wait timeout exceeded; try restarting transaction (1205)' },
      })
    ).toBe(true);
    expect(
      isTransientMysqlLockError({
        code: 'P2010',
        meta: { code: 1064, message: 'You have an error in your SQL syntax' },
      })
    ).toBe(false);
    expect(isTransientMysqlLockError({ code: 'P2002', meta: { message: 'Unique constraint failed' } })).toBe(false);
    expect(isTransientMysqlLockError(null)).toBe(false);
  });

  it('auto-clears ineligible retained staff and reviewer on ADMIN REOPEN_FILING while preserving eligible ones', () => {
    const cancelledFiling = {
      id: 'fil-1',
      status: 'CANCELLED',
      previousActiveStatus: null,
      filingPeriodKey: '2026-12',
      assignedStaffId: 'sp-old',
      reviewerAdminId: 'adm-old',
      filedAt: null,
    };

    const clearedResult = validateAndPrepareTransition({
      existing: cancelledFiling,
      actor: { id: 'adm-actor', role: 'ADMIN', status: 'ACTIVE' },
      actorStaffProfile: null,
      payload: {
        toStatus: 'CREATED',
        reason: 'Reopening cancelled filing after fixing enrollment',
      },
      reopenCheck: {
        valid: true,
        willClearAssignedStaffId: 'sp-old',
        staffClearReason: 'INVALID_STAFF_ASSIGNMENT',
        willClearReviewerAdminId: 'adm-old',
        reviewerClearReason: 'REVIEWER_INACTIVE',
      },
    });

    expect(clearedResult.updateData.status).toBe('CREATED');
    expect(clearedResult.updateData.cancelledAt).toBeNull();
    expect(clearedResult.updateData.assignedStaffId).toBeNull();
    expect(clearedResult.updateData.reviewerAdminId).toBeNull();
    expect(clearedResult.historyMetadata.clearedAssignedStaffId).toBe('sp-old');
    expect(clearedResult.historyMetadata.staffClearReason).toBe('INVALID_STAFF_ASSIGNMENT');
    expect(clearedResult.historyMetadata.clearedReviewerAdminId).toBe('adm-old');
    expect(clearedResult.historyMetadata.reviewerClearReason).toBe('REVIEWER_INACTIVE');
    expect(clearedResult.auditMetadata.clearedAssignedStaffId).toBe('sp-old');
    expect(clearedResult.auditMetadata.clearedReviewerAdminId).toBe('adm-old');

    const preservedResult = validateAndPrepareTransition({
      existing: cancelledFiling,
      actor: { id: 'adm-actor', role: 'ADMIN', status: 'ACTIVE' },
      actorStaffProfile: null,
      payload: {
        toStatus: 'CREATED',
        reason: 'Reopening cancelled filing with eligible assignees',
      },
      reopenCheck: {
        valid: true,
        willClearAssignedStaffId: null,
        staffClearReason: null,
        willClearReviewerAdminId: null,
        reviewerClearReason: null,
      },
    });

    expect(preservedResult.updateData.assignedStaffId).toBeUndefined();
    expect(preservedResult.updateData.reviewerAdminId).toBeUndefined();
    expect(preservedResult.historyMetadata.clearedAssignedStaffId).toBeUndefined();
    expect(preservedResult.historyMetadata.clearedReviewerAdminId).toBeUndefined();
  });

  it('errorHandler returns 409 TRANSACTION_CONFLICT for genuine lock errors and 500 for non-lock P2010 SQL errors', () => {
    const mockRes = () => {
      const r = { statusCode: null, body: null };
      r.status = (s) => {
        r.statusCode = s;
        return r;
      };
      r.json = (b) => {
        r.body = b;
        return r;
      };
      return r;
    };

    const lockRes = mockRes();
    errorHandler({ code: 'P2010', meta: { code: 1213, message: 'Deadlock' } }, {}, lockRes, vi.fn());
    expect(lockRes.statusCode).toBe(409);
    expect(lockRes.body?.error?.code).toBe('TRANSACTION_CONFLICT');

    const sqlRes = mockRes();
    errorHandler({ code: 'P2010', meta: { code: 1064, message: 'SQL syntax error' } }, {}, sqlRes, vi.fn());
    expect(sqlRes.statusCode).toBe(500);
  });
});
