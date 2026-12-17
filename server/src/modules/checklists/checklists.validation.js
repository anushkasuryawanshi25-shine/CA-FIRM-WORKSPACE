import { z } from 'zod';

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

const optionalNullableTrimmed = (maxLen) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullish()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val;
    });

const optionalNullableUuid = z
  .string()
  .trim()
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || z.string().uuid().safeParse(val).success, {
    message: 'Invalid service ID format',
  });

export function normalizeAndValidateAcceptedFormats(rawValue) {
  if (rawValue === undefined) return { ok: true, value: undefined };
  if (typeof rawValue !== 'string') {
    return { ok: false, message: 'Accepted formats must be a comma-separated string of extensions' };
  }

  const tokens = rawValue
    .split(',')
    .map((part) => part.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);

  if (tokens.length === 0) {
    return { ok: false, message: 'Select at least one accepted document format' };
  }

  const invalid = tokens.filter((ext) => !ALLOWED_FORMAT_SET.has(ext));
  if (invalid.length > 0) {
    return {
      ok: false,
      message: `Unsupported or unsafe document format(s): ${invalid.join(', ')}. Allowed: ${ALLOWED_DOCUMENT_FORMATS.join(', ')}`,
    };
  }

  const deduped = [...new Set(tokens)].join(',');
  if (deduped.length > 150) {
    return { ok: false, message: 'Accepted formats string must not exceed 150 characters' };
  }

  return { ok: true, value: deduped };
}

const acceptedFormatsSchema = z
  .string()
  .trim()
  .max(150)
  .superRefine((val, ctx) => {
    const res = normalizeAndValidateAcceptedFormats(val);
    if (!res.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: res.message,
      });
    }
  })
  .transform((val) => normalizeAndValidateAcceptedFormats(val).value);

export const checklistIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid checklist template ID format'),
    })
    .strict(),
};

export const checklistItemParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid checklist template ID format'),
      itemId: z.string().uuid('Invalid checklist item ID format'),
    })
    .strict(),
};

export const listChecklistsSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional().default(''),
      serviceId: z
        .string()
        .trim()
        .optional()
        .transform((v) => (v === '' ? undefined : v))
        .refine((v) => v === undefined || v === 'GENERIC' || z.string().uuid().safeParse(v).success, {
          message: 'Invalid serviceId filter',
        }),
      eligibleForServiceId: z
        .string()
        .trim()
        .optional()
        .transform((v) => (v === '' ? undefined : v))
        .refine((v) => v === undefined || z.string().uuid().safeParse(v).success, {
          message: 'Invalid eligibleForServiceId filter',
        }),
      isDefaultForService: z.enum(['ALL', 'true', 'false']).optional().default('ALL'),
      isActive: z.enum(['ALL', 'true', 'false']).optional(),
      sortBy: z.enum(['name', 'createdAt', 'updatedAt']).optional().default('name'),
      sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
    })
    .strict(),
};

const checklistItemPayloadSchema = z
  .object({
    title: z.string().trim().min(2, 'Item title must be at least 2 characters').max(200),
    description: optionalNullableTrimmed(2000),
    acceptedFormats: acceptedFormatsSchema.optional().default(DEFAULT_ACCEPTED_FORMATS),
    isMandatory: z.boolean().optional().default(true),
    sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
  })
  .strict();

export const createChecklistSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Template name must be at least 2 characters').max(150),
      description: optionalNullableTrimmed(2000),
      serviceId: optionalNullableUuid,
      isDefaultForService: z.boolean().optional().default(false),
      isActive: z.boolean().optional().default(true),
      items: z.array(checklistItemPayloadSchema).max(100, 'At most 100 initial items allowed').optional().default([]),
    })
    .strict(),
};

export const updateChecklistSchema = {
  params: checklistIdParamSchema.params,
  body: z
    .object({
      name: z.string().trim().min(2, 'Template name must be at least 2 characters').max(150).optional(),
      description: optionalNullableTrimmed(2000),
      serviceId: optionalNullableUuid,
      isDefaultForService: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable checklist template field',
    }),
};

export const createChecklistItemSchema = {
  params: checklistIdParamSchema.params,
  body: checklistItemPayloadSchema,
};

export const updateChecklistItemSchema = {
  params: checklistItemParamSchema.params,
  body: z
    .object({
      title: z.string().trim().min(2, 'Item title must be at least 2 characters').max(200).optional(),
      description: optionalNullableTrimmed(2000),
      acceptedFormats: acceptedFormatsSchema.optional(),
      isMandatory: z.boolean().optional(),
      sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable checklist item field',
    }),
};

export const reorderChecklistItemsSchema = {
  params: checklistIdParamSchema.params,
  body: z
    .object({
      itemIds: z
        .array(z.string().uuid('Each item ID must be a valid UUID'))
        .min(1, 'Provide the ordered item IDs')
        .max(200, 'Too many checklist items'),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (new Set(data.itemIds).size !== data.itemIds.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['itemIds'],
          message: 'Duplicate item IDs are not permitted when reordering',
        });
      }
    }),
};
