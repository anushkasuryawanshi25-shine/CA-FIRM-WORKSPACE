import { describe, it, expect, vi } from 'vitest';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import {
  createServiceSchema,
  updateServiceSchema,
  listServicesSchema,
} from '../../src/modules/services/services.validation.js';
import {
  normalizeAndValidateAcceptedFormats,
  createChecklistSchema,
  updateChecklistSchema,
  createChecklistItemSchema,
  reorderChecklistItemsSchema,
} from '../../src/modules/checklists/checklists.validation.js';

describe('Phase 3B Batch 1 — Validation Unit Tests', () => {
  describe('Service validation schemas', () => {
    it('normalizes service codes to trimmed uppercase and rejects malformed codes', () => {
      const parsed = createServiceSchema.body.parse({
        code: '  gstr_3b-m ',
        name: 'GSTR-3B Monthly Return',
        category: 'GST',
        defaultFrequency: 'MONTHLY',
      });
      expect(parsed.code).toBe('GSTR_3B-M');
      expect(parsed.requiresReceiptFile).toBe(true);
      expect(parsed.isActive).toBe(true);

      expect(() =>
        createServiceSchema.body.parse({
          code: 'bad code!',
          name: 'Invalid',
          category: 'GST',
          defaultFrequency: 'MONTHLY',
        })
      ).toThrow();
    });

    it('rejects empty update payloads and unknown enum values', () => {
      expect(() => updateServiceSchema.body.parse({})).toThrow();
      expect(() =>
        createServiceSchema.body.parse({
          code: 'CUSTOM1',
          name: 'Custom',
          category: 'INVALID_CATEGORY',
          defaultFrequency: 'MONTHLY',
        })
      ).toThrow();
      expect(listServicesSchema.query.parse({}).isActive).toBeUndefined();
    });
  });

  describe('Checklist and acceptedFormats validation', () => {
    it('normalizes safe whitelisted acceptedFormats and deduplicates extensions', () => {
      expect(normalizeAndValidateAcceptedFormats(' .PDF, jpg , pdf , XLSX ')).toEqual({
        ok: true,
        value: 'pdf,jpg,xlsx',
      });
    });

    it.each(['exe', 'bat', 'sh', 'js', 'html', 'svg', 'php', 'pdf,svg'])(
      'rejects unsafe or unsupported extension %s',
      (unsafeValue) => {
        expect(normalizeAndValidateAcceptedFormats(unsafeValue).ok).toBe(false);
      }
    );

    it('validates checklist template defaults and rejects empty updates', () => {
      const parsed = createChecklistSchema.body.parse({
        name: 'Generic KYC Checklist',
        serviceId: '',
        isDefaultForService: false,
      });
      expect(parsed.serviceId).toBeNull();

      expect(() => updateChecklistSchema.body.parse({})).toThrow();
    });

    it('normalizes acceptedFormats inside createChecklistItemSchema', () => {
      const parsed = createChecklistItemSchema.body.parse({
        title: 'PAN Card Copy',
        acceptedFormats: 'PDF, png',
        isMandatory: true,
      });
      expect(parsed.acceptedFormats).toBe('pdf,png');
    });

    it('rejects duplicate or non-UUID itemIds in reorderChecklistItemsSchema', () => {
      const uuid1 = '11111111-1111-4111-8111-111111111111';
      const uuid2 = '22222222-2222-4222-8222-222222222222';

      expect(reorderChecklistItemsSchema.body.parse({ itemIds: [uuid1, uuid2] }).itemIds).toEqual([uuid1, uuid2]);
      expect(() => reorderChecklistItemsSchema.body.parse({ itemIds: [] })).toThrow();
      expect(() => reorderChecklistItemsSchema.body.parse({ itemIds: [uuid1, uuid1] })).toThrow();
      expect(() => reorderChecklistItemsSchema.body.parse({ itemIds: ['not-a-uuid'] })).toThrow();
    });

    it('maps unhandled Prisma P2034 transaction conflicts to HTTP 409 TRANSACTION_CONFLICT in errorHandler', () => {
      const json = vi.fn();
      const status = vi.fn(() => ({ json }));
      errorHandler({ code: 'P2034', message: 'Deadlock' }, {}, { status }, () => {});
      expect(status).toHaveBeenCalledWith(409);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({ code: 'TRANSACTION_CONFLICT' }),
        })
      );
    });
  });
});
