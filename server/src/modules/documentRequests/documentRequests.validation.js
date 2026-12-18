import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  ALLOWED_DOCUMENT_FORMATS,
  DEFAULT_ACCEPTED_FORMATS,
  normalizeAndValidateAcceptedFormats,
} from '../checklists/checklists.validation.js';
import { parseUtcDateString } from '../filings/filings.validation.js';

export const MAX_REQUEST_FILE_SIZE_MB = Math.min(15, env.MAX_UPLOAD_SIZE_MB || 15);
export const DOCUMENT_REQUEST_STATUSES = [
  'OPEN',
  'PARTIALLY_SUBMITTED',
  'UNDER_REVIEW',
  'COMPLETED',
  'CANCELLED',
];
export const DOCUMENT_REQUEST_TYPES = ['ALL', 'FILING_SPECIFIC', 'CLIENT_GENERAL'];
export const DOCUMENT_REQUEST_SCOPES = ['ALL', 'MY_REQUESTS'];
export const DOCUMENT_REQUEST_DUE_BUCKETS = ['ALL', 'OVERDUE', 'DUE_7_DAYS', 'NO_DUE_DATE'];

export { ALLOWED_DOCUMENT_FORMATS, DEFAULT_ACCEPTED_FORMATS, parseUtcDateString };

export function normalizeTitleKey(title) {
  return String(title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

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

const optionalNullableUtcDate = z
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

const expectedUpdatedAtField = z
  .string()
  .trim()
  .min(1, 'expectedUpdatedAt concurrency token is required')
  .refine((val) => !Number.isNaN(new Date(val).getTime()), {
    message: 'expectedUpdatedAt must be a valid ISO timestamp',
  })
  .transform((val) => new Date(val));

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

const maxFileSizeMbSchema = z.coerce
  .number()
  .int('Max file size must be a whole number of MB')
  .min(1, 'Max file size must be at least 1 MB')
  .max(MAX_REQUEST_FILE_SIZE_MB, `Max file size cannot exceed ${MAX_REQUEST_FILE_SIZE_MB} MB`);

const requirementItemCreateSchema = z
  .object({
    checklistItemId: optionalNullableUuid('checklist item'),
    title: z
      .string()
      .trim()
      .min(2, 'Requirement title must be at least 2 characters')
      .max(200, 'Requirement title must not exceed 200 characters'),
    description: optionalNullableTrimmed(2000),
    isMandatory: z.boolean().optional().default(true),
    acceptedFormats: acceptedFormatsSchema.optional().default(DEFAULT_ACCEPTED_FORMATS),
    maxFileSizeMb: maxFileSizeMbSchema.optional().default(MAX_REQUEST_FILE_SIZE_MB),
    dueDate: optionalNullableUtcDate,
  })
  .strict();

export const documentRequestIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid document request ID format'),
    })
    .strict(),
};

export const documentRequestItemParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid document request ID format'),
      itemId: z.string().uuid('Invalid requirement item ID format'),
    })
    .strict(),
};

const sharedListQueryObject = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
    search: z.string().trim().max(120).optional().default(''),
    status: z.enum(['ALL', ...DOCUMENT_REQUEST_STATUSES]).optional().default('ALL'),
    requestType: z.enum(DOCUMENT_REQUEST_TYPES).optional().default('ALL'),
    clientId: z.string().uuid('Invalid client ID filter').optional(),
    filingId: z.string().uuid('Invalid filing ID filter').optional(),
    assignedStaffId: z.string().uuid('Invalid assigned staff profile ID filter').optional(),
    scope: z.enum(DOCUMENT_REQUEST_SCOPES).optional().default('ALL'),
    assignmentRequired: z.enum(['ALL', 'true', 'false']).optional(),
    dueBucket: z.enum(DOCUMENT_REQUEST_DUE_BUCKETS).optional().default('ALL'),
    sortBy: z.enum(['dueDate', 'status', 'createdAt', 'updatedAt']).optional().default('dueDate'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
  })
  .strict();

export const listDocumentRequestsSchema = {
  query: sharedListQueryObject,
};

export const listClientDocumentRequestsSchema = {
  params: z
    .object({
      clientId: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
  query: sharedListQueryObject,
};

export const listFilingDocumentRequestsSchema = {
  params: z
    .object({
      filingId: z.string().uuid('Invalid filing ID format'),
    })
    .strict(),
  query: sharedListQueryObject,
};

function validateItemsArrayRules(items, requestDueDate, ctx, basePath = ['items']) {
  const seenTitles = new Map();
  const seenChecklistIds = new Set();
  let mandatoryCount = 0;

  items.forEach((item, index) => {
    if (item.isMandatory !== false) {
      mandatoryCount += 1;
    }

    const titleKey = normalizeTitleKey(item.title);
    if (seenTitles.has(titleKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...basePath, index, 'title'],
        message: 'Duplicate requirement titles are not allowed within the same request',
      });
    } else {
      seenTitles.set(titleKey, index);
    }

    if (item.checklistItemId) {
      if (seenChecklistIds.has(item.checklistItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...basePath, index, 'checklistItemId'],
          message: 'Duplicate checklist item IDs are not allowed within the same request',
        });
      } else {
        seenChecklistIds.add(item.checklistItemId);
      }
    }

    if (requestDueDate && item.dueDate && item.dueDate.getTime() > requestDueDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...basePath, index, 'dueDate'],
        message: 'Requirement due date cannot exceed the overall request deadline',
      });
    }
  });

  if (mandatoryCount < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: basePath,
      message: 'At least one mandatory document requirement is required per request',
    });
  }
}

