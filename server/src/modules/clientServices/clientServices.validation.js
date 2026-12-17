import { z } from 'zod';

export const CLIENT_SERVICE_STATUSES = ['ACTIVE', 'PAUSED', 'DISCONTINUED'];
export const RECURRENCE_FREQUENCIES = ['MONTHLY', 'QUARTERLY', 'ANNUAL'];
export const SERVICE_FREQUENCIES_WITH_ONETIME = ['MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME'];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates strict YYYY-MM-DD calendar dates (rejecting invalid days like 2026-02-30).
 */
export function parseUtcDateString(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) {
    return null;
  }
  const [y, m, d] = value.trim().split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  if (
    utc.getUTCFullYear() !== y ||
    utc.getUTCMonth() !== m - 1 ||
    utc.getUTCDate() !== d
  ) {
    return null;
  }
  return utc;
}

const requiredIsoDateField = z
  .string()
  .trim()
  .refine((val) => parseUtcDateString(val) !== null, {
    message: 'Enter a valid date in YYYY-MM-DD format',
  })
  .transform((val) => parseUtcDateString(val));

const optionalNullableIsoDateField = z
  .string()
  .trim()
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || parseUtcDateString(val) !== null, {
    message: 'Enter a valid date in YYYY-MM-DD format',
  })
  .transform((val) => {
    if (val === undefined || val === null) return val;
    return parseUtcDateString(val);
  });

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
    message: 'Invalid checklist template ID format',
  });

const recurrenceConfigSchema = z
  .object({
    frequency: z.enum(RECURRENCE_FREQUENCIES, {
      errorMap: () => ({ message: 'Select MONTHLY, QUARTERLY, or ANNUAL recurrence frequency' }),
    }),
    generationDayOfMonth: z.coerce
      .number()
      .int()
      .min(1, 'Generation day must be between 1 and 28')
      .max(28, 'Generation day must be between 1 and 28')
      .default(1),
    internalDueDayOffset: z.coerce
      .number()
      .int()
      .min(1, 'Internal due offset must be at least 1 day')
      .max(60, 'Internal due offset must not exceed 60 days')
      .default(10),
    statutoryDueDayOffset: z.coerce
      .number()
      .int()
      .min(1, 'Statutory due offset must be at least 1 day')
      .max(90, 'Statutory due offset must not exceed 90 days')
      .default(20),
    isActive: z.boolean().optional().default(true),
  })
  .strict()
  .refine((r) => r.internalDueDayOffset <= r.statutoryDueDayOffset, {
    message: 'Internal due-date offset cannot exceed statutory due-date offset',
    path: ['internalDueDayOffset'],
  });

export const clientServiceClientParamSchema = {
  params: z
    .object({
      clientId: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
};

export const clientServiceIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid enrollment ID format'),
    })
    .strict(),
};

export const serviceEnrollmentsParamSchema = {
  params: z
    .object({
      serviceId: z.string().uuid('Invalid service ID format'),
    })
    .strict(),
};

const sharedListQueryFields = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  search: z.string().trim().max(120).optional().default(''),
  status: z.enum(['ALL', ...CLIENT_SERVICE_STATUSES]).optional().default('ALL'),
  frequency: z.enum(['ALL', ...SERVICE_FREQUENCIES_WITH_ONETIME]).optional().default('ALL'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
};

export const listClientEnrollmentsSchema = {
  params: clientServiceClientParamSchema.params,
  query: z
    .object({
      ...sharedListQueryFields,
      sortBy: z.enum(['serviceName', 'startDate', 'status', 'createdAt']).optional().default('createdAt'),
    })
    .strict(),
};

export const listGlobalEnrollmentsSchema = {
  query: z
    .object({
      ...sharedListQueryFields,
      clientId: z.string().uuid('Invalid client ID filter').optional(),
      serviceId: z.string().uuid('Invalid service ID filter').optional(),
      sortBy: z
        .enum(['clientName', 'serviceName', 'startDate', 'status', 'createdAt'])
        .optional()
        .default('createdAt'),
    })
    .strict(),
};

export const createClientServiceSchema = {
  params: clientServiceClientParamSchema.params,
  body: z
    .object({
      serviceId: z.string().uuid('Select a valid firm service'),
      checklistTemplateId: optionalNullableUuid,
      startDate: requiredIsoDateField,
      endDate: optionalNullableIsoDateField,
      notes: optionalNullableTrimmed(2000),
      recurrence: recurrenceConfigSchema.nullable().optional(),
    })
    .strict()
    .refine(
      (data) =>
        data.endDate === undefined ||
        data.endDate === null ||
        data.endDate.getTime() >= data.startDate.getTime(),
      {
        message: 'End date cannot be earlier than start date',
        path: ['endDate'],
      }
    ),
};

export const updateClientServiceSchema = {
  params: clientServiceIdParamSchema.params,
  body: z
    .object({
      checklistTemplateId: optionalNullableUuid,
      startDate: requiredIsoDateField.optional(),
      endDate: optionalNullableIsoDateField,
      notes: optionalNullableTrimmed(2000),
      recurrence: recurrenceConfigSchema.nullable().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable enrollment field',
    })
    .refine(
      (data) =>
        !data.startDate ||
        data.endDate === undefined ||
        data.endDate === null ||
        data.endDate.getTime() >= data.startDate.getTime(),
      {
        message: 'End date cannot be earlier than start date',
        path: ['endDate'],
      }
    ),
};

export const updateClientServiceStatusSchema = {
  params: clientServiceIdParamSchema.params,
  body: z
    .object({
      status: z.enum(CLIENT_SERVICE_STATUSES),
      startDate: requiredIsoDateField.optional(),
      endDate: optionalNullableIsoDateField,
      checklistTemplateId: optionalNullableUuid,
      resumeRecurrence: z.boolean().optional().default(true),
      reason: optionalNullableTrimmed(500),
    })
    .strict(),
};
