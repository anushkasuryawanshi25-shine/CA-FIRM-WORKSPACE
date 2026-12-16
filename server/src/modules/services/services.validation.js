import { z } from 'zod';

export const SERVICE_CATEGORIES = [
  'GST',
  'INCOME_TAX',
  'TDS',
  'ROC',
  'AUDIT',
  'ACCOUNTING',
  'OTHER',
];

export const SERVICE_FREQUENCIES = [
  'MONTHLY',
  'QUARTERLY',
  'ANNUAL',
  'ONE_TIME',
];

const SERVICE_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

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

const normalizedServiceCode = z
  .string()
  .trim()
  .min(2, 'Service code must be 2-40 characters')
  .max(40, 'Service code must be at most 40 characters')
  .transform((val) => val.toUpperCase())
  .refine((val) => SERVICE_CODE_REGEX.test(val), {
    message: 'Service code must use letters, numbers, hyphens, or underscores',
  });

export const serviceIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid service ID format'),
    })
    .strict(),
};

export const listServicesSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional().default(''),
      category: z.enum(['ALL', ...SERVICE_CATEGORIES]).optional().default('ALL'),
      defaultFrequency: z.enum(['ALL', ...SERVICE_FREQUENCIES]).optional().default('ALL'),
      isActive: z.enum(['ALL', 'true', 'false']).optional(),
      sortBy: z.enum(['code', 'name', 'category', 'createdAt', 'updatedAt']).optional().default('code'),
      sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
    })
    .strict(),
};

export const createServiceSchema = {
  body: z
    .object({
      code: normalizedServiceCode,
      name: z.string().trim().min(2, 'Service name must be at least 2 characters').max(150),
      category: z.enum(SERVICE_CATEGORIES, {
        errorMap: () => ({ message: 'Select a valid service category' }),
      }),
      description: optionalNullableTrimmed(2000),
      defaultFrequency: z.enum(SERVICE_FREQUENCIES).optional().default('MONTHLY'),
      requiresReceiptFile: z.boolean().optional().default(true),
      isActive: z.boolean().optional().default(true),
    })
    .strict(),
};

export const updateServiceSchema = {
  params: serviceIdParamSchema.params,
  body: z
    .object({
      code: normalizedServiceCode.optional(),
      name: z.string().trim().min(2, 'Service name must be at least 2 characters').max(150).optional(),
      category: z.enum(SERVICE_CATEGORIES).optional(),
      description: optionalNullableTrimmed(2000),
      defaultFrequency: z.enum(SERVICE_FREQUENCIES).optional(),
      requiresReceiptFile: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable service field',
    }),
};
