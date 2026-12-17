import { describe, expect, it } from 'vitest';
import {
  STATIC_TRANSITION_MATRIX,
  computeAvailableTransitions,
  resolveTransitionRule,
  validateAndPrepareTransition,
} from '../../src/modules/filings/filings.transitions.js';
import { transitionFilingSchema } from '../../src/modules/filings/filings.validation.js';
import { FILING_STATUSES } from '../../src/modules/filings/filings.validation.js';

function makeFiling(overrides = {}) {
  return {
    id: 'fil-1',
    clientId: 'cli-1',
    serviceId: 'svc-1',
    clientServiceId: 'cs-1',
    checklistTemplateId: 'tpl-1',
    assignedStaffId: 'sp-1',
    reviewerAdminId: null,
    filingPeriodKey: '2026-11',
    status: 'CREATED',
    previousActiveStatus: null,
    filedAt: null,
    completedAt: null,
    cancelledAt: null,
    client: { id: 'cli-1', status: 'ACTIVE' },
    ...overrides,
  };
}

const adminActor = { id: 'adm-1', role: 'ADMIN', status: 'ACTIVE' };
const adminActor2 = { id: 'adm-2', role: 'ADMIN', status: 'ACTIVE' };
const staffActor = { id: 'stf-1', role: 'STAFF', status: 'ACTIVE' };
const staffProfile = { id: 'sp-1', userId: 'stf-1' };
const otherStaffProfile = { id: 'sp-2', userId: 'stf-2' };

