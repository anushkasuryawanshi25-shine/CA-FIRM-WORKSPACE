import { describe, expect, it } from 'vitest';
import {
  assertNoOverlappingPeriod,
  computeIndianFinancialYear,
  parseAnyCanonicalFilingPeriodKey,
  resolveFilingPeriodForEnrollment,
} from '../../src/modules/filings/filings.period.js';
import { createFilingSchema, updateFilingMetadataSchema } from '../../src/modules/filings/filings.validation.js';
import { formatFilingForActor, formatHistoryEntryForActor } from '../../src/modules/filings/filings.dto.js';

describe('Phase 3B Batch 3 Part 3 — Canonical Filing Period & Validation Unit Tests', () => {
  it('computes Indian Financial Years accurately across April–December and January–March', () => {
    expect(computeIndianFinancialYear(2026, 4)).toBe('FY2026-27');
    expect(computeIndianFinancialYear(2026, 12)).toBe('FY2026-27');
    expect(computeIndianFinancialYear(2027, 1)).toBe('FY2026-27');
    expect(computeIndianFinancialYear(2027, 3)).toBe('FY2026-27');
    expect(computeIndianFinancialYear(2027, 4)).toBe('FY2027-28');
  });

  it('parses canonical MONTHLY, QUARTERLY, ANNUAL, and ONE_TIME period keys and rejects aliases', () => {
    const m = parseAnyCanonicalFilingPeriodKey('2027-02');
    expect(m.frequency).toBe('MONTHLY');
    expect(m.periodLabel).toBe('February 2027');
    expect(m.financialYear).toBe('FY2026-27');
    expect(m.periodStart.toISOString().slice(0, 10)).toBe('2027-02-01');
    expect(m.periodEnd.toISOString().slice(0, 10)).toBe('2027-02-28');

    const q4 = parseAnyCanonicalFilingPeriodKey('FY2026-27-Q4');
    expect(q4.frequency).toBe('QUARTERLY');
    expect(q4.periodLabel).toBe('Q4 FY2026-27 (Jan–Mar 2027)');
    expect(q4.periodStart.toISOString().slice(0, 10)).toBe('2027-01-01');
    expect(q4.periodEnd.toISOString().slice(0, 10)).toBe('2027-03-31');

    const ann = parseAnyCanonicalFilingPeriodKey('FY2026-27');
    expect(ann.frequency).toBe('ANNUAL');
    expect(ann.periodStart.toISOString().slice(0, 10)).toBe('2026-04-01');
    expect(ann.periodEnd.toISOString().slice(0, 10)).toBe('2027-03-31');

    expect(() => parseAnyCanonicalFilingPeriodKey('DEC-2026')).toThrow(/canonical format/i);
    expect(() => parseAnyCanonicalFilingPeriodKey('2026-Q3')).toThrow(/canonical format/i);
    expect(() => parseAnyCanonicalFilingPeriodKey('2026-13')).toThrow(/canonical format/i);
    expect(() => parseAnyCanonicalFilingPeriodKey('FY2026-29-Q1')).toThrow(/consecutively/i);
    expect(() => parseAnyCanonicalFilingPeriodKey('FY2026-27-Q5')).toThrow(/canonical format/i);
  });

  it('validates enrollment frequency matching and effective date boundaries', () => {
    const monthlyEnrollment = {
      startDate: new Date('2026-06-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
      service: { code: 'GSTR_3B', defaultFrequency: 'MONTHLY' },
      recurrenceRule: { frequency: 'MONTHLY' },
    };

    const okDec = resolveFilingPeriodForEnrollment({ rawKey: '2026-12', enrollment: monthlyEnrollment });
    expect(okDec.key).toBe('2026-12');

    // Before enrollment startDate (May 2026 ends May 31 < Jun 1)
    expect(() => resolveFilingPeriodForEnrollment({ rawKey: '2026-05', enrollment: monthlyEnrollment })).toThrow(
      /outside the enrollment/i
    );
    // After enrollment endDate
    expect(() => resolveFilingPeriodForEnrollment({ rawKey: '2027-01', enrollment: monthlyEnrollment })).toThrow(
      /outside the enrollment/i
    );
    // Wrong frequency key
    expect(() =>
      resolveFilingPeriodForEnrollment({ rawKey: 'FY2026-27-Q2', enrollment: monthlyEnrollment })
    ).toThrow(/does not match enrollment effective frequency MONTHLY/i);
  });

  it('prevents duplicates, cross-frequency overlaps, and enforces conservative ONE_TIME historical protection', () => {
    // Existing MONTHLY 2026-10 blocks overlapping QUARTERLY FY2026-27-Q3 and ANNUAL FY2026-27
    const existingMonthly = [{ id: 'f1', filingPeriodKey: '2026-10', status: 'IN_PREPARATION' }];
    expect(() => assertNoOverlappingPeriod({ candidateKey: '2026-10', existingFilings: existingMonthly })).toThrow(
      /already exists/i
    );
    expect(() =>
      assertNoOverlappingPeriod({ candidateKey: 'FY2026-27-Q3', existingFilings: existingMonthly })
    ).toThrow(/overlaps existing MONTHLY/i);
    expect(() =>
      assertNoOverlappingPeriod({ candidateKey: 'FY2026-27', existingFilings: existingMonthly })
    ).toThrow(/overlaps existing MONTHLY/i);
    // Non-overlapping FY2026-27-Q1 (Apr-Jun) is allowed
    expect(() =>
      assertNoOverlappingPeriod({ candidateKey: 'FY2026-27-Q1', existingFilings: existingMonthly })
    ).not.toThrow();

    // Cancelled record keeps canonical key blocked (UNIQUE constraint) but allows a different non-overlapping/re-scoped key
    const cancelledMonthly = [{ id: 'f2', filingPeriodKey: '2026-10', status: 'CANCELLED' }];
    expect(() => assertNoOverlappingPeriod({ candidateKey: '2026-10', existingFilings: cancelledMonthly })).toThrow(
      /already exists/i
    );
    expect(() =>
      assertNoOverlappingPeriod({ candidateKey: 'FY2026-27-Q3', existingFilings: cancelledMonthly })
    ).not.toThrow();

    // Conservative ONE_TIME policy independent of enrollment dates
    const existingOneTime = [{ id: 'f3', filingPeriodKey: 'ONE_TIME', status: 'FILED' }];
    expect(() => assertNoOverlappingPeriod({ candidateKey: '2026-12', existingFilings: existingOneTime })).toThrow(
      /ONE_TIME/i
    );
    expect(() => assertNoOverlappingPeriod({ candidateKey: 'ONE_TIME', existingFilings: existingMonthly })).toThrow(
      /Cannot create "ONE_TIME"/i
    );
  });

  it('validates filing schemas strictly and omits readinessScore/delayRisk & internal fields from DTOs', () => {
    expect(
      createFilingSchema.body.safeParse({
        clientServiceId: '11111111-1111-4111-8111-111111111111',
        filingPeriodKey: '2026-12',
        internalDueDate: '2026-12-25',
        statutoryDueDate: '2026-12-20',
      }).success
    ).toBe(false);

    expect(
      createFilingSchema.body.safeParse({
        clientServiceId: '11111111-1111-4111-8111-111111111111',
        filingPeriodKey: '2026-12',
        internalDueDate: '2026-12-10',
        statutoryDueDate: '2026-12-20',
        clientId: '22222222-2222-4222-8222-222222222222', // forbidden untrusted override
      }).success
    ).toBe(false);

    // PATCH requires expectedUpdatedAt + at least one field, and blocks immutable period fields
    expect(
      updateFilingMetadataSchema.body.safeParse({
        notes: 'Missing token',
      }).success
    ).toBe(false);
    expect(
      updateFilingMetadataSchema.body.safeParse({
        expectedUpdatedAt: '2026-12-17T10:00:00.000Z',
        filingPeriodKey: '2027-01',
      }).success
    ).toBe(false);

    const sampleRow = {
      id: 'fil-1',
      clientId: 'cli-1',
      serviceId: 'svc-1',
      clientServiceId: 'cs-1',
      checklistTemplateId: 'tpl-1',
      assignedStaffId: 'sp-1',
      reviewerAdminId: 'adm-1',
      filingPeriodKey: '2026-12',
      periodLabel: 'December 2026',
      financialYear: 'FY2026-27',
      status: 'IN_PREPARATION',
      previousActiveStatus: null,
      priority: 'HIGH',
      internalDueDate: new Date('2026-12-10T00:00:00.000Z'),
      statutoryDueDate: new Date('2026-12-20T00:00:00.000Z'),
      readinessScore: 85,
      delayRisk: 'HIGH',
      isRecurring: false,
      filedAt: null,
      completedAt: null,
      cancelledAt: null,
      notes: 'Confidential staff instructions',
      createdById: 'adm-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      client: { id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex LLP', entityType: 'LLP', status: 'ACTIVE' },
      service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
      checklistTemplate: { id: 'tpl-1', name: 'GST Checklist', serviceId: 'svc-1', isDefaultForService: true, isActive: true },
      assignedStaff: { id: 'sp-1', userId: 'u-stf', employeeCode: 'EMP1', designation: 'Exec', department: 'Tax', isAvailable: true, user: { id: 'u-stf', fullName: 'Staff User', email: 's@firm.test', status: 'ACTIVE' } },
      reviewerAdmin: { id: 'adm-1', fullName: 'Partner Admin', email: 'a@firm.test', status: 'ACTIVE' },
      createdBy: { id: 'adm-1', fullName: 'Partner Admin', email: 'a@firm.test', role: 'ADMIN' },
    };

    const historyRow = {
      id: 'h-1',
      filingId: 'fil-1',
      fromStatus: null,
      toStatus: 'CREATED',
      reason: 'Internal creation reason',
      metadata: { source: 'MANUAL' },
      createdAt: new Date(),
      changedBy: { id: 'adm-1', fullName: 'Partner Admin', email: 'a@firm.test', role: 'ADMIN' },
    };

    const adminDto = formatFilingForActor(sampleRow, 'ADMIN', { history: [historyRow] });
    expect(adminDto).not.toHaveProperty('readinessScore');
    expect(adminDto).not.toHaveProperty('delayRisk');
    expect(adminDto.notes).toBe('Confidential staff instructions');

    const clientDto = formatFilingForActor(sampleRow, 'CLIENT', { history: [historyRow] });
    expect(clientDto).not.toHaveProperty('readinessScore');
    expect(clientDto).not.toHaveProperty('delayRisk');
    expect(clientDto).not.toHaveProperty('notes');
    expect(clientDto).not.toHaveProperty('internalDueDate');
    expect(clientDto).not.toHaveProperty('assignedStaff');
    expect(clientDto).not.toHaveProperty('reviewerAdmin');
    expect(clientDto).not.toHaveProperty('checklistTemplate');
    expect(clientDto).not.toHaveProperty('clientServiceId');
    expect(clientDto).not.toHaveProperty('priority');
    expect(clientDto).not.toHaveProperty('isRecurring');
    expect(clientDto.statusHistory[0]).not.toHaveProperty('reason');
    expect(clientDto.statusHistory[0]).not.toHaveProperty('metadata');
    expect(clientDto.statusHistory[0]).not.toHaveProperty('changedBy');
    expect(formatHistoryEntryForActor(historyRow, 'CLIENT')).not.toHaveProperty('changedBy');
  });
});
