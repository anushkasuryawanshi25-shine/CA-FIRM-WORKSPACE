import { z } from 'zod';

export const ENTITY_TYPES = [
  'PROPRIETORSHIP',
  'PARTNERSHIP',
  'LLP',
  'PRIVATE_LIMITED',
  'PUBLIC_LIMITED',
  'INDIVIDUAL',
  'HUF',
  'TRUST',
];

export const CLIENT_STATUSES = ['ONBOARDING', 'ACTIVE', 'INACTIVE'];
export const ASSIGNMENT_ROLES = ['PRIMARY', 'SECONDARY', 'REVIEWER'];

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
const CLIENT_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const PHONE_REGEX = /^[0-9+\-\s()]{7,20}$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

const optionalUppercasePattern = (maxLen, regex, message) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullish()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val.toUpperCase();
    })
    .refine((val) => val === undefined || val === null || regex.test(val), { message });

const optionalEmailField = z
  .string()
  .trim()
  .max(191)
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val.toLowerCase();
  })
  .refine((val) => val === undefined || val === null || z.string().email().safeParse(val).success, {
    message: 'Please enter a valid email address',
  });

const optionalPhoneField = z
  .string()
  .trim()
  .max(30)
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || PHONE_REGEX.test(val), {
    message: 'Phone number must be 7-20 characters containing digits or +, -, spaces, parentheses',
  });

const optionalPincodeField = z
  .string()
  .trim()
  .max(12)
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || PINCODE_REGEX.test(val), {
    message: 'PIN code must be a valid 6-digit postal code',
  });

const optionalDateField = z
  .string()
  .trim()
  .max(32)
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine(
    (val) => {
      if (val === undefined || val === null) return true;
      if (!ISO_DATE_REGEX.test(val)) return false;
      const parsed = new Date(`${val}T00:00:00.000Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
    },
    { message: 'Onboarding date must be a valid YYYY-MM-DD date' }
  );

export const clientIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
};

export const clientUserParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid client ID format'),
      clientUserId: z.string().uuid('Invalid client user mapping ID format'),
    })
    .strict(),
};

export const clientAssignmentParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid client ID format'),
      assignmentId: z.string().uuid('Invalid assignment ID format'),
    })
    .strict(),
};

export const listClientsSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional().default(''),
      entityType: z.enum(['ALL', ...ENTITY_TYPES]).optional().default('ALL'),
      status: z.enum(['ALL', ...CLIENT_STATUSES]).optional().default('ALL'),
      sortBy: z
        .enum(['legalName', 'clientCode', 'createdAt', 'updatedAt', 'onboardingDate', 'status'])
        .optional()
        .default('createdAt'),
      sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
    })
    .strict(),
};

const clientMutableFields = {
  clientCode: z
    .string()
    .trim()
    .min(2, 'Client code must be 2-40 characters')
    .max(40, 'Client code must be at most 40 characters')
    .transform((val) => val.toUpperCase())
    .refine((val) => CLIENT_CODE_REGEX.test(val), {
      message: 'Client code must use letters, numbers, hyphens, or underscores',
    }),
  legalName: z.string().trim().min(2, 'Legal name must be at least 2 characters').max(200),
  tradeName: optionalNullableTrimmed(200),
  entityType: z.enum(ENTITY_TYPES, {
    errorMap: () => ({ message: 'Select a valid client entity type' }),
  }),
  pan: optionalUppercasePattern(10, PAN_REGEX, 'PAN must follow format AAAAA9999A'),
  gstin: optionalUppercasePattern(15, GSTIN_REGEX, 'GSTIN must be a valid 15-character GST number'),
  tan: optionalUppercasePattern(10, TAN_REGEX, 'TAN must follow format AAAA99999A'),
  cin: optionalUppercasePattern(21, CIN_REGEX, 'CIN must be a valid 21-character corporate ID'),
  contactPerson: optionalNullableTrimmed(150),
  primaryEmail: optionalEmailField,
  primaryPhone: optionalPhoneField,
  addressLine: optionalNullableTrimmed(500),
  city: optionalNullableTrimmed(100),
  state: optionalNullableTrimmed(100),
  pincode: optionalPincodeField,
  onboardingDate: optionalDateField,
  internalSummary: optionalNullableTrimmed(4000),
};

export const createClientSchema = {
  body: z
    .object({
      ...clientMutableFields,
      status: z.enum(['ONBOARDING', 'ACTIVE']).optional().default('ONBOARDING'),
    })
    .strict(),
};

export const updateClientSchema = {
  params: clientIdParamSchema.params,
  body: z
    .object({
      clientCode: clientMutableFields.clientCode.optional(),
      legalName: clientMutableFields.legalName.optional(),
      tradeName: clientMutableFields.tradeName,
      entityType: clientMutableFields.entityType.optional(),
      pan: clientMutableFields.pan,
      gstin: clientMutableFields.gstin,
      tan: clientMutableFields.tan,
      cin: clientMutableFields.cin,
      contactPerson: clientMutableFields.contactPerson,
      primaryEmail: clientMutableFields.primaryEmail,
      primaryPhone: clientMutableFields.primaryPhone,
      addressLine: clientMutableFields.addressLine,
      city: clientMutableFields.city,
      state: clientMutableFields.state,
      pincode: clientMutableFields.pincode,
      onboardingDate: clientMutableFields.onboardingDate,
      internalSummary: clientMutableFields.internalSummary,
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable client field',
    }),
};

export const updateClientStatusSchema = {
  params: clientIdParamSchema.params,
  body: z
    .object({
      status: z.enum(CLIENT_STATUSES),
      reason: optionalNullableTrimmed(250),
    })
    .strict(),
};

export const linkClientUserSchema = {
  params: clientIdParamSchema.params,
  body: z
    .object({
      userId: z.string().uuid('Select a valid client portal user account'),
      designation: optionalNullableTrimmed(100),
      isPrimaryContact: z.boolean().optional().default(false),
    })
    .strict(),
};

export const updateClientUserSchema = {
  params: clientUserParamSchema.params,
  body: z
    .object({
      designation: optionalNullableTrimmed(100),
      isPrimaryContact: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one client portal mapping field to update',
    }),
};

export const listClientAssignmentsSchema = {
  params: clientIdParamSchema.params,
  query: z
    .object({
      includeInactive: z
        .enum(['true', 'false'])
        .optional()
        .default('false')
        .transform((val) => val === 'true'),
    })
    .strict(),
};

export const createClientAssignmentSchema = {
  params: clientIdParamSchema.params,
  body: z
    .object({
      staffProfileId: z.string().uuid('Select a valid staff member'),
      assignmentRole: z.enum(ASSIGNMENT_ROLES).optional().default('PRIMARY'),
    })
    .strict(),
};

export const updateClientAssignmentSchema = {
  params: clientAssignmentParamSchema.params,
  body: z
    .object({
      assignmentRole: z.enum(ASSIGNMENT_ROLES).optional(),
      isActive: z.boolean().optional(),
      reassignToStaffProfileId: z.string().uuid('Select a valid staff member for reassignment').optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide an updated assignment role, status, or target staff member',
    }),
};
