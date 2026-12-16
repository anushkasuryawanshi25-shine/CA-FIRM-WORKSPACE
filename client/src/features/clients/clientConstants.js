import { z } from 'zod';

export const ENTITY_TYPE_OPTIONS = [
  { value: 'PROPRIETORSHIP', label: 'Proprietorship' },
  { value: 'PARTNERSHIP', label: 'Partnership' },
  { value: 'LLP', label: 'LLP' },
  { value: 'PRIVATE_LIMITED', label: 'Private Limited' },
  { value: 'PUBLIC_LIMITED', label: 'Public Limited' },
  { value: 'INDIVIDUAL', label: 'Individual' },
  { value: 'HUF', label: 'HUF' },
  { value: 'TRUST', label: 'Trust' },
];

export const CLIENT_STATUS_OPTIONS = ['ONBOARDING', 'ACTIVE', 'INACTIVE'];

export const CLIENT_STATUS_BADGE = {
  ONBOARDING: 'warning',
  ACTIVE: 'success',
  INACTIVE: 'neutral',
};

export const ASSIGNMENT_ROLE_OPTIONS = ['PRIMARY', 'SECONDARY', 'REVIEWER'];

export const ASSIGNMENT_ROLE_BADGE = {
  PRIMARY: 'primary',
  SECONDARY: 'teal',
  REVIEWER: 'neutral',
};

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
const CLIENT_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const PHONE_REGEX = /^[0-9+\-\s()]{7,20}$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatEntityType(type) {
  return ENTITY_TYPE_OPTIONS.find((item) => item.value === type)?.label || type || '—';
}

/**
 * Formats a YYYY-MM-DD (or ISO date prefix) strictly as DD MMM YYYY using UTC
 * calendar components so local timezones never shift the displayed date.
 * @param {string|null|undefined} dateValue
 * @returns {string}
 */
export function formatDateDDMMMYYYY(dateValue) {
  if (!dateValue) return 'Not set';
  const match = String(dateValue).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return 'Not set';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(utcDate.getTime()) ||
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return 'Not set';
  }

  return `${String(day).padStart(2, '0')} ${SHORT_MONTHS[month - 1]} ${year}`;
}

export const clientFormSchema = z.object({
  clientCode: z
    .string()
    .trim()
    .min(2, 'Client code must be 2-40 characters')
    .max(40)
    .transform((v) => v.toUpperCase())
    .refine((v) => CLIENT_CODE_REGEX.test(v), 'Use letters, numbers, hyphens, or underscores'),
  legalName: z.string().trim().min(2, 'Legal name is required').max(200),
  tradeName: z.string().trim().max(200).optional().default(''),
  entityType: z.enum(ENTITY_TYPE_OPTIONS.map((o) => o.value)),
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === '' || PAN_REGEX.test(v), 'PAN must match AAAAA9999A')
    .optional()
    .default(''),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === '' || GSTIN_REGEX.test(v), 'Enter a valid 15-character GSTIN')
    .optional()
    .default(''),
  tan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === '' || TAN_REGEX.test(v), 'TAN must match AAAA99999A')
    .optional()
    .default(''),
  cin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === '' || CIN_REGEX.test(v), 'Enter a valid 21-character CIN')
    .optional()
    .default(''),
  contactPerson: z.string().trim().max(150).optional().default(''),
  primaryEmail: z
    .string()
    .trim()
    .max(191)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter a valid email address')
    .optional()
    .default(''),
  primaryPhone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v === '' || PHONE_REGEX.test(v), 'Enter a valid 7-20 character phone number')
    .optional()
    .default(''),
  addressLine: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z
    .string()
    .trim()
    .max(12)
    .refine((v) => v === '' || PINCODE_REGEX.test(v), 'PIN code must be 6 digits')
    .optional()
    .default(''),
  onboardingDate: z.string().trim().optional().default(''),
  status: z.enum(['ONBOARDING', 'ACTIVE']).optional().default('ONBOARDING'),
  internalSummary: z.string().trim().max(4000).optional().default(''),
});

export function buildClientPayload(values, includeStatus = true) {
  const payload = {
    clientCode: values.clientCode.trim().toUpperCase(),
    legalName: values.legalName.trim(),
    tradeName: values.tradeName?.trim() || null,
    entityType: values.entityType,
    pan: values.pan?.trim() ? values.pan.trim().toUpperCase() : null,
    gstin: values.gstin?.trim() ? values.gstin.trim().toUpperCase() : null,
    tan: values.tan?.trim() ? values.tan.trim().toUpperCase() : null,
    cin: values.cin?.trim() ? values.cin.trim().toUpperCase() : null,
    contactPerson: values.contactPerson?.trim() || null,
    primaryEmail: values.primaryEmail?.trim() ? values.primaryEmail.trim().toLowerCase() : null,
    primaryPhone: values.primaryPhone?.trim() || null,
    addressLine: values.addressLine?.trim() || null,
    city: values.city?.trim() || null,
    state: values.state?.trim() || null,
    pincode: values.pincode?.trim() || null,
    onboardingDate: values.onboardingDate?.trim() || null,
    internalSummary: values.internalSummary?.trim() || null,
  };
  if (includeStatus && values.status) {
    payload.status = values.status;
  }
  return payload;
}
