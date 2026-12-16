import { describe, it, expect } from 'vitest';
import {
  createClientSchema,
  createClientAssignmentSchema,
  linkClientUserSchema,
  updateClientSchema,
} from '../../src/modules/clients/clients.validation.js';

describe('Phase 3A Client & Assignment Zod Validation', () => {
  it('accepts valid individual client without GSTIN and normalizes PAN & clientCode uppercase', () => {
    const parsed = createClientSchema.body.parse({
      clientCode: 'cli-ind-01',
      legalName: 'Asha Deshmukh',
      entityType: 'INDIVIDUAL',
      pan: 'abcde1234f',
      gstin: '',
      pincode: '400001',
      primaryEmail: 'ASHA@EXAMPLE.COM',
    });

    expect(parsed.clientCode).toBe('CLI-IND-01');
    expect(parsed.pan).toBe('ABCDE1234F');
    expect(parsed.gstin).toBeNull();
    expect(parsed.primaryEmail).toBe('asha@example.com');
  });

  it('rejects malformed PAN, GSTIN, PIN code, and unknown fields', () => {
    expect(() =>
      createClientSchema.body.parse({
        clientCode: 'CLI-1',
        legalName: 'Test Co',
        entityType: 'LLP',
        pan: '12345ABCDE',
      })
    ).toThrow();

    expect(() =>
      createClientSchema.body.parse({
        clientCode: 'CLI-2',
        legalName: 'Test Co',
        entityType: 'LLP',
        gstin: 'INVALIDGSTIN',
      })
    ).toThrow();

    expect(() =>
      createClientSchema.body.parse({
        clientCode: 'CLI-3',
        legalName: 'Test Co',
        entityType: 'LLP',
        pincode: '012345',
      })
    ).toThrow();

    expect(() =>
      updateClientSchema.body.parse({})
    ).toThrow();
  });

  it('requires valid UUIDs on portal mapping and staff assignment payloads', () => {
    expect(() =>
      linkClientUserSchema.body.parse({ userId: 'not-a-uuid' })
    ).toThrow();

    expect(() =>
      createClientAssignmentSchema.body.parse({ staffProfileId: 'bad-id', assignmentRole: 'PRIMARY' })
    ).toThrow();
  });
});
