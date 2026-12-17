import { z } from 'zod';

export const FILING_STATUSES = [
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'UNDER_CA_REVIEW',
  'READY_TO_FILE',
  'FILED',
  'COMPLETED',
  'ON_HOLD',
  'CORRECTION_REQUIRED',
  'CANCELLED',
];

export const FILING_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const FILING_DUE_BUCKETS = ['ALL', 'OVERDUE', 'DUE_7_DAYS'];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const FILING_PERIOD_KEY_REGEX = /^[A-Za-z0-9_-]{2,40}$/;

/**
 * Validates strict YYYY-MM-DD calendar dates (rejecting invalid days such as 2026-02-30).
 */
export function parseUtcDateString(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) {
    return null;
  }
  const [y, m, d] = value.trim().split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) {
    return null;
  }
  return utc;
}

const requiredUtcDateField = z
  .string()
  .trim()
  .refine((val) => parseUtcDateString(val) !== null, {
    message: 'Enter a valid date in YYYY-MM-DD format',
  })
  .transform((val) => parseUtcDateString(val));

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

const optionalNullableUuid = (label) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val;
    })
    .refine((val) => val === undefined || val === null || z.string().uuid().safeParse(val).success, {
      message: `Invalid ${label} ID format`,
    });

export const filingIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid filing ID format'),
    })
    .strict(),
};

export const filingClientParamSchema = {
  params: z
    .object({
      clientId: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
};

const sharedListQueryObject = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
    search: z.string().trim().max(120).optional().default(''),
    status: z.enum(['ALL', ...FILING_STATUSES]).optional().default('ALL'),
    priority: z.enum(['ALL', ...FILING_PRIORITIES]).optional(),
    clientId: z.string().uuid('Invalid client ID filter').optional(),
    serviceId: z.string().uuid('Invalid service ID filter').optional(),
    clientServiceId: z.string().uuid('Invalid enrollment ID filter').optional(),
    assignedStaffId: z.string().uuid('Invalid staff profile ID filter').optional(),
    reviewerAdminId: z.string().uuid('Invalid reviewer ID filter').optional(),
    financialYear: z.string().trim().max(20).optional(),
    dueBucket: z.enum(FILING_DUE_BUCKETS).optional().default('ALL'),
    sortBy: z
      .enum(['statutoryDueDate', 'internalDueDate', 'createdAt', 'updatedAt', 'status', 'priority'])
      .optional()
      .default('statutoryDueDate'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
  })
  .strict();

export const listFilingsSchema = {
  query: sharedListQueryObject,
};

export const listClientFilingsSchema = {
  params: filingClientParamSchema.params,
  query: sharedListQueryObject,
};

export const createFilingSchema = {
  body: z
    .object({
      clientServiceId: z.string().uuid('Select a valid client-service enrollment'),
      filingPeriodKey: z
        .string()
        .trim()
        .regex(FILING_PERIOD_KEY_REGEX, 'Invalid filing period key characters or length')
        .transform((val) => val.toUpperCase()),
      internalDueDate: requiredUtcDateField,
      statutoryDueDate: requiredUtcDateField,
      priority: z.enum(FILING_PRIORITIES).optional().default('MEDIUM'),
      assignedStaffId: optionalNullableUuid('assigned staff profile'),
      reviewerAdminId: optionalNullableUuid('reviewer admin'),
      notes: optionalNullableTrimmed(4000),
    })
    .strict()
    .refine((data) => data.internalDueDate.getTime() <= data.statutoryDueDate.getTime(), {
      message: 'Internal due date cannot be later than statutory due date',
      path: ['internalDueDate'],
    }),
};

const expectedUpdatedAtField = z
  .string()
  .trim()
  .min(1, 'expectedUpdatedAt concurrency token is required')
  .refine((val) => !Number.isNaN(new Date(val).getTime()), {
    message: 'expectedUpdatedAt must be a valid ISO timestamp',
  })
  .transform((val) => new Date(val));

export const updateFilingMetadataSchema = {
  params: filingIdParamSchema.params,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      priority: z.enum(FILING_PRIORITIES).optional(),
      internalDueDate: requiredUtcDateField.optional(),
      statutoryDueDate: requiredUtcDateField.optional(),
      assignedStaffId: optionalNullableUuid('assigned staff profile'),
      reviewerAdminId: optionalNullableUuid('reviewer admin'),
      notes: optionalNullableTrimmed(4000),
    })
    .strict()
    .refine(
      (data) =>
        data.priority !== undefined ||
        data.internalDueDate !== undefined ||
        data.statutoryDueDate !== undefined ||
        data.assignedStaffId !== undefined ||
        data.reviewerAdminId !== undefined ||
        data.notes !== undefined,
      {
        message: 'Provide at least one editable filing field alongside expectedUpdatedAt',
      }
    )
    .refine(
      (data) =>
        !data.internalDueDate ||
        !data.statutoryDueDate ||
        data.internalDueDate.getTime() <= data.statutoryDueDate.getTime(),
      {
        message: 'Internal due date cannot be later than statutory due date',
        path: ['internalDueDate'],
      }
    ),
};

export const transitionFilingSchema = {
  params: filingIdParamSchema.params,
  body: z
    .object({
      expectedCurrentStatus: z.enum(FILING_STATUSES),
      expectedUpdatedAt: expectedUpdatedAtField,
      toStatus: z.enum(FILING_STATUSES),
      reason: optionalNullableTrimmed(1000),
      confirmDocumentReadiness: z.boolean().optional(),
      confirmPreparationComplete: z.boolean().optional(),
      confirmExternalSubmission: z.boolean().optional(),
      confirmFilingWorkComplete: z.boolean().optional(),
      filedAt: z
        .string()
        .trim()
        .refine((val) => parseUtcDateString(val) !== null, {
          message: 'External filing date must be a valid calendar date in YYYY-MM-DD format',
        })
        .transform((val) => parseUtcDateString(val))
        .optional(),
    })
    .strict(),
};
