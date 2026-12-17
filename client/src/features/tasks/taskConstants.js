import {
  FILING_PRIORITY_META,
  FILING_PRIORITY_OPTIONS,
  filterEligibleAssignedStaff,
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  toUtcDateInputValue,
} from '../filings/filingConstants';

export {
  FILING_PRIORITY_META as TASK_PRIORITY_META,
  FILING_PRIORITY_OPTIONS as TASK_PRIORITY_OPTIONS,
  filterEligibleAssignedStaff,
  formatFilingStatusLabel,
  formatUtcDateDDMMMYYYY,
  formatUtcDateTime,
  toUtcDateInputValue,
};

export const TASK_STATUS_META = {
  TODO: { label: 'To Do', variant: 'neutral' },
  IN_PROGRESS: { label: 'In Progress', variant: 'primary' },
  BLOCKED: { label: 'Blocked', variant: 'danger' },
  DONE: { label: 'Done', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

export const TASK_STATUS_OPTIONS = Object.entries(TASK_STATUS_META).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

export const TASK_SCOPE_OPTIONS = [
  { value: 'ALL', label: 'All Accessible Tasks' },
  { value: 'MY_TASKS', label: 'My Tasks' },
  { value: 'UNASSIGNED', label: 'Unassigned Tasks' },
];

export const TASK_TYPE_OPTIONS = [
  { value: 'ALL', label: 'All Task Types' },
  { value: 'FILING_LINKED', label: 'Filing-Linked' },
  { value: 'STANDALONE', label: 'Standalone Client' },
];

export const TASK_DUE_BUCKET_OPTIONS = [
  { value: 'ALL', label: 'All Deadlines' },
  { value: 'OVERDUE', label: 'Overdue Open Tasks' },
  { value: 'DUE_7_DAYS', label: 'Due Within 7 Days' },
  { value: 'NO_DUE_DATE', label: 'No Due Date' },
];

export function formatTaskStatusLabel(status) {
  return TASK_STATUS_META[status]?.label || status || '—';
}

export function getTaskStatusVariant(status) {
  return TASK_STATUS_META[status]?.variant || 'neutral';
}

export function getTaskPriorityVariant(priority) {
  return FILING_PRIORITY_META[priority]?.variant || 'neutral';
}

export function isTaskOverdue(task) {
  if (!task || !task.dueDate) return false;
  if (!['TODO', 'IN_PROGRESS', 'BLOCKED'].includes(task.status)) return false;
  const dueIso = toUtcDateInputValue(task.dueDate);
  if (!dueIso) return false;
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    .toISOString()
    .slice(0, 10);
  return dueIso < todayUtc;
}
