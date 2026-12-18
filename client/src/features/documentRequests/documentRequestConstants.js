import { formatUtcDateDDMMMYYYY, formatUtcDateTime, toUtcDateInputValue } from '../filings/filingConstants';

export { formatUtcDateDDMMMYYYY, formatUtcDateTime, toUtcDateInputValue };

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

export const DEFAULT_ACCEPTED_FORMATS = 'pdf,jpg,jpeg,png,xlsx,csv';
export const MAX_REQUEST_FILE_SIZE_MB = 15;

export const DOCUMENT_REQUEST_STATUS_LABELS = {
  OPEN: 'Open',
  PARTIALLY_SUBMITTED: 'Partially Submitted',
  UNDER_REVIEW: 'Under Review',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const DOCUMENT_REQUEST_STATUS_BADGE = {
  OPEN: 'primary',
  PARTIALLY_SUBMITTED: 'warning',
  UNDER_REVIEW: 'teal',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

export const REQUEST_ITEM_STATUS_LABELS = {
  REQUESTED: 'Requested',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  ACCEPTED: 'Accepted',
  CORRECTION_REQUIRED: 'Correction Required',
  RESUBMITTED: 'Resubmitted',
};

export const REQUEST_ITEM_STATUS_BADGE = {
  REQUESTED: 'primary',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'teal',
  ACCEPTED: 'success',
  CORRECTION_REQUIRED: 'danger',
  RESUBMITTED: 'warning',
};

export const REQUEST_TYPE_LABELS = {
  CLIENT_GENERAL: 'General Client Request',
  FILING_SPECIFIC: 'Filing-Specific Request',
};

export const ASSIGNMENT_RECOVERY_REASON_LABELS = {
  UNASSIGNED: 'Responsible staff member is unassigned',
  STAFF_INACTIVE: 'Responsible staff account is no longer active',
  STAFF_UNASSIGNED_FROM_CLIENT: 'Responsible staff member is no longer assigned to this client',
  FILING_STAFF_MISMATCH: 'Request responsibility differs from parent filing assignee',
};

export const EXCEPTIONAL_CANCEL_REASON_LABELS = {
  CLIENT_INACTIVE: 'Client profile is INACTIVE',
  PARENT_FILING_COMPLETED: 'Parent compliance filing is COMPLETED',
  PARENT_FILING_CANCELLED: 'Parent compliance filing is CANCELLED',
  NO_ELIGIBLE_RESPONSIBLE_STAFF: 'No eligible active staff member remains on this client',
};

export const STAFF_CREATABLE_FILING_STATUSES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

export const DOCUMENT_REQUEST_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'OPEN', label: 'Open' },
  { value: 'PARTIALLY_SUBMITTED', label: 'Partially Submitted' },
  { value: 'UNDER_REVIEW', label: 'Under Review' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const DOCUMENT_REQUEST_TYPE_OPTIONS = [
  { value: 'ALL', label: 'All Types' },
  { value: 'FILING_SPECIFIC', label: 'Filing-Specific' },
  { value: 'CLIENT_GENERAL', label: 'General Client' },
];

export const DOCUMENT_REQUEST_DUE_BUCKET_OPTIONS = [
  { value: 'ALL', label: 'All Deadlines' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'DUE_7_DAYS', label: 'Due <= 7 Days' },
  { value: 'NO_DUE_DATE', label: 'No Overall Deadline' },
];

export const DOCUMENT_REQUEST_SORT_OPTIONS = [
  { value: 'dueDate:asc', label: 'Due Date (Earliest First)' },
  { value: 'dueDate:desc', label: 'Due Date (Latest First)' },
  { value: 'createdAt:desc', label: 'Created (Newest First)' },
  { value: 'updatedAt:desc', label: 'Updated (Recent First)' },
  { value: 'status:asc', label: 'Status (A-Z)' },
];

export const CLIENT_DOCUMENT_REQUEST_SORT_OPTIONS = [
  { value: 'dueDate:asc', label: 'Due Date (Earliest First)' },
  { value: 'createdAt:desc', label: 'Requested (Newest First)' },
  { value: 'status:asc', label: 'Status' },
];

export function formatDocumentRequestStatus(status) {
  return DOCUMENT_REQUEST_STATUS_LABELS[status] || status;
}

export function formatRequestItemStatus(status) {
  return REQUEST_ITEM_STATUS_LABELS[status] || status;
}

export function parseAcceptedFormatsList(value) {
  return String(value || DEFAULT_ACCEPTED_FORMATS)
    .split(',')
    .map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
}

export function toggleFormatInList(currentValue, ext) {
  const normalized = parseAcceptedFormatsList(currentValue);
  const exists = normalized.includes(ext);
  if (exists) {
    if (normalized.length <= 1) {
      return normalized.join(',');
    }
    return normalized.filter((item) => item !== ext).join(',');
  }
  return [...normalized, ext].join(',');
}
