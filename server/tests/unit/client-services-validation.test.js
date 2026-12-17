import { describe, it, expect } from 'vitest';
import {
  parseUtcDateString,
  createClientServiceSchema,
  updateClientServiceSchema,
  updateClientServiceStatusSchema,
} from '../../src/modules/clientServices/clientServices.validation.js';
import {
  computeEffectiveEligibility,
  formatClientServiceForActor,
} from '../../src/modules/clientServices/clientServices.service.js';

const CLIENT_ID = '11111111-1111-4111-8111-111111111101';
const SERVICE_ID = '22222222-2222-4222-8222-222222222201';
const TEMPLATE_ID = '33333333-3333-4333-8333-333333333301';

describe('Phase 3B Batch 2 — Client-Service Validation, Eligibility & Serialization Unit Tests', () => {
  it('validates strict calendar dates and rejects endDate earlier than startDate', () => {
    expect(parseUtcDateString('2026-12-01')?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(parseUtcDateString('2026-02-30')).toBeNull();
    expect(parseUtcDateString('12/01/2026')).toBeNull();

    const valid = createClientServiceSchema.body.parse({
      serviceId: SERVICE_ID,
      startDate: '2026-12-01',
      endDate: '2027-03-31',
      recurrence: null,
    });
    expect(valid.startDate.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(valid.recurrence).toBeNull();

    expect(() =>
      createClientServiceSchema.body.parse({
        serviceId: SERVICE_ID,
        startDate: '2026-12-10',
        endDate: '2026-12-01',
      })
    ).toThrow();
  });

  it('enforces recurrence frequency and day-offset bounds (internalDueDayOffset <= statutoryDueDayOffset)', () => {
    expect(() =>
      createClientServiceSchema.body.parse({
        serviceId: SERVICE_ID,
        startDate: '2026-12-01',
        recurrence: {
          frequency: 'ONE_TIME',
          generationDayOfMonth: 1,
          internalDueDayOffset: 10,
          statutoryDueDayOffset: 20,
        },
      })
    ).toThrow();

    expect(() =>
      createClientServiceSchema.body.parse({
        serviceId: SERVICE_ID,
        startDate: '2026-12-01',
        recurrence: {
          frequency: 'MONTHLY',
          generationDayOfMonth: 29,
          internalDueDayOffset: 10,
          statutoryDueDayOffset: 20,
        },
      })
    ).toThrow();

    expect(() =>
      createClientServiceSchema.body.parse({
        serviceId: SERVICE_ID,
        startDate: '2026-12-01',
        recurrence: {
          frequency: 'MONTHLY',
          generationDayOfMonth: 5,
          internalDueDayOffset: 25,
          statutoryDueDayOffset: 20,
        },
      })
    ).toThrow();

    expect(() => updateClientServiceSchema.body.parse({})).toThrow();
    expect(
      updateClientServiceStatusSchema.body.parse({ status: 'PAUSED', reason: 'Client requested pause' }).status
    ).toBe('PAUSED');
  });

  it('computes operational eligibility accurately for future start dates, expired end dates, and blocked dependencies', () => {
    const now = new Date('2026-12-17T10:00:00.000Z');

    expect(
      computeEffectiveEligibility(
        {
          status: 'ACTIVE',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          endDate: null,
          client: { status: 'ACTIVE' },
          service: { isActive: true },
        },
        now
      )
    ).toEqual({
      isCurrentlyOperational: true,
      effectiveState: 'OPERATIONAL',
      effectiveNote: null,
    });

    expect(
      computeEffectiveEligibility(
        {
          status: 'ACTIVE',
          startDate: new Date('2027-01-01T00:00:00.000Z'),
          endDate: null,
          client: { status: 'ACTIVE' },
          service: { isActive: true },
        },
        now
      ).effectiveState
    ).toBe('SCHEDULED');

    expect(
      computeEffectiveEligibility(
        {
          status: 'ACTIVE',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: new Date('2026-12-16T00:00:00.000Z'),
          client: { status: 'ACTIVE' },
          service: { isActive: true },
        },
        now
      ).effectiveState
    ).toBe('EXPIRED');

    expect(
      computeEffectiveEligibility(
        {
          status: 'ACTIVE',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          endDate: null,
          client: { status: 'INACTIVE' },
          service: { isActive: true },
        },
        now
      ).effectiveState
    ).toBe('BLOCKED_DEPENDENCY');
  });

  it('redacts internal notes, checklist catalog details, and recurrence trigger internals from CLIENT DTOs', () => {
    const row = {
      id: '44444444-4444-4444-8444-444444444401',
      clientId: CLIENT_ID,
      serviceId: SERVICE_ID,
      checklistTemplateId: TEMPLATE_ID,
      status: 'ACTIVE',
      isActive: true,
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: null,
      notes: 'CONFIDENTIAL INTERNAL BILLING NOTE',
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { filings: 4 },
      client: { id: CLIENT_ID, clientCode: 'CLI-1', legalName: 'Acme Corp', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
      service: { id: SERVICE_ID, code: 'GSTR_3B', name: 'GSTR-3B', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
      checklistTemplate: { id: TEMPLATE_ID, name: 'Secret Internal Checklist', serviceId: SERVICE_ID, isDefaultForService: true, isActive: true },
      recurrenceRule: {
        id: '55555555-5555-4555-8555-555555555501',
        frequency: 'MONTHLY',
        generationDayOfMonth: 5,
        internalDueDayOffset: 10,
        statutoryDueDayOffset: 20,
        isActive: true,
        lastGeneratedPeriodKey: '2026-12',
        lastRunAt: new Date(),
      },
    };

    const clientDto = formatClientServiceForActor(row, 'CLIENT');
    expect(clientDto.notes).toBeUndefined();
    expect(clientDto.checklistTemplateId).toBeUndefined();
    expect(clientDto.checklistTemplate).toBeUndefined();
    expect(clientDto.recurrenceRule).toBeUndefined();
    expect(clientDto.filingsCount).toBeUndefined();
    expect(clientDto.recurrence).toEqual({ frequency: 'MONTHLY', isActive: true });

    const adminDto = formatClientServiceForActor(row, 'ADMIN');
    expect(adminDto.notes).toBe('CONFIDENTIAL INTERNAL BILLING NOTE');
    expect(adminDto.checklistTemplate.name).toBe('Secret Internal Checklist');
    expect(adminDto.recurrenceRule.generationDayOfMonth).toBe(5);
    expect(adminDto.filingsCount).toBe(4);
  });
});