export const createDocumentRequestSchema = {
  body: z
    .object({
      clientId: optionalNullableUuid('client'),
      filingId: optionalNullableUuid('filing'),
      checklistTemplateId: optionalNullableUuid('checklist template'),
      title: z
        .string()
        .trim()
        .min(3, 'Request title must be at least 3 characters')
        .max(200, 'Request title must not exceed 200 characters'),
      instructions: optionalNullableTrimmed(4000),
      dueDate: optionalNullableUtcDate,
      items: z
        .array(requirementItemCreateSchema)
        .min(1, 'At least one document requirement is required')
        .max(50, 'A document request cannot exceed 50 requirements'),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (!data.clientId && !data.filingId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['clientId'],
          message: 'Select either a client or a parent compliance filing',
        });
      }

      if (data.items) {
        validateItemsArrayRules(data.items, data.dueDate, ctx, ['items']);
      }
    }),
};

export const updateDocumentRequestSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      title: z
        .string()
        .trim()
        .min(3, 'Request title must be at least 3 characters')
        .max(200, 'Request title must not exceed 200 characters')
        .optional(),
      instructions: optionalNullableTrimmed(4000),
      dueDate: optionalNullableUtcDate,
    })
    .strict()
    .refine(
      (data) => data.title !== undefined || data.instructions !== undefined || data.dueDate !== undefined,
      {
        message: 'Provide at least one field to update (title, instructions, or dueDate)',
      }
    ),
};

export const addRequestItemSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      checklistItemId: optionalNullableUuid('checklist item'),
      title: z
        .string()
        .trim()
        .min(2, 'Requirement title must be at least 2 characters')
        .max(200, 'Requirement title must not exceed 200 characters'),
      description: optionalNullableTrimmed(2000),
      isMandatory: z.boolean().optional().default(true),
      acceptedFormats: acceptedFormatsSchema.optional().default(DEFAULT_ACCEPTED_FORMATS),
      maxFileSizeMb: maxFileSizeMbSchema.optional().default(MAX_REQUEST_FILE_SIZE_MB),
      dueDate: optionalNullableUtcDate,
    })
    .strict(),
};

export const updateRequestItemSchema = {
  ...documentRequestItemParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      title: z
        .string()
        .trim()
        .min(2, 'Requirement title must be at least 2 characters')
        .max(200, 'Requirement title must not exceed 200 characters')
        .optional(),
      description: optionalNullableTrimmed(2000),
      isMandatory: z.boolean().optional(),
      acceptedFormats: acceptedFormatsSchema.optional(),
      maxFileSizeMb: maxFileSizeMbSchema.optional(),
      dueDate: optionalNullableUtcDate,
    })
    .strict()
    .refine(
      (data) =>
        data.title !== undefined ||
        data.description !== undefined ||
        data.isMandatory !== undefined ||
        data.acceptedFormats !== undefined ||
        data.maxFileSizeMb !== undefined ||
        data.dueDate !== undefined,
      {
        message: 'Provide at least one requirement field to update',
      }
    ),
};

export const deleteRequestItemSchema = {
  ...documentRequestItemParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField.optional(),
    })
    .strict()
    .optional()
    .default({}),
  query: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField.optional(),
    })
    .strict()
    .optional()
    .default({}),
};

export const reorderRequestItemsSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      itemIds: z
        .array(z.string().uuid('Invalid requirement item ID'))
        .min(1, 'At least one item ID is required')
        .max(50, 'Cannot reorder more than 50 items'),
    })
    .strict()
    .refine((data) => new Set(data.itemIds).size === data.itemIds.length, {
      message: 'itemIds must not contain duplicates',
    }),
};

export const cancelDocumentRequestSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      reason: z
        .string()
        .trim()
        .min(5, 'Cancellation reason must be at least 5 characters')
        .max(1000, 'Cancellation reason must not exceed 1000 characters'),
    })
    .strict(),
};

export const reassignDocumentRequestSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      assignedStaffId: z.string().uuid('Invalid assigned staff profile ID format'),
      reason: z
        .string()
        .trim()
        .min(5, 'Reassignment reason must be at least 5 characters')
        .max(1000, 'Reassignment reason must not exceed 1000 characters'),
    })
    .strict(),
};

export const completeDocumentRequestSchema = {
  ...documentRequestIdParamSchema,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      confirmWaiveOptionalItems: z.boolean().optional().default(false),
      waiverReason: optionalNullableTrimmed(1000),
      notes: optionalNullableTrimmed(1000),
    })
    .strict(),
};