describe('Phase 3B Batch 3 Part 4 — Filing State Machine Unit Tests', () => {
  it('enforces the complete 11-status transition matrix, blocks same-status and COMPLETED terminal exits', () => {
    const expectedEdges = {
      CREATED: ['AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'ON_HOLD', 'CANCELLED'],
      AWAITING_DOCUMENTS: ['READY_FOR_PREPARATION', 'ON_HOLD', 'CANCELLED'],
      READY_FOR_PREPARATION: ['IN_PREPARATION', 'AWAITING_DOCUMENTS', 'ON_HOLD', 'CANCELLED'],
      IN_PREPARATION: ['UNDER_CA_REVIEW', 'AWAITING_DOCUMENTS', 'ON_HOLD', 'CANCELLED'],
      UNDER_CA_REVIEW: ['READY_TO_FILE', 'CORRECTION_REQUIRED', 'ON_HOLD', 'CANCELLED'],
      CORRECTION_REQUIRED: ['IN_PREPARATION', 'AWAITING_DOCUMENTS', 'ON_HOLD', 'CANCELLED'],
      READY_TO_FILE: ['FILED', 'CORRECTION_REQUIRED', 'ON_HOLD', 'CANCELLED'],
      FILED: ['COMPLETED'],
      CANCELLED: ['CREATED'],
      COMPLETED: [],
    };

    for (const fromStatus of FILING_STATUSES) {
      if (fromStatus === 'ON_HOLD') continue;

      // Same-status always blocked (or TERMINAL for COMPLETED)
      const sameRes = resolveTransitionRule({ fromStatus, toStatus: fromStatus, previousActiveStatus: null });
      expect(sameRes.error).toBeDefined();
      expect(sameRes.error.statusCode).toBe(409);

      const allowed = new Set(expectedEdges[fromStatus]);
      for (const toStatus of FILING_STATUSES) {
        if (toStatus === fromStatus) continue;
        const res = resolveTransitionRule({ fromStatus, toStatus, previousActiveStatus: null });
        if (allowed.has(toStatus)) {
          expect(res.error).toBeUndefined();
          expect(res.rule).toBeDefined();
        } else {
          expect(res.error).toBeDefined();
          expect(res.error.statusCode).toBe(409);
        }
      }
    }

    // Also confirm FILED -> CORRECTION_REQUIRED is explicitly disallowed
    const filedToCorr = resolveTransitionRule({ fromStatus: 'FILED', toStatus: 'CORRECTION_REQUIRED', previousActiveStatus: null });
    expect(filedToCorr.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(STATIC_TRANSITION_MATRIX.COMPLETED).toEqual({});
  });

  it('validates role & responsibility permissions, manual confirmations, and rejects inapplicable fields', () => {
    // STAFF responsibility check blocks non-responsible staff
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'CREATED', assignedStaffId: 'sp-1' }),
        actor: { id: 'stf-2', role: 'STAFF', status: 'ACTIVE' },
        actorStaffProfile: otherStaffProfile,
        payload: { toStatus: 'AWAITING_DOCUMENTS' },
      })
    ).toThrow(/responsible assigned staff member/i);

    // STAFF cannot cancel, approve, mark filed, complete, or reopen
    for (const [fromStatus, toStatus, extra] of [
      ['CREATED', 'CANCELLED', { reason: 'Cancel' }],
      ['UNDER_CA_REVIEW', 'READY_TO_FILE', {}],
      ['UNDER_CA_REVIEW', 'CORRECTION_REQUIRED', { reason: 'Mismatch' }],
      ['READY_TO_FILE', 'FILED', { confirmExternalSubmission: true, reason: 'Filed' }],
      ['FILED', 'COMPLETED', { confirmFilingWorkComplete: true, reason: 'Done' }],
      ['CANCELLED', 'CREATED', { reason: 'Reopen' }],
    ]) {
      expect(() =>
        validateAndPrepareTransition({
          existing: makeFiling({ status: fromStatus, filedAt: new Date('2026-12-01T00:00:00.000Z') }),
          actor: staffActor,
          actorStaffProfile: staffProfile,
          payload: { toStatus, ...extra },
        })
      ).toThrow(/Only ADMIN users/i);
    }

    // Confirmations required as strict true; inapplicable confirmation or filedAt rejected
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'AWAITING_DOCUMENTS' }),
        actor: adminActor,
        payload: { toStatus: 'READY_FOR_PREPARATION', confirmDocumentReadiness: false, reason: 'Ready' },
      })
    ).toThrow(/must be explicitly confirmed as true/i);

    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'CREATED' }),
        actor: adminActor,
        payload: { toStatus: 'READY_FOR_PREPARATION', confirmDocumentReadiness: true, reason: 'Bypass docs' },
      })
    ).toThrow(/not applicable/i);

    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'FILED', filedAt: new Date('2026-12-10T00:00:00.000Z') }),
        actor: adminActor,
        payload: {
          toStatus: 'COMPLETED',
          confirmFilingWorkComplete: true,
          filedAt: new Date('2026-12-11T00:00:00.000Z'),
          reason: 'Completed work',
        },
      })
    ).toThrow(/only accepted when transitioning READY_TO_FILE -> FILED/i);
  });

  it('validates hold/resume target exactness, role split, and clears previousActiveStatus', () => {
    const prepFiling = makeFiling({ status: 'IN_PREPARATION' });
    const heldPrep = validateAndPrepareTransition({
      existing: prepFiling,
      actor: staffActor,
      actorStaffProfile: staffProfile,
      payload: { toStatus: 'ON_HOLD', reason: 'Waiting for tally data' },
    });
    expect(heldPrep.updateData.previousActiveStatus).toBe('IN_PREPARATION');

    // Mismatched resume destination rejected
    const onHoldPrep = makeFiling({ status: 'ON_HOLD', previousActiveStatus: 'IN_PREPARATION' });
    expect(() =>
      validateAndPrepareTransition({
        existing: onHoldPrep,
        actor: staffActor,
        actorStaffProfile: staffProfile,
        payload: { toStatus: 'CREATED', reason: 'Wrong target' },
      })
    ).toThrow(/only resume to its previous active status/i);

    // Corrupted/missing previousActiveStatus rejected cleanly
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'ON_HOLD', previousActiveStatus: null }),
        actor: adminActor,
        payload: { toStatus: 'CREATED', reason: 'Missing state' },
      })
    ).toThrow(/previousActiveStatus is missing/i);

    // STAFF can resume IN_PREPARATION, cannot resume UNDER_CA_REVIEW or READY_TO_FILE
    const resumedPrep = validateAndPrepareTransition({
      existing: onHoldPrep,
      actor: staffActor,
      actorStaffProfile: staffProfile,
      payload: { toStatus: 'IN_PREPARATION', reason: 'Data received' },
      assignedStaffCheck: { valid: true },
    });
    expect(resumedPrep.updateData.previousActiveStatus).toBeNull();

    const onHoldReview = makeFiling({ status: 'ON_HOLD', previousActiveStatus: 'UNDER_CA_REVIEW' });
    expect(() =>
      validateAndPrepareTransition({
        existing: onHoldReview,
        actor: staffActor,
        actorStaffProfile: staffProfile,
        payload: { toStatus: 'UNDER_CA_REVIEW', reason: 'Staff resume attempt' },
        assignedStaffCheck: { valid: true },
      })
    ).toThrow(/Only ADMIN users can resume/i);

    const adminResumedReview = validateAndPrepareTransition({
      existing: onHoldReview,
      actor: adminActor,
      payload: { toStatus: 'UNDER_CA_REVIEW', reason: 'Resume CA review' },
      assignedStaffCheck: { valid: true },
    });
    expect(adminResumedReview.updateData.previousActiveStatus).toBeNull();
  });

  it('validates CA reviewer accountability, external filedAt date rules, completion & cancellation side effects', () => {
    // Auto-assigns reviewerAdminId if unset; preserves existing reviewer if another ADMIN approves
    const reviewNoReviewer = validateAndPrepareTransition({
      existing: makeFiling({ status: 'UNDER_CA_REVIEW', reviewerAdminId: null }),
      actor: adminActor,
      payload: { toStatus: 'READY_TO_FILE' },
      assignedStaffCheck: { valid: true },
    });
    expect(reviewNoReviewer.updateData.reviewerAdminId).toBe('adm-1');

    const reviewExistingReviewer = validateAndPrepareTransition({
      existing: makeFiling({ status: 'UNDER_CA_REVIEW', reviewerAdminId: 'adm-1' }),
      actor: adminActor2,
      payload: { toStatus: 'CORRECTION_REQUIRED', reason: 'Reconcile GSTR-2B' },
    });
    expect(reviewExistingReviewer.updateData.reviewerAdminId).toBeUndefined();
    expect(reviewExistingReviewer.historyMetadata.actingReviewerUserId).toBe('adm-2');
    expect(reviewExistingReviewer.historyMetadata.designatedReviewerAdminId).toBe('adm-1');

    // External filedAt defaults to UTC today when omitted and rejects future dates
    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'READY_TO_FILE' }),
        actor: adminActor,
        payload: {
          toStatus: 'FILED',
          confirmExternalSubmission: true,
          filedAt: futureDate,
          reason: 'Future attempt',
        },
      })
    ).toThrow(/cannot be in the future/i);

    const defaultFiled = validateAndPrepareTransition({
      existing: makeFiling({ status: 'READY_TO_FILE' }),
      actor: adminActor,
      payload: {
        toStatus: 'FILED',
        confirmExternalSubmission: true,
        reason: 'Submitted on GST portal',
      },
    });
    expect(defaultFiled.updateData.filedAt).toBeInstanceOf(Date);

    // Schema rejects impossible calendar dates and whitespace-only reasons are sanitized cleanly
    expect(
      transitionFilingSchema.body.safeParse({
        expectedCurrentStatus: 'READY_TO_FILE',
        expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
        toStatus: 'FILED',
        confirmExternalSubmission: true,
        filedAt: '2026-02-30',
        reason: 'Invalid date',
      }).success
    ).toBe(false);

    const parsedWhitespace = transitionFilingSchema.body.parse({
      expectedCurrentStatus: 'CREATED',
      expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
      toStatus: 'ON_HOLD',
      reason: '   ',
    });
    expect(parsedWhitespace.reason).toBeNull();
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'CREATED' }),
        actor: adminActor,
        payload: parsedWhitespace,
      })
    ).toThrow(/meaningful reason is required/i);

    // FILED -> COMPLETED requires existing filedAt and preserves original filedAt
    expect(() =>
      validateAndPrepareTransition({
        existing: makeFiling({ status: 'FILED', filedAt: null }),
        actor: adminActor,
        payload: { toStatus: 'COMPLETED', confirmFilingWorkComplete: true, reason: 'Done' },
      })
    ).toThrow(/valid external filing date/i);

    const completed = validateAndPrepareTransition({
      existing: makeFiling({ status: 'FILED', filedAt: new Date('2026-12-05T00:00:00.000Z') }),
      actor: adminActor,
      payload: { toStatus: 'COMPLETED', confirmFilingWorkComplete: true, reason: 'Archived' },
    });
    expect(completed.updateData.completedAt).toBeInstanceOf(Date);
    expect(completed.updateData.filedAt).toBeUndefined();
  });

  it('computes accurate role-safe availableTransitions matching backend execution rules', () => {
    const filingUnassigned = makeFiling({ status: 'READY_FOR_PREPARATION', assignedStaffId: null });

    // CLIENT never receives availableTransitions
    expect(computeAvailableTransitions({ filing: filingUnassigned, actorRole: 'CLIENT' })).toBeUndefined();

    // ADMIN sees IN_PREPARATION marked blocked until active staff assigned
    const adminActions = computeAvailableTransitions({
      filing: filingUnassigned,
      actorRole: 'ADMIN',
      assignedStaffCheck: { valid: false, status: 409, code: 'ASSIGNED_STAFF_REQUIRED', message: 'Assign staff first' },
    });
    const toPrep = adminActions.find((a) => a.toStatus === 'IN_PREPARATION');
    expect(toPrep.canExecuteNow).toBe(false);
    expect(toPrep.blockedCode).toBe('ASSIGNED_STAFF_REQUIRED');

    // Non-responsible STAFF sees empty transitions
    expect(
      computeAvailableTransitions({
        filing: makeFiling({ status: 'IN_PREPARATION', assignedStaffId: 'sp-1' }),
        actorRole: 'STAFF',
        actorStaffProfileId: 'sp-2',
        actorHasActiveAssignment: true,
      })
    ).toEqual([]);

    // Responsible STAFF in IN_PREPARATION sees UNDER_CA_REVIEW with confirmPreparationComplete, NOT CANCELLED
    const staffActions = computeAvailableTransitions({
      filing: makeFiling({ status: 'IN_PREPARATION', assignedStaffId: 'sp-1' }),
      actorRole: 'STAFF',
      actorStaffProfileId: 'sp-1',
      actorHasActiveAssignment: true,
      assignedStaffCheck: { valid: true },
    });
    expect(staffActions.map((a) => a.toStatus)).toEqual(['UNDER_CA_REVIEW', 'AWAITING_DOCUMENTS', 'ON_HOLD']);
    expect(staffActions[0].requiredConfirmationField).toBe('confirmPreparationComplete');
    expect(staffActions[0].canExecuteNow).toBe(true);
  });
});
