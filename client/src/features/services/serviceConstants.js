import { z } from 'zod';

export const SERVICE_CATEGORY_OPTIONS = [
  { value: 'GST', label: 'GST' },
  { value: 'INCOME_TAX', label: 'Income Tax' },
  { value: 'TDS', label: 'TDS' },
  { value: 'ROC', label: 'ROC / MCA' },
  { value: 'AUDIT', label: 'Audit & Assurance' },
  { value: 'ACCOUNTING', label: 'Accounting' },
  { value: 'OTHER', label: 'Other' },
];

export const SERVICE_FREQUENCY_OPTIONS = [
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'ANNUAL', label: 'Annual' },
  { value: 'ONE_TIME', label: 'One-Time' },
];

export const ALLOWED_DOCUMENT_FORMATS = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'xlsx',
  'xls',
  'csv',
  'docx',
  'doc',
  'txt',
];

const ALLOWED_FORMAT_SET = new Set(ALLOWED_DOCUMENT_FORMATS);

export const DEFAULT_ACCEPTED_FORMATS = 'pdf,jpg,jpeg,png,xlsx,csv';

const SERVICE_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export function formatServiceCategory(category) {
  return SERVICE_CATEGORY_OPTIONS.find((opt) => opt.value === category)?.label || category || '—';
}

export function formatServiceFrequency(frequency) {
  return SERVICE_FREQUENCY_OPTIONS.find((opt) => opt.value === frequency)?.label || frequency || '—';
}

export function validateAcceptedFormatsString(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, message: 'Enter one or more comma-separated file extensions' };
  }
  const tokens = raw
    .split(',')
    .map((p) => p.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  if (tokens.length === 0) {
    return { ok: false, message: 'Select at least one accepted document format' };
  }
  const invalid = tokens.filter((ext) => !ALLOWED_FORMAT_SET.has(ext));
  if (invalid.length > 0) {
    return {
      ok: false,
      message: `Unsupported format(s): ${invalid.join(', ')}. Allowed: ${ALLOWED_DOCUMENT_FORMATS.join(', ')}`,
    };
  }
  const normalized = [...new Set(tokens)].join(',');
  if (normalized.length > 150) {
    return { ok: false, message: 'Accepted formats must not exceed 150 characters' };
  }
  return { ok: true, value: normalized };
}

export const serviceFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Service code must be 2-40 characters')
    .max(40)
    .transform((v) => v.toUpperCase())
    .refine((v) => SERVICE_CODE_REGEX.test(v), 'Use letters, numbers, hyphens, or underscores'),
  name: z.string().trim().min(2, 'Service name is required').max(150),
  category: z.enum(SERVICE_CATEGORY_OPTIONS.map((o) => o.value)),
  defaultFrequency: z.enum(SERVICE_FREQUENCY_OPTIONS.map((o) => o.value)),
  requiresReceiptFile: z.boolean().default(true),
  isActive: z.boolean().default(true),
  description: z.string().trim().max(2000).optional().default(''),
});

export const checklistTemplateFormSchema = z.object({
  name: z.string().trim().min(2, 'Template name must be at least 2 characters').max(150),
  serviceId: z.string().trim().optional().default(''),
  isDefaultForService: z.boolean().default(false),
  isActive: z.boolean().default(true),
  description: z.string().trim().max(2000).optional().default(''),
});

export const checklistItemFormSchema = z.object({
  title: z.string().trim().min(2, 'Item title must be at least 2 characters').max(200),
  description: z.string().trim().max(2000).optional().default(''),
  acceptedFormats: z
    .string()
    .trim()
    .max(150)
    .superRefine((val, ctx) => {
      const check = validateAcceptedFormatsString(val);
      if (!check.ok) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.message });
      }
    }),
  isMandatory: z.boolean().default(true),
});
