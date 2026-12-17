import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Info } from 'lucide-react';
import { fetchClientsRequest, fetchClientAssignmentsRequest } from '@/api/clients.api';
import { fetchClientEnrollmentsRequest } from '@/api/clientServices.api';
import { fetchUsersRequest } from '@/api/users.api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import {
  FILING_PRIORITY_OPTIONS,
  INDIAN_QUARTER_OPTIONS,
  MONTH_OPTIONS,
  buildCanonicalPeriodKey,
  filterEligibleAssignedStaff,
  formatUtcDateDDMMMYYYY,
  getDefaultIndianFyStartYear,
  getIndianFinancialYearOptions,
  resolveEffectiveEnrollmentFrequency,
  validateCreateFilingValues,
} from './filingConstants';

const FY_OPTIONS = getIndianFinancialYearOptions();

function getDefaultPeriodParts() {
  const now = new Date();
  const monthNum = now.getUTCMonth() + 1;
  const yearStr = String(now.getUTCFullYear());
  const monthStr = String(monthNum).padStart(2, '0');
  const fyStartYear = getDefaultIndianFyStartYear(now);
  let quarter = 'Q1';
  if (monthNum >= 7 && monthNum <= 9) quarter = 'Q2';
  else if (monthNum >= 10 && monthNum <= 12) quarter = 'Q3';
  else if (monthNum <= 3) quarter = 'Q4';

  return { month: monthStr, year: yearStr, fyStartYear, quarter };
}

