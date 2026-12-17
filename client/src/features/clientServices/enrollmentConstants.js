import { z } from 'zod';
import { formatServiceFrequency } from '../services/serviceConstants';

export const ENROLLMENT_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'DISCONTINUED', label: 'Discontinued' },
];

export const ENROLLMENT_STATUS_BADGE = {
  ACTIVE: 'success',
  PAUSED: 'warning',
  DISCONTINUED: 'neutral',
};

export const EFFECTIVE_STATE_BADGE = {
  OPERATIONAL: { label: 'Operational', variant: 'success' },
  SCHEDULED: { label: 'Scheduled', variant: 'primary' },
  EXPIRED: { label: 'Expired', variant: 'warning' },
  PAUSED: { label: 'Paused', variant: 'warning' },
  DISCONTINUED: { label: 'Discontinued', variant: 'neutral' },
  BLOCKED_DEPENDENCY: { label: 'Blocked', variant: 'danger' },
};

export const RECURRENCE_FREQUENCY_OPTIONS = [
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'ANNUAL', label: 'Annual' },
];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatUtcDateDDMMMYYYY(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mmm = MONTHS_SHORT[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd} ${mmm} ${yyyy}`;
}

export function toUtcDateInputValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayUtcInputValue() {
  return toUtcDateInputValue(new Date());
}

export function formatRecurrenceSchedule(enrollment) {
  const rule = enrollment?.recurrenceRule || enrollment?.recurrence;
  if (rule) {
    return `${formatServiceFrequency(rule.frequency)} (${rule.isActive ? 'Recurring On' : 'Schedule Paused'})`;
  }
  if (enrollment?.service?.defaultFrequency === 'ONE_TIME') {
    return 'One-Time (Non-recurring)';
  }
  return 'Manual / No Recurrence';
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const enrollmentFormSchema = z
  .object({
    serviceId: z.string().trim().uuid('Select an active service'),
    checklistTemplateId: z.string().trim().optional().default(''),
    startDate: z
      .string()
      .trim()
      .refine(isValidIsoCalendarDate, 'Enter a valid start date (YYYY-MM-DD)'),
    endDate: z
      .string()
      .trim()
      .optional()
      .default('')
      .refine((v) => v === '' || isValidIsoCalendarDate(v), 'Enter a valid end date (YYYY-MM-DD)'),
    notes: z.string().trim().max(2000).optional().default(''),
    enableRecurrence: z.boolean().default(true),
    frequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).default('MONTHLY'),
    generationDayOfMonth: z.coerce.number().int().min(1, 'Day 1–28').max(28, 'Day 1–28').default(1),
    internalDueDayOffset: z.coerce.number().int().min(1, 'Min 1 day').max(60, 'Max 60 days').default(10),
    statutoryDueDayOffset: z.coerce.number().int().min(1, 'Min 1 day').max(90, 'Max 90 days').default(20),
    recurrenceActive: z.boolean().default(true),
  })
  .refine((data) => data.endDate === '' || data.endDate >= data.startDate, {
    message: 'End date cannot be earlier than start date',
    path: ['endDate'],
  })
  .refine((data) => !data.enableRecurrence || data.internalDueDayOffset <= data.statutoryDueDayOffset, {
    message: 'Internal offset cannot exceed statutory due-date offset',
    path: ['internalDueDayOffset'],
  });
