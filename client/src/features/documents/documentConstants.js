import { formatUtcDateDDMMMYYYY, formatUtcDateTime } from '../filings/filingConstants';

export { formatUtcDateDDMMMYYYY, formatUtcDateTime };

export const DOCUMENT_VERIFICATION_STATUS_LABELS = {
  REQUESTED: 'Requested',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  ACCEPTED: 'Accepted',
  CORRECTION_REQUIRED: 'Correction Required',
  RESUBMITTED: 'Resubmitted',
  STANDALONE_STORED: 'Stored (Not subject to request verification)',
};

export const DOCUMENT_VERIFICATION_STATUS_BADGE = {
  REQUESTED: 'primary',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'teal',
  ACCEPTED: 'success',
  CORRECTION_REQUIRED: 'danger',
  RESUBMITTED: 'warning',
  STANDALONE_STORED: 'neutral',
};

export const DOCUMENT_REVIEW_DECISION_LABELS = {
  UNDER_REVIEW: 'Under Review',
  ACCEPTED: 'Accepted',
  CORRECTION_REQUIRED: 'Correction Required',
};

export const DOCUMENT_REVIEW_DECISION_BADGE = {
  UNDER_REVIEW: 'teal',
  ACCEPTED: 'success',
  CORRECTION_REQUIRED: 'danger',
};

export const UPLOAD_SOURCE_LABELS = {
  CLIENT_PORTAL: 'Client Portal',
  STAFF_OFFLINE_UPLOAD: 'Staff Offline Upload',
  FILING_ACKNOWLEDGEMENT: 'Filing Acknowledgement',
};

export const DOCUMENT_CATEGORY_OPTIONS = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'GENERAL', label: 'General' },
  { value: 'KYC', label: 'KYC' },
  { value: 'GST', label: 'GST' },
  { value: 'INCOME_TAX', label: 'Income Tax' },
  { value: 'TDS', label: 'TDS' },
  { value: 'ROC', label: 'ROC' },
  { value: 'AUDIT', label: 'Audit' },
  { value: 'FINANCIAL_STATEMENT', label: 'Financial Statements' },
  { value: 'WORKING_PAPER', label: 'Working Papers' },
  { value: 'CLIENT_REQUEST_DOCUMENT', label: 'Client Request Doc' },
  { value: 'FILING_DOCUMENT', label: 'Filing Request Doc' },
  { value: 'OTHER', label: 'Other' },
];

export const DOCUMENT_SOURCE_OPTIONS = [
  { value: 'ALL', label: 'All Sources' },
  { value: 'REQUEST_LINKED', label: 'Request-Linked' },
  { value: 'STANDALONE', label: 'Standalone Vault' },
];

export const DOCUMENT_REVIEW_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Document States' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'RESUBMITTED', label: 'Resubmitted' },
  { value: 'UNDER_REVIEW', label: 'Under Review' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'CORRECTION_REQUIRED', label: 'Correction Required' },
  { value: 'STANDALONE_STORED', label: 'Stored (Standalone)' },
];

export const DOCUMENT_SORT_OPTIONS = [
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'createdAt:desc', label: 'Uploaded (Newest)' },
  { value: 'title:asc', label: 'Title (A-Z)' },
  { value: 'fileSizeBytes:desc', label: 'File Size (Largest)' },
  { value: 'fileSizeBytes:asc', label: 'File Size (Smallest)' },
];

export function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatVerificationStatus(status) {
  return DOCUMENT_VERIFICATION_STATUS_LABELS[status] || status;
}

export function parseAllowedExtensions(acceptedFormats) {
  return String(acceptedFormats || 'pdf,jpg,jpeg,png,xlsx,csv')
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
}

export function buildAcceptAttribute(acceptedFormats) {
  return parseAllowedExtensions(acceptedFormats)
    .map((ext) => `.${ext}`)
    .join(',');
}