export function FilingFormDialog({
  open,
  onOpenChange,
  role = 'ADMIN',
  fixedClient = null,
  onSubmitFiling,
  submitting = false,
  serverError = null,
}) {
  const isAdmin = role === 'ADMIN';
  const defaultPeriod = useMemo(() => getDefaultPeriodParts(), []);

  const [clientId, setClientId] = useState(fixedClient?.id || '');
  const [clientServiceId, setClientServiceId] = useState('');
  const [month, setMonth] = useState(defaultPeriod.month);
  const [year, setYear] = useState(defaultPeriod.year);
  const [fyStartYear, setFyStartYear] = useState(defaultPeriod.fyStartYear);
  const [quarter, setQuarter] = useState(defaultPeriod.quarter);
  const [internalDueDate, setInternalDueDate] = useState('');
  const [statutoryDueDate, setStatutoryDueDate] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [reviewerAdminId, setReviewerAdminId] = useState('');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    const defaults = getDefaultPeriodParts();
    setClientId(fixedClient?.id || '');
    setClientServiceId('');
    setMonth(defaults.month);
    setYear(defaults.year);
    setFyStartYear(defaults.fyStartYear);
    setQuarter(defaults.quarter);
    setInternalDueDate('');
    setStatutoryDueDate('');
    setPriority('MEDIUM');
    setAssignedStaffId('');
    setReviewerAdminId('');
    setNotes('');
    setFieldErrors({});
  }, [open, fixedClient?.id]);

  // Eligible non-inactive clients (ONBOARDING and ACTIVE; STAFF sees assigned active-scope clients)
  const clientsQuery = useQuery({
    queryKey: ['filing-create-clients', role],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 100, sortBy: 'legalName', sortOrder: 'asc' }, { signal }),
    enabled: open && !fixedClient,
  });

  // Enrollments for chosen client
  const enrollmentsQuery = useQuery({
    queryKey: ['filing-create-enrollments', clientId],
    queryFn: ({ signal }) =>
      fetchClientEnrollmentsRequest(clientId, { status: 'ACTIVE', limit: 100, sortBy: 'serviceName', sortOrder: 'asc' }, { signal }),
    enabled: open && Boolean(clientId),
  });

  // Client-assigned active staff (ADMIN only)
  const clientAssignmentsQuery = useQuery({
    queryKey: ['filing-create-client-staff', clientId],
    queryFn: ({ signal }) => fetchClientAssignmentsRequest(clientId, {}, { signal }),
    enabled: open && isAdmin && Boolean(clientId),
    staleTime: 0,
  });

  // Active ADMIN users for designated reviewer selector (ADMIN only)
  const reviewerAdminsQuery = useQuery({
    queryKey: ['filing-create-reviewer-admins'],
    queryFn: ({ signal }) => fetchUsersRequest({ role: 'ADMIN', status: 'ACTIVE', limit: 100 }, { signal }),
    enabled: open && isAdmin,
  });

  const clientOptions = useMemo(() => {
    if (fixedClient) return [fixedClient];
    return (clientsQuery.data?.clients || []).filter((c) => c.status !== 'INACTIVE');
  }, [fixedClient, clientsQuery.data]);

  const allActiveEnrollments = enrollmentsQuery.data?.enrollments || [];
  const operationalEnrollments = useMemo(
    () => allActiveEnrollments.filter((enr) => enr.isCurrentlyOperational),
    [allActiveEnrollments]
  );
  const nonOperationalCount = allActiveEnrollments.length - operationalEnrollments.length;

  const selectedEnrollment = useMemo(
    () => operationalEnrollments.find((enr) => enr.id === clientServiceId) || null,
    [operationalEnrollments, clientServiceId]
  );

  const effectiveFrequency = selectedEnrollment ? resolveEffectiveEnrollmentFrequency(selectedEnrollment) : 'MONTHLY';

  const canonicalPeriodKey = useMemo(() => {
    if (!selectedEnrollment) return '';
    return buildCanonicalPeriodKey({
      frequency: effectiveFrequency,
      month,
      year,
      fyStartYear,
      quarter,
    });
  }, [selectedEnrollment, effectiveFrequency, month, year, fyStartYear, quarter]);

  const eligibleClientStaff = useMemo(
    () => filterEligibleAssignedStaff(clientAssignmentsQuery.data),
    [clientAssignmentsQuery.data]
  );

  const activeAdmins = reviewerAdminsQuery.data?.users || [];

  const handleClientChange = (nextClientId) => {
    setClientId(nextClientId);
    setClientServiceId('');
    setAssignedStaffId('');
    setFieldErrors((prev) => ({ ...prev, clientId: undefined, clientServiceId: undefined }));
  };

  const handleEnrollmentChange = (nextEnrollmentId) => {
    setClientServiceId(nextEnrollmentId);
    const defaults = getDefaultPeriodParts();
    setMonth(defaults.month);
    setYear(defaults.year);
    setFyStartYear(defaults.fyStartYear);
    setQuarter(defaults.quarter);
    setFieldErrors((prev) => ({ ...prev, clientServiceId: undefined, filingPeriodKey: undefined }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const values = {
      clientId,
      clientServiceId,
      filingPeriodKey: canonicalPeriodKey,
      internalDueDate,
      statutoryDueDate,
    };
    const errors = validateCreateFilingValues(values);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    const payload = {
      clientServiceId,
      filingPeriodKey: canonicalPeriodKey,
      internalDueDate: internalDueDate.trim(),
      statutoryDueDate: statutoryDueDate.trim(),
      priority,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };

    if (isAdmin) {
      if (assignedStaffId) payload.assignedStaffId = assignedStaffId;
      if (reviewerAdminId) payload.reviewerAdminId = reviewerAdminId;
    }

    onSubmitFiling(payload);
  };

  const yearChoices = useMemo(() => {
    const nowY = new Date().getUTCFullYear();
    return [String(nowY - 2), String(nowY - 1), String(nowY), String(nowY + 1), String(nowY + 2)];
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create Compliance Filing</DialogTitle>
          <DialogDescription>
            Initiate a filing record anchored to an operational client-service enrollment and canonical filing period.
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="flex items-start gap-2 rounded-md border border-red-200 bg-danger-soft/60 p-3 text-xs text-danger" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">{serverError.message}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isAdmin && (
            <div className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Filings you create are automatically assigned to your staff profile. Only clients where you hold an active assignment can be selected.
              </span>
            </div>
          )}

          {/* Client Selector */}
          <FormField label="Client" htmlFor="create-filing-client" required error={fieldErrors.clientId}>
            <select
              id="create-filing-client"
              value={clientId}
              disabled={Boolean(fixedClient) || submitting}
              onChange={(e) => handleClientChange(e.target.value)}
              className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:bg-slate-50"
            >
              <option value="">Select an active client...</option>
              {clientOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName} ({c.clientCode})
                </option>
              ))}
            </select>
          </FormField>

          {/* Operational Enrollment Selector */}
          <FormField
            label="Operational Service Enrollment"
            htmlFor="create-filing-enrollment"
            required
            error={fieldErrors.clientServiceId}
            hint={
              clientId && nonOperationalCount > 0
                ? `${nonOperationalCount} paused/scheduled/expired enrollment(s) omitted (only OPERATIONAL enrollments are eligible).`
                : 'Select the active enrollment whose service, checklist reference, and frequency apply.'
            }
          >
            <select
              id="create-filing-enrollment"
              value={clientServiceId}
              disabled={!clientId || enrollmentsQuery.isLoading || submitting}
              onChange={(e) => handleEnrollmentChange(e.target.value)}
              className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:bg-slate-50"
            >
              <option value="">
                {!clientId
                  ? 'Select a client first...'
                  : enrollmentsQuery.isLoading
                    ? 'Loading enrollments...'
                    : operationalEnrollments.length === 0
                      ? 'No operational enrollments available for this client'
                      : 'Select an operational enrollment...'}
              </option>
              {operationalEnrollments.map((enr) => (
                <option key={enr.id} value={enr.id}>
                  {enr.service?.code} — {enr.service?.name} ({resolveEffectiveEnrollmentFrequency(enr)})
                </option>
              ))}
            </select>
          </FormField>

          {/* Enrollment metadata reference */}
          {selectedEnrollment && (
            <div className="rounded-md border border-line bg-slate-50/80 px-3 py-2 text-xs text-slate-600 space-y-1">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  <strong className="text-navy">Effective Window:</strong>{' '}
                  {formatUtcDateDDMMMYYYY(selectedEnrollment.startDate)} –{' '}
                  {selectedEnrollment.endDate ? formatUtcDateDDMMMYYYY(selectedEnrollment.endDate) : 'Open-ended'}
                </span>
                <span>
                  <strong className="text-navy">Checklist Ref:</strong>{' '}
                  {selectedEnrollment.checklistTemplate?.name || 'None linked'}
                </span>
              </div>
              {selectedEnrollment.recurrenceRule && (
                <p className="text-[11px] text-slate-500">
                  Configured recurrence reminder offsets (reference only, not official statutory deadlines): internal +
                  {selectedEnrollment.recurrenceRule.internalDueDayOffset}d, statutory +
                  {selectedEnrollment.recurrenceRule.statutoryDueDayOffset}d.
                </p>
              )}
            </div>
          )}

          {/* Frequency-Driven Canonical Filing Period Inputs */}
          {selectedEnrollment && (
            <div className="rounded-md border border-line bg-surface p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Canonical Filing Period ({effectiveFrequency})
                </span>
                <span className="font-mono text-xs font-semibold text-primary">
                  Key: {canonicalPeriodKey || '—'}
                </span>
              </div>

              {effectiveFrequency === 'MONTHLY' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Month" htmlFor="filing-period-month" required>
                    <select
                      id="filing-period-month"
                      value={month}
                      disabled={submitting}
                      onChange={(e) => setMonth(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                    >
                      {MONTH_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Calendar Year" htmlFor="filing-period-year" required>
                    <select
                      id="filing-period-year"
                      value={year}
                      disabled={submitting}
                      onChange={(e) => setYear(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                    >
                      {yearChoices.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
              )}

              {effectiveFrequency === 'QUARTERLY' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Indian Financial Year" htmlFor="filing-period-fy" required>
                    <select
                      id="filing-period-fy"
                      value={fyStartYear}
                      disabled={submitting}
                      onChange={(e) => setFyStartYear(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                    >
                      {FY_OPTIONS.map((fy) => (
                        <option key={fy.value} value={fy.fyStartYear}>
                          {fy.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Indian FY Quarter" htmlFor="filing-period-quarter" required>
                    <select
                      id="filing-period-quarter"
                      value={quarter}
                      disabled={submitting}
                      onChange={(e) => setQuarter(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                    >
                      {INDIAN_QUARTER_OPTIONS.map((q) => (
                        <option key={q.value} value={q.value}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
              )}

              {effectiveFrequency === 'ANNUAL' && (
                <FormField label="Indian Financial Year (Apr – Mar)" htmlFor="filing-period-annual-fy" required>
                  <select
                    id="filing-period-annual-fy"
                    value={fyStartYear}
                    disabled={submitting}
                    onChange={(e) => setFyStartYear(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                  >
                    {FY_OPTIONS.map((fy) => (
                      <option key={fy.value} value={fy.fyStartYear}>
                        {fy.label}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}

              {effectiveFrequency === 'ONE_TIME' && (
                <p className="text-xs text-slate-600">
                  Fixed non-recurring period: <span className="font-mono font-semibold text-navy">ONE_TIME</span>
                </p>
              )}

              {fieldErrors.filingPeriodKey && (
                <p className="text-xs font-medium text-danger">{fieldErrors.filingPeriodKey}</p>
              )}
            </div>
          )}

          {/* Deadlines & Priority */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField
              label="Internal Target Due"
              htmlFor="create-internal-due"
              required
              error={fieldErrors.internalDueDate}
            >
              <Input
                id="create-internal-due"
                type="date"
                value={internalDueDate}
                disabled={submitting}
                onChange={(e) => {
                  setInternalDueDate(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, internalDueDate: undefined }));
                }}
              />
            </FormField>

            <FormField
              label="Statutory Due Date"
              htmlFor="create-statutory-due"
              required
              error={fieldErrors.statutoryDueDate}
            >
              <Input
                id="create-statutory-due"
                type="date"
                value={statutoryDueDate}
                disabled={submitting}
                onChange={(e) => {
                  setStatutoryDueDate(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, statutoryDueDate: undefined }));
                }}
              />
            </FormField>

            <FormField label="Priority" htmlFor="create-filing-priority">
              <select
                id="create-filing-priority"
                value={priority}
                disabled={submitting}
                onChange={(e) => setPriority(e.target.value)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
              >
                {FILING_PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          {/* ADMIN-only assignment & reviewer selectors */}
          {isAdmin && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label="Assigned Staff (Optional)"
                htmlFor="create-filing-staff"
                error={
                  clientId && clientAssignmentsQuery.isError
                    ? clientAssignmentsQuery.error?.message || 'Unable to load assigned staff for this client'
                    : undefined
                }
                hint={
                  !clientId
                    ? 'Select a client first to view its actively assigned staff.'
                    : clientAssignmentsQuery.isLoading
                      ? 'Loading assigned staff...'
                      : clientAssignmentsQuery.isError
                        ? undefined
                        : eligibleClientStaff.length === 0
                          ? 'No active assigned staff for this client. Leave unassigned or assign staff on the Client Profile.'
                          : 'Only ACTIVE staff holding an active assignment on this client.'
                }
              >
                <select
                  id="create-filing-staff"
                  value={assignedStaffId}
                  disabled={!clientId || clientAssignmentsQuery.isLoading || submitting}
                  onChange={(e) => setAssignedStaffId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy disabled:bg-slate-50"
                >
                  <option value="">
                    {clientId && clientAssignmentsQuery.isLoading
                      ? 'Loading assigned staff...'
                      : 'Unassigned (assign later)'}
                  </option>
                  {eligibleClientStaff.map((a) => (
                    <option key={a.staffProfileId} value={a.staffProfileId}>
                      {a.staff?.fullName} ({a.assignmentRole})
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField
                label="Designated CA Reviewer (Optional)"
                htmlFor="create-filing-reviewer"
                hint="Active ADMIN user responsible for CA review."
              >
                <select
                  id="create-filing-reviewer"
                  value={reviewerAdminId}
                  disabled={submitting}
                  onChange={(e) => setReviewerAdminId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                >
                  <option value="">Auto-assign upon review</option>
                  {activeAdmins.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          )}

          {/* Internal Notes */}
          <FormField label="Internal Preparation Notes (Optional)" htmlFor="create-filing-notes">
            <textarea
              id="create-filing-notes"
              rows={3}
              maxLength={4000}
              value={notes}
              disabled={submitting}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal coordination notes for staff/CA review (never shown to CLIENT users)..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={!clientServiceId || !canonicalPeriodKey}>
              Create Filing
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
