import { formatUtcDateDDMMMYYYY, getTodayUtcInputValue, toUtcDateInputValue } from '../clientServices/enrollmentConstants';

export { formatUtcDateDDMMMYYYY, getTodayUtcInputValue, toUtcDateInputValue };

export const FILING_STATUS_META = {
  CREATED: { label: 'Created', variant: 'neutral' },
  AWAITING_DOCUMENTS: { label: 'Awaiting Documents', variant: 'warning' },
  READY_FOR_PREPARATION: { label: 'Ready for Preparation', variant: 'primary' },
  IN_PREPARATION: { label: 'In Preparation', variant: 'primary' },
  UNDER_CA_REVIEW: { label: 'Under CA Review', variant: 'teal' },
  READY_TO_FILE: { label: 'Ready to File', variant: 'teal' },
  FILED: { label: 'Filed', variant: 'success' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  ON_HOLD: { label: 'On Hold', variant: 'warning' },
  CORRECTION_REQUIRED: { label: 'Correction Required', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

export const FILING_STATUS_OPTIONS = Object.entries(FILING_STATUS_META).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

export const FILING_PRIORITY_META = {
  LOW: { label: 'Low', variant: 'neutral' },
  MEDIUM: { label: 'Medium', variant: 'primary' },
  HIGH: { label: 'High', variant: 'warning' },
  URGENT: { label: 'Urgent', variant: 'danger' },
};

export const FILING_PRIORITY_OPTIONS = Object.entries(FILING_PRIORITY_META).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

export const FILING_DUE_BUCKET_OPTIONS = [
  { value: 'ALL', label: 'All Deadlines' },
  { value: 'OVERDUE', label: 'Overdue Only' },
  { value: 'DUE_7_DAYS', label: 'Due Within 7 Days' },
];

export const MONTH_OPTIONS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

export const INDIAN_QUARTER_OPTIONS = [
  { value: 'Q1', label: 'Q1 (April – June)' },
  { value: 'Q2', label: 'Q2 (July – September)' },
  { value: 'Q3', label: 'Q3 (October – December)' },
  { value: 'Q4', label: 'Q4 (January – March)' },
];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isFutureUtcDate(value) {
  if (!isValidIsoCalendarDate(value)) return false;
  return value.trim() > getTodayUtcInputValue();
}

export function formatUtcDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatFilingStatusLabel(status) {
  return FILING_STATUS_META[status]?.label || status || '—';
}

export function getFilingStatusVariant(status) {
  return FILING_STATUS_META[status]?.variant || 'neutral';
}

export function getFilingPriorityVariant(priority) {
  return FILING_PRIORITY_META[priority]?.variant || 'neutral';
}

export function getIndianFinancialYearOptions(centerYear = new Date().getUTCFullYear()) {
  const start = Math.max(2020, centerYear - 4);
  const end = Math.min(2098, centerYear + 2);
  const options = [];
  for (let fyStart = end; fyStart >= start; fyStart -= 1) {
    const shortEnd = String((fyStart + 1) % 100).padStart(2, '0');
    const fy = `FY${fyStart}-${shortEnd}`;
    options.push({
      value: fy,
      fyStartYear: String(fyStart),
      label: fy,
    });
  }
  return options;
}

export function getDefaultIndianFyStartYear(nowDate = new Date()) {
  const month = nowDate.getUTCMonth() + 1;
  const year = nowDate.getUTCFullYear();
  return String(month >= 4 ? year : year - 1);
}

export function resolveEffectiveEnrollmentFrequency(enrollment) {
  return enrollment?.recurrenceRule?.frequency || enrollment?.service?.defaultFrequency || 'MONTHLY';
}

export function buildCanonicalPeriodKey({ frequency, month, year, fyStartYear, quarter }) {
  if (frequency === 'ONE_TIME') {
    return 'ONE_TIME';
  }
  if (frequency === 'MONTHLY') {
    if (!year || !month) return '';
    return `${year}-${month}`;
  }
  const fyNum = Number(fyStartYear);
  if (Number.isNaN(fyNum) || fyNum < 2000 || fyNum > 2099) return '';
  const fyCode = `FY${fyNum}-${String((fyNum + 1) % 100).padStart(2, '0')}`;
  if (frequency === 'QUARTERLY') {
    return quarter ? `${fyCode}-${quarter}` : '';
  }
  if (frequency === 'ANNUAL') {
    return fyCode;
  }
  return '';
}

export function validateCreateFilingValues(values) {
  const errors = {};
  if (!values.clientId) {
    errors.clientId = 'Select an active client';
  }
  if (!values.clientServiceId) {
    errors.clientServiceId = 'Select an operational client-service enrollment';
  }
  if (!values.filingPeriodKey) {
    errors.filingPeriodKey = 'Select a valid canonical filing period';
  }
  if (!isValidIsoCalendarDate(values.internalDueDate)) {
    errors.internalDueDate = 'Enter a valid internal due date (YYYY-MM-DD)';
  }
  if (!isValidIsoCalendarDate(values.statutoryDueDate)) {
    errors.statutoryDueDate = 'Enter a valid statutory due date (YYYY-MM-DD)';
  }
  if (
    isValidIsoCalendarDate(values.internalDueDate) &&
    isValidIsoCalendarDate(values.statutoryDueDate) &&
    values.internalDueDate.trim() > values.statutoryDueDate.trim()
  ) {
    errors.internalDueDate = 'Internal due date cannot be later than statutory due date';
  }
  return errors;
}

const ADMIN_PRE_FILED_EDIT_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'UNDER_CA_REVIEW',
  'READY_TO_FILE',
  'CORRECTION_REQUIRED',
  'ON_HOLD',
]);

const STAFF_PREP_EDIT_STATES = new Set([
  'CREATED',
  'AWAITING_DOCUMENTS',
  'READY_FOR_PREPARATION',
  'IN_PREPARATION',
  'CORRECTION_REQUIRED',
]);

const ASSIGNED_STAFF_REQUIRED_STATES = new Set(['IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE']);

export function filterEligibleAssignedStaff(assignments = []) {
  if (!Array.isArray(assignments)) return [];
  return assignments
    .filter((a) => Boolean(a?.isActive) && a?.staff?.status === 'ACTIVE' && Boolean(a?.staffProfileId || a?.staff?.id))
    .map((a) => ({
      ...a,
      staffProfileId: a.staffProfileId || a.staff.id,
    }));
}

export function isStaffResponsibleForFiling(filing, actorStaffProfileId = null, actorUserId = null) {
  if (!filing) return false;
  if (actorStaffProfileId && filing.assignedStaffId) {
    return filing.assignedStaffId === actorStaffProfileId;
  }
  if (actorUserId && filing.assignedStaff?.userId) {
    return filing.assignedStaff.userId === actorUserId;
  }
  return false;
}

export function getMetadataEditCapabilities(
  filing,
  actorRole,
  actorUserId = null,
  actorStaffProfileId = null
) {
  if (!filing || actorRole === 'CLIENT') {
    return { canEdit: false, fields: {}, canClearAssignedStaff: false, reason: 'Read-only view' };
  }

  if (filing.status === 'COMPLETED' || filing.status === 'CANCELLED') {
    return {
      canEdit: false,
      fields: {},
      canClearAssignedStaff: false,
      reason: `${formatFilingStatusLabel(filing.status)} filings are read-only`,
    };
  }

  if (actorRole === 'ADMIN') {
    if (filing.status === 'FILED') {
      return {
        canEdit: true,
        notesOnly: true,
        canClearAssignedStaff: false,
        fields: {
          priority: false,
          internalDueDate: false,
          statutoryDueDate: false,
          assignedStaffId: false,
          reviewerAdminId: false,
          notes: true,
        },
        reason: 'Post-filing freeze: only internal notes can be edited once FILED.',
      };
    }

    if (!ADMIN_PRE_FILED_EDIT_STATES.has(filing.status)) {
      return { canEdit: false, fields: {}, canClearAssignedStaff: false, reason: 'Metadata locked in current status' };
    }

    const assigneeState = filing.status === 'ON_HOLD' ? filing.previousActiveStatus : filing.status;
    return {
      canEdit: true,
      notesOnly: false,
      canClearAssignedStaff: !ASSIGNED_STAFF_REQUIRED_STATES.has(assigneeState),
      fields: {
        priority: true,
        internalDueDate: true,
        statutoryDueDate: true,
        assignedStaffId: true,
        reviewerAdminId: true,
        notes: true,
      },
      reason: null,
    };
  }

  if (actorRole === 'STAFF') {
    const isResponsible = isStaffResponsibleForFiling(filing, actorStaffProfileId, actorUserId);
    if (!isResponsible) {
      return {
        canEdit: false,
        fields: {},
        canClearAssignedStaff: false,
        reason: 'Only the currently assigned responsible staff member can edit filing metadata.',
      };
    }

    if (filing.status === 'ON_HOLD') {
      return {
        canEdit: true,
        notesOnly: true,
        canClearAssignedStaff: false,
        fields: {
          priority: false,
          internalDueDate: false,
          statutoryDueDate: false,
          assignedStaffId: false,
          reviewerAdminId: false,
          notes: true,
        },
        reason: 'While ON HOLD, responsible staff can update internal notes only.',
      };
    }

    if (STAFF_PREP_EDIT_STATES.has(filing.status)) {
      return {
        canEdit: true,
        notesOnly: false,
        canClearAssignedStaff: false,
        fields: {
          priority: true,
          internalDueDate: true,
          statutoryDueDate: false,
          assignedStaffId: false,
          reviewerAdminId: false,
          notes: true,
        },
        reason: null,
      };
    }

    return {
      canEdit: false,
      fields: {},
      canClearAssignedStaff: false,
      reason: `Staff cannot edit metadata while filing is ${formatFilingStatusLabel(filing.status)}.`,
    };
  }

  return { canEdit: false, fields: {}, canClearAssignedStaff: false, reason: null };
}

export const CONFIRMATION_CONTROL_COPY = {
  confirmDocumentReadiness: {
    label: 'I manually confirm that all required client documents have been received and reviewed offline.',
    note: 'Manual workflow confirmation only. Automated document upload and verification are planned for Phase 4.',
  },
  confirmPreparationComplete: {
    label: 'I manually confirm that return preparation and working checks are complete for CA review.',
    note: 'Manual preparation confirmation only. Linked filing tasks remain tracked independently without blocking transitions.',
  },
  confirmExternalSubmission: {
    label: 'I manually confirm that this filing has been submitted on the external statutory portal outside this application.',
    note: 'Records an internal confirmation and external submission date only; this application does not file on government portals.',
  },
  confirmFilingWorkComplete: {
    label: 'I explicitly confirm that all filing work and follow-ups for this engagement are complete.',
    note: 'Marks the filing COMPLETED (terminal, read-only) while preserving its original external filing date.',
  },
};
