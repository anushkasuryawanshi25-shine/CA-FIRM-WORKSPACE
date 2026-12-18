import { z } from 'zod';

export const DOCUMENT_CATEGORIES = [
  'GENERAL',
  'KYC',
  'GST',
  'INCOME_TAX',
  'TDS',
  'ROC',
  'AUDIT',
  'FINANCIAL_STATEMENT',
  'WORKING_PAPER',
  'OTHER',
];

export const REVIEW_DECISIONS = ['UNDER_REVIEW', 'ACCEPTED', 'CORRECTION_REQUIRED'];

export const DOCUMENT_VERIFICATION_FILTER_STATUSES = [
  'ALL',
  'SUBMITTED',
  'UNDER_REVIEW',
  'ACCEPTED',
  'CORRECTION_REQUIRED',
  'RESUBMITTED',
  'STANDALONE_STORED',
];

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

const expectedUpdatedAtField = z
  .string()
  .trim()
  .min(1, 'expectedItemUpdatedAt concurrency token is required')
  .refine((val) => !Number.isNaN(new Date(val).getTime()), {
    message: 'expectedItemUpdatedAt must be a valid ISO timestamp',
  })
  .transform((val) => new Date(val));

const optionalExpectedUpdatedAtField = z
  .string()
  .trim()
  .nullish()
  .transform((val) => {
    if (val === undefined || val === null || val === '') return undefined;
    return val;
  })
  .refine((val) => val === undefined || !Number.isNaN(new Date(val).getTime()), {
    message: 'expectedItemUpdatedAt must be a valid ISO timestamp',
  })
  .transform((val) => (val === undefined ? undefined : new Date(val)));

export const requestItemIdParamSchema = {
  params: z
    .object({
      itemId: z.string().uuid('Invalid requirement item ID format'),
    })
    .strict(),
};

export const documentIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid document ID format'),
    })
    .strict(),
};

export const documentVersionDownloadParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid document ID format'),
      versionId: z.string().uuid('Invalid document version ID format'),
    })
    .strict(),
};

export const downloadDocumentSchema = {
  params: documentIdParamSchema.params,
  query: z
    .object({
      versionId: z.string().uuid('Invalid document version ID format').optional(),
    })
    .strict(),
};

export const uploadRequestItemBodySchema = {
  body: z
    .object({
      notes: optionalNullableTrimmed(1000),
      expectedItemUpdatedAt: optionalExpectedUpdatedAtField,
    })
    .strict(),
};

export const reviewRequestItemSchema = {
  params: requestItemIdParamSchema.params,
  body: z
    .object({
      decision: z.enum(REVIEW_DECISIONS),
      remarks: optionalNullableTrimmed(2000),
      expectedVersionId: z.string().uuid('expectedVersionId must be a valid document version UUID'),
      expectedItemUpdatedAt: expectedUpdatedAtField,
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.decision === 'CORRECTION_REQUIRED') {
        const len = typeof data.remarks === 'string' ? data.remarks.trim().length : 0;
        if (len < 5) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['remarks'],
            message: 'Clear correction instructions (at least 5 characters) are required when rejecting a document',
          });
        }
      }
    }),
};

const sharedDocumentListQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
    search: z.string().trim().max(120).optional().default(''),
    clientId: z.string().uuid('Invalid client ID filter').optional(),
    filingId: z.string().uuid('Invalid filing ID filter').optional(),
    sourceType: z.enum(['ALL', 'REQUEST_LINKED', 'STANDALONE']).optional().default('ALL'),
    scope: z.enum(['ALL', 'MY_REVIEWS', 'FILING_SPECIFIC', 'CLIENT_GENERAL']).optional().default('ALL'),
    category: z.string().trim().max(80).optional().default('ALL'),
    reviewStatus: z.enum(DOCUMENT_VERIFICATION_FILTER_STATUSES).optional().default('ALL'),
    duplicateOnly: z.enum(['ALL', 'true', 'false']).optional().default('ALL'),
    sortBy: z.enum(['updatedAt', 'createdAt', 'title', 'fileSizeBytes']).optional().default('updatedAt'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
  })
  .strict();

export const listDocumentsSchema = {
  query: sharedDocumentListQuery,
};

export const listClientDocumentsSchema = {
  params: z
    .object({
      clientId: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
  query: sharedDocumentListQuery,
};

export const listFilingDocumentsSchema = {
  params: z
    .object({
      filingId: z.string().uuid('Invalid filing ID format'),
    })
    .strict(),
  query: sharedDocumentListQuery,
};

export const createStandaloneDocumentBodySchema = {
  body: z
    .object({
      clientId: z.string().uuid('Client ID is required'),
      filingId: optionalNullableUuid('filing'),
      title: z
        .string()
        .trim()
        .min(2, 'Document title must be at least 2 characters')
        .max(255, 'Document title must not exceed 255 characters'),
      category: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .default('GENERAL')
        .transform((val) => val.toUpperCase().replace(/\s+/g, '_')),
      notes: optionalNullableTrimmed(1000),
    })
    .strict(),
};

export const uploadStandaloneVersionBodySchema = {
  body: z
    .object({
      expectedCurrentVersionNumber: z.coerce
        .number()
        .int('expectedCurrentVersionNumber must be a whole number')
        .min(1, 'expectedCurrentVersionNumber must be at least 1'),
      notes: optionalNullableTrimmed(1000),
    })
    .strict(),
};
