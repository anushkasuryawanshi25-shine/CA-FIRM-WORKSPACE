import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchFilings = vi.fn();
const mockFetchClientFilings = vi.fn();
const mockFetchFilingById = vi.fn();
const mockCreateFiling = vi.fn();
const mockUpdateFilingMetadata = vi.fn();
const mockTransitionFiling = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchClientAssignments = vi.fn();
const mockFetchServices = vi.fn();
const mockFetchClientEnrollments = vi.fn();
const mockFetchStaffList = vi.fn();
const mockFetchUsers = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/filings.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchFilingsRequest: (...args) => mockFetchFilings(...args),
    fetchClientFilingsRequest: (...args) => mockFetchClientFilings(...args),
    fetchFilingByIdRequest: (...args) => mockFetchFilingById(...args),
    createFilingRequest: (...args) => mockCreateFiling(...args),
    updateFilingMetadataRequest: (...args) => mockUpdateFilingMetadata(...args),
    transitionFilingRequest: (...args) => mockTransitionFiling(...args),
  };
});

vi.mock('@/api/clients.api', () => ({
  fetchClientsRequest: (...args) => mockFetchClients(...args),
  fetchClientAssignmentsRequest: (...args) => mockFetchClientAssignments(...args),
}));

vi.mock('@/api/services.api', () => ({
  fetchServicesRequest: (...args) => mockFetchServices(...args),
}));

vi.mock('@/api/clientServices.api', () => ({
  fetchClientEnrollmentsRequest: (...args) => mockFetchClientEnrollments(...args),
}));

vi.mock('@/api/staff.api', () => ({
  fetchStaffListRequest: (...args) => mockFetchStaffList(...args),
}));

vi.mock('@/api/users.api', () => ({
  fetchUsersRequest: (...args) => mockFetchUsers(...args),
}));

vi.mock('@/api/tasks.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchFilingTasksRequest: vi.fn().mockResolvedValue({
      tasks: [],
      counts: { total: 0, open: 0, todo: 0, inProgress: 0, blocked: 0, done: 0, cancelled: 0, overdue: 0, completionPercentage: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    }),
  };
});

import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { ClientShell } from '../src/layouts/ClientShell.jsx';
import { RoleRoute } from '../src/routes/AuthGuards.jsx';
import { WorkspaceHomePage } from '../src/features/workspace/WorkspaceHomePage.jsx';
import { ClientPortalHomePage } from '../src/features/clients/ClientPortalHomePage.jsx';
import { FilingsDirectoryPage } from '../src/features/filings/FilingsDirectoryPage.jsx';
import { FilingDetailsPage } from '../src/features/filings/FilingDetailsPage.jsx';
import { FilingFormDialog } from '../src/features/filings/FilingFormDialog.jsx';
import { EditFilingMetadataDialog } from '../src/features/filings/EditFilingMetadataDialog.jsx';
import { ClientFilingsSection } from '../src/features/filings/ClientFilingsSection.jsx';
import { ClientPortalFilingsPage } from '../src/features/filings/ClientPortalFilingsPage.jsx';
import { ClientPortalFilingDetailsPage } from '../src/features/filings/ClientPortalFilingDetailsPage.jsx';
import {
  buildCanonicalPeriodKey,
  filterEligibleAssignedStaff,
  getMetadataEditCapabilities,
  isFutureUtcDate,
  isStaffResponsibleForFiling,
  isValidIsoCalendarDate,
  validateCreateFilingValues,
} from '../src/features/filings/filingConstants.js';
import { SEARCH_DEBOUNCE_MS } from '../src/features/services/useCatalogFilters.js';
import { getSafeRedirectPath } from '../src/lib/redirects.js';

function setNativeValue(element, value) {
  const proto =
    element instanceof dom.window.HTMLSelectElement
      ? dom.window.HTMLSelectElement.prototype
      : element instanceof dom.window.HTMLTextAreaElement
        ? dom.window.HTMLTextAreaElement.prototype
        : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter.call(element, value);
}

async function flushUi(ms = 20) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await act(async () => {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(5);
    await Promise.resolve();
  });
}

async function typeIntoInput(input, text, { perKeyMs = 40 } = {}) {
  for (const ch of text) {
    await act(async () => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      const nextValue = input.value.slice(0, start) + ch + input.value.slice(end);
      setNativeValue(input, nextValue);
      if (input.setSelectionRange) {
        input.setSelectionRange(start + 1, start + 1);
      }
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      if (perKeyMs > 0) {
        await vi.advanceTimersByTimeAsync(perKeyMs);
      }
    });
  }
}

function mountApp(element, { initialEntries = ['/'], queryClient = null } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const qc =
    queryClient ||
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

  act(() => {
    root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{element}</MemoryRouter>
      </QueryClientProvider>
    );
  });

  return {
    container,
    queryClient: qc,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

const SAMPLE_FILING_ADMIN = {
  id: 'fil-1',
  clientId: 'cli-1',
  serviceId: 'svc-1',
  clientServiceId: 'enr-1',
  checklistTemplateId: 'tpl-1',
  assignedStaffId: 'sp-1',
  reviewerAdminId: 'adm-1',
  filingPeriodKey: '2026-10',
  periodLabel: 'October 2026',
  financialYear: 'FY2026-27',
  status: 'IN_PREPARATION',
  previousActiveStatus: null,
  priority: 'HIGH',
  internalDueDate: '2026-11-10T00:00:00.000Z',
  statutoryDueDate: '2026-11-20T00:00:00.000Z',
  filedAt: null,
  completedAt: null,
  cancelledAt: null,
  notes: 'Confidential internal staff guidance',
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
  client: { id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP', entityType: 'LLP', status: 'ACTIVE' },
  service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', requiresReceiptFile: true, isActive: true },
  checklistTemplate: { id: 'tpl-1', name: 'GST Standard Pack', serviceId: 'svc-1', isDefaultForService: true, isActive: true },
  assignedStaff: { id: 'sp-1', userId: 'staff-1', fullName: 'Staff One', designation: 'Senior Associate' },
  reviewerAdmin: { id: 'adm-1', fullName: 'Partner One', email: 'partner1@firm.test' },
  createdBy: { id: 'adm-1', fullName: 'Partner One', email: 'partner1@firm.test', role: 'ADMIN' },
  statusHistory: [
    {
      id: 'h-1',
      fromStatus: null,
      toStatus: 'CREATED',
      reason: 'Initial manual filing created',
      createdAt: '2026-11-01T10:00:00.000Z',
      changedBy: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN' },
    },
    {
      id: 'h-2',
      fromStatus: 'IN_PREPARATION',
      toStatus: 'UNDER_CA_REVIEW',
      reason: 'Submitted draft return',
      metadata: { confirmationType: 'MANUAL_PREPARATION_COMPLETE' },
      createdAt: '2026-11-02T09:00:00.000Z',
      changedBy: { id: 'staff-1', fullName: 'Staff One', role: 'STAFF' },
    },
    {
      id: 'h-3',
      fromStatus: 'UNDER_CA_REVIEW',
      toStatus: 'CORRECTION_REQUIRED',
      reason: 'Reconcile GSTR-2B mismatch',
      metadata: { reviewOutcome: 'CORRECTION_REQUIRED' },
      createdAt: '2026-11-02T09:30:00.000Z',
      changedBy: { id: 'adm-2', fullName: 'Partner Two', role: 'ADMIN' },
    },
  ],
  availableTransitions: [
    {
      toStatus: 'UNDER_CA_REVIEW',
      actionType: 'SUBMIT_FOR_CA_REVIEW',
      label: 'Submit for CA Review',
      isResume: false,
      reasonRequired: true,
      requiredConfirmationField: 'confirmPreparationComplete',
      requiresFiledAt: false,
      canExecuteNow: true,
      blockedCode: null,
      blockedReason: null,
    },
    {
      toStatus: 'IN_PREPARATION',
      actionType: 'START_PREPARATION',
      label: 'Start Preparation',
      isResume: false,
      reasonRequired: false,
      requiredConfirmationField: null,
      requiresFiledAt: false,
      canExecuteNow: false,
      blockedCode: 'INVALID_STAFF_ASSIGNMENT',
      blockedReason: 'Assign an active staff member first',
    },
    {
      toStatus: 'CANCELLED',
      actionType: 'CANCEL_FILING',
      label: 'Cancel Filing',
      isResume: false,
      reasonRequired: true,
      requiredConfirmationField: null,
      requiresFiledAt: false,
      canExecuteNow: true,
      blockedCode: null,
      blockedReason: null,
    },
  ],
};

describe('Phase 3B Batch 3 Part 5 — Frontend Filing Management & State Machine Tests', () => {
  const mounted = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'));

    mockFetchFilings.mockResolvedValue({
      filings: [SAMPLE_FILING_ADMIN],
      counts: {
        total: 4,
        active: 3,
        awaitingDocuments: 1,
        underReview: 1,
        overdue: 1,
        dueWithinSevenDays: 1,
        completed: 1,
      },
      countsScope: 'AUTHORIZED_BASE_SCOPE',
      pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
    });
    mockFetchClientFilings.mockResolvedValue({
      client: { id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP', status: 'ACTIVE' },
      filings: [SAMPLE_FILING_ADMIN],
      counts: { total: 1, active: 1, awaitingDocuments: 0, underReview: 0, overdue: 0, dueWithinSevenDays: 0, completed: 0 },
      countsScope: 'AUTHORIZED_CLIENT_SCOPE',
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    mockFetchFilingById.mockResolvedValue(SAMPLE_FILING_ADMIN);
    mockFetchClients.mockResolvedValue({
      clients: [{ id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP', status: 'ACTIVE' }],
    });
    mockFetchServices.mockResolvedValue({
      services: [{ id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', defaultFrequency: 'MONTHLY' }],
    });
    mockFetchClientEnrollments.mockResolvedValue({
      enrollments: [
        {
          id: 'enr-1',
          status: 'ACTIVE',
          isCurrentlyOperational: true,
          startDate: '2026-04-01T00:00:00.000Z',
          endDate: null,
          service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', defaultFrequency: 'MONTHLY' },
          checklistTemplate: { id: 'tpl-1', name: 'GST Standard Pack' },
          recurrenceRule: { frequency: 'MONTHLY', internalDueDayOffset: 10, statutoryDueDayOffset: 20 },
        },
        {
          id: 'enr-2',
          status: 'ACTIVE',
          isCurrentlyOperational: true,
          startDate: '2026-04-01T00:00:00.000Z',
          endDate: null,
          service: { id: 'svc-2', code: 'TDS_26Q', name: 'TDS 26Q Quarterly', defaultFrequency: 'QUARTERLY' },
          checklistTemplate: null,
          recurrenceRule: { frequency: 'QUARTERLY', internalDueDayOffset: 15, statutoryDueDayOffset: 30 },
        },
        {
          id: 'enr-paused',
          status: 'PAUSED',
          isCurrentlyOperational: false,
          startDate: '2026-04-01T00:00:00.000Z',
          service: { id: 'svc-3', code: 'ITR_6', name: 'ITR-6', defaultFrequency: 'ANNUAL' },
        },
      ],
    });
    mockFetchClientAssignments.mockResolvedValue([
      {
        id: 'asgn-1',
        clientId: 'cli-1',
        staffProfileId: 'sp-1',
        assignmentRole: 'PRIMARY',
        isActive: true,
        staff: { id: 'sp-1', userId: 'staff-1', fullName: 'Staff One', status: 'ACTIVE' },
      },
    ]);
    mockFetchStaffList.mockResolvedValue({
      staff: [{ id: 'sp-1', user: { fullName: 'Staff One' }, employeeCode: 'EMP-01' }],
    });
    mockFetchUsers.mockResolvedValue({
      users: [{ id: 'adm-1', fullName: 'Partner One', email: 'partner1@firm.test' }],
    });
  });

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop().unmount();
    }
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('validates canonical period builders, dates, redirects, and role/state metadata capabilities', () => {
    expect(buildCanonicalPeriodKey({ frequency: 'MONTHLY', year: '2026', month: '11' })).toBe('2026-11');
    expect(buildCanonicalPeriodKey({ frequency: 'QUARTERLY', fyStartYear: '2026', quarter: 'Q3' })).toBe('FY2026-27-Q3');
    expect(buildCanonicalPeriodKey({ frequency: 'ANNUAL', fyStartYear: '2026' })).toBe('FY2026-27');
    expect(buildCanonicalPeriodKey({ frequency: 'ONE_TIME' })).toBe('ONE_TIME');

    expect(isValidIsoCalendarDate('2026-02-28')).toBe(true);
    expect(isValidIsoCalendarDate('2026-02-30')).toBe(false);
    expect(isFutureUtcDate('2026-12-17')).toBe(false);
    expect(isFutureUtcDate('2026-12-18')).toBe(true);

    expect(
      validateCreateFilingValues({
        clientId: 'cli-1',
        clientServiceId: 'enr-1',
        filingPeriodKey: '2026-11',
        internalDueDate: '2026-12-25',
        statutoryDueDate: '2026-12-20',
      }).internalDueDate
    ).toMatch(/cannot be later/i);

    expect(getSafeRedirectPath('/admin/filings', 'ADMIN')).toBe('/admin/filings');
    expect(getSafeRedirectPath('/staff/filings', 'STAFF')).toBe('/staff/filings');
    expect(getSafeRedirectPath('/client/filings', 'CLIENT')).toBe('/client/filings');
    expect(getSafeRedirectPath('/admin/filings', 'CLIENT')).toBe('/client');

    // STAFF responsibility strictly matches StaffProfile.id against assignedStaffId (never confuses User.id with StaffProfile.id)
    expect(isStaffResponsibleForFiling({ assignedStaffId: 'sp-1', assignedStaff: { userId: 'staff-1' } }, 'sp-1', 'staff-1')).toBe(true);
    expect(isStaffResponsibleForFiling({ assignedStaffId: 'sp-1', assignedStaff: { userId: 'staff-1' } }, 'sp-2', 'sp-1')).toBe(false);
    expect(getMetadataEditCapabilities({ status: 'FILED' }, 'ADMIN', 'adm-1').notesOnly).toBe(true);
    expect(getMetadataEditCapabilities({ status: 'COMPLETED' }, 'ADMIN', 'adm-1').canEdit).toBe(false);
    expect(
      getMetadataEditCapabilities({ status: 'ON_HOLD', assignedStaff: { userId: 'staff-1' } }, 'STAFF', 'staff-1').notesOnly
    ).toBe(true);
    expect(
      getMetadataEditCapabilities({ status: 'UNDER_CA_REVIEW', assignedStaff: { userId: 'staff-1' } }, 'STAFF', 'staff-1').canEdit
    ).toBe(false);
    expect(
      getMetadataEditCapabilities({ status: 'IN_PREPARATION', assignedStaff: { userId: 'staff-2' } }, 'STAFF', 'staff-1').canEdit
    ).toBe(false);
    expect(getMetadataEditCapabilities({ status: 'CREATED' }, 'CLIENT', 'cli-u1').canEdit).toBe(false);
  });

  it('wires role-scoped Filings links in shells and enforces RouteGuard access', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', email: 'p1@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      isAuthenticated: true,
      isLoading: false,
      logout: vi.fn(),
    });
    const mAdmin = mountApp(<WorkspaceShell />, { initialEntries: ['/admin/filings'] });
    mounted.push(mAdmin);
    await flushUi();
    expect(mAdmin.container.innerHTML).toContain('href="/admin/filings"');

    // CLIENT blocked from /admin/filings via RoleRoute
    mockUseAuth.mockReturnValue({
      user: { id: 'cu-1', fullName: 'Client Rep', email: 'c@corp.test', role: 'CLIENT', status: 'ACTIVE' },
      isAuthenticated: true,
      isLoading: false,
      logout: vi.fn(),
    });
    const mGuard = mountApp(
      <Routes>
        <Route element={<RoleRoute allowedRoles={['ADMIN', 'STAFF']} />}>
          <Route path="/admin/filings" element={<div>Admin Filings Secret</div>} />
        </Route>
        <Route path="/unauthorized" element={<div>Unauthorized Access</div>} />
      </Routes>,
      { initialEntries: ['/admin/filings'] }
    );
    mounted.push(mGuard);
    await flushUi();
    expect(mGuard.container.textContent).toContain('Unauthorized Access');
    expect(mGuard.container.textContent).not.toContain('Admin Filings Secret');

    const mClientShell = mountApp(<ClientShell />, { initialEntries: ['/client/filings'] });
    mounted.push(mClientShell);
    await flushUi();
    expect(mClientShell.container.innerHTML).toContain('href="/client/filings"');
    expect(mClientShell.container.textContent).toContain('My Filings');
  });

  it('preserves search focus, debounces, resets page on filters, displays genuine summary counts, and isolates STAFF calls', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE' },
    });

    const m = mountApp(<FilingsDirectoryPage />);
    mounted.push(m);
    await flushUi();

    // STAFF sees genuine summary cards, "Assigned to You", and NEVER calls ADMIN-only GET /staff
    expect(m.container.textContent).toContain('Total Filings');
    expect(m.container.textContent).toContain('4');
    expect(m.container.textContent).toContain('Assigned to You');
    expect(mockFetchStaffList).not.toHaveBeenCalled();

    const searchInput = m.container.querySelector('input[aria-label="Search filings"]');
    expect(searchInput).toBeTruthy();
    act(() => searchInput.focus());

    await typeIntoInput(searchInput, 'GSTR');
    expect(dom.window.document.activeElement).toBe(searchInput);
    expect(searchInput.value).toBe('GSTR');

    await flushUi(SEARCH_DEBOUNCE_MS + 30);
    expect(dom.window.document.activeElement).toBe(searchInput);
    expect(mockFetchFilings).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'GSTR', page: 1 }),
      expect.any(Object)
    );

    // Clear Filters restores defaults
    const clearBtn = [...m.container.querySelectorAll('button')].find((b) => b.textContent.includes('Clear Filters'));
    expect(clearBtn).toBeTruthy();
    await act(async () => {
      clearBtn.click();
    });
    await flushUi();
    expect(searchInput.value).toBe('');
  });

  it('validates Create Filing period switching, date rules, and STAFF assignment notice', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE' },
    });

    const m = mountApp(<FilingsDirectoryPage />);
    mounted.push(m);
    await flushUi();

    const createBtn = [...m.container.querySelectorAll('button')].find((b) => b.textContent.includes('Create Filing'));
    await act(async () => {
      createBtn.click();
    });
    await flushUi();

    // Portal renders dialog into document.body
    expect(document.body.textContent).toContain('automatically assigned to your staff profile');
    expect(document.body.querySelector('#create-filing-staff')).toBeNull();
    expect(document.body.querySelector('#create-filing-reviewer')).toBeNull();

    const clientSelect = document.body.querySelector('#create-filing-client');
    await act(async () => {
      setNativeValue(clientSelect, 'cli-1');
      clientSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    // Only operational enrollments appear (paused enr-paused excluded)
    const enrSelect = document.body.querySelector('#create-filing-enrollment');
    expect(enrSelect.innerHTML).toContain('GSTR_3B');
    expect(enrSelect.innerHTML).toContain('TDS_26Q');
    expect(enrSelect.innerHTML).not.toContain('ITR_6');

    // Select QUARTERLY TDS_26Q -> switches period selectors to Indian FY + Quarter
    await act(async () => {
      setNativeValue(enrSelect, 'enr-2');
      enrSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();
    expect(document.body.querySelector('#filing-period-quarter')).toBeTruthy();
    expect(document.body.querySelector('#filing-period-month')).toBeNull();

    // Invalid due date order (internal > statutory) blocked before POST
    const internalInput = document.body.querySelector('#create-internal-due');
    const statutoryInput = document.body.querySelector('#create-statutory-due');
    await act(async () => {
      setNativeValue(internalInput, '2026-12-25');
      internalInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      setNativeValue(statutoryInput, '2026-12-20');
      statutoryInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });

    const submitCreate = [...document.body.querySelectorAll('button[type="submit"]')].find((b) =>
      b.textContent.includes('Create Filing')
    );
    await act(async () => {
      submitCreate.click();
    });
    await flushUi();
    expect(document.body.textContent).toContain('Internal due date cannot be later than statutory due date');
    expect(mockCreateFiling).not.toHaveBeenCalled();
  });

  it('renders FilingDetailsPage backend-driven transitions, disabled blocked reasons, confirmation dialog, and stale conflicts', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE' },
    });

    const staleErr = new Error('Expected filing status IN_PREPARATION, but current status is UNDER_CA_REVIEW.');
    staleErr.code = 'STALE_STATUS_CONFLICT';
    mockTransitionFiling.mockRejectedValueOnce(staleErr);

    const m = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-1'] }
    );
    mounted.push(m);
    await flushUi();

    // Disabled blocked action & reason displayed directly from backend availableTransitions
    const startPrepBtn = [...m.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Start Preparation')
    );
    expect(startPrepBtn.disabled).toBe(true);
    expect(m.container.textContent).toContain('Assign an active staff member first');

    // Timeline distinguishes acting CA Admin from designated reviewer without progress bars
    expect(m.container.textContent).toContain('Partner Two (ADMIN)');
    expect(m.container.textContent).toContain('Acting CA Admin differed from designated reviewer');

    // Open Submit for CA Review dialog -> confirmation checkbox unchecked by default
    const submitReviewBtn = [...m.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Submit for CA Review')
    );
    await act(async () => {
      submitReviewBtn.click();
    });
    await flushUi();

    const checkbox = document.body.querySelector('input[type="checkbox"]');
    const reasonBox = document.body.querySelector('#transition-reason');
    const confirmBtn = [...document.body.querySelectorAll('button[type="submit"]')].find(
      (b) => b.textContent.trim() === 'Submit for CA Review'
    );
    expect(checkbox.checked).toBe(false);
    expect(confirmBtn.disabled).toBe(true);

    // Check confirmation & enter reason -> submits exact concurrency tokens + confirmation
    await act(async () => {
      checkbox.click();
      setNativeValue(reasonBox, 'Working papers completed');
      reasonBox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();
    expect(confirmBtn.disabled).toBe(false);

    await act(async () => {
      confirmBtn.click();
    });
    await flushUi();

    expect(mockTransitionFiling).toHaveBeenCalledTimes(1);
    expect(mockTransitionFiling).toHaveBeenCalledWith('fil-1', {
      expectedCurrentStatus: 'IN_PREPARATION',
      expectedUpdatedAt: '2026-11-02T10:00:00.000Z',
      toStatus: 'UNDER_CA_REVIEW',
      reason: 'Working papers completed',
      confirmPreparationComplete: true,
    });

    // Stale conflict preserves form state & prompts manual refresh without auto-retrying
    expect(document.body.textContent).toContain('Refresh Latest Filing State');
    expect(mockTransitionFiling).toHaveBeenCalledTimes(1);

    // Refresh loads latest state (now UNDER_CA_REVIEW), clears error banner, preserves typed reason, and disables invalid submit
    mockFetchFilingById.mockResolvedValueOnce({
      ...SAMPLE_FILING_ADMIN,
      status: 'UNDER_CA_REVIEW',
      updatedAt: '2026-11-02T11:00:00.000Z',
      availableTransitions: [
        {
          toStatus: 'READY_TO_FILE',
          actionType: 'CA_APPROVE',
          label: 'Approve (Ready to File)',
          isResume: false,
          reasonRequired: false,
          requiredConfirmationField: null,
          requiresFiledAt: false,
          canExecuteNow: true,
          blockedCode: null,
          blockedReason: null,
        },
      ],
    });
    const refreshBtn = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Refresh Latest Filing State')
    );
    await act(async () => {
      refreshBtn.click();
    });
    await flushUi();
    expect(document.body.textContent).toContain('This transition is no longer available because the filing moved to Under CA Review');
    expect(reasonBox.value).toBe('Working papers completed');
    expect(confirmBtn.disabled).toBe(true);
  });

  it('validates external filedAt confirmation and prevents future dates in TransitionDialog', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE' },
    });
    mockFetchFilingById.mockResolvedValue({
      ...SAMPLE_FILING_ADMIN,
      status: 'READY_TO_FILE',
      availableTransitions: [
        {
          toStatus: 'FILED',
          actionType: 'RECORD_EXTERNAL_FILING',
          label: 'Mark as Filed',
          isResume: false,
          reasonRequired: true,
          requiredConfirmationField: 'confirmExternalSubmission',
          requiresFiledAt: true,
          canExecuteNow: true,
          blockedCode: null,
          blockedReason: null,
        },
      ],
    });

    const m = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-1'] }
    );
    mounted.push(m);
    await flushUi();

    const markFiledBtn = [...m.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Mark as Filed')
    );
    await act(async () => {
      markFiledBtn.click();
    });
    await flushUi();

    const dateInput = document.body.querySelector('#transition-filed-at');
    expect(dateInput.value).toBe('2026-12-17');

    await act(async () => {
      setNativeValue(dateInput, '2026-12-25');
      dateInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    expect(document.body.textContent).toContain('External filing date cannot be in the future');
    const confirmBtn = [...document.body.querySelectorAll('button[type="submit"]')].find(
      (b) => b.textContent.trim() === 'Mark as Filed'
    );
    expect(confirmBtn.disabled).toBe(true);
  });

  it('renders ClientPortalFilingsPage and ClientPortalFilingDetailsPage strictly client-safe, and integrates ClientFilingsSection', async () => {
    const clientSafeFiling = {
      id: 'fil-1',
      clientId: 'cli-1',
      serviceId: 'svc-1',
      filingPeriodKey: '2026-10',
      periodLabel: 'October 2026',
      financialYear: 'FY2026-27',
      status: 'FILED',
      statutoryDueDate: '2026-11-20T00:00:00.000Z',
      filedAt: '2026-11-18T00:00:00.000Z',
      completedAt: null,
      client: { id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP' },
      service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST' },
      statusHistory: [{ id: 'h-1', fromStatus: 'READY_TO_FILE', toStatus: 'FILED', createdAt: '2026-11-18T10:00:00.000Z' }],
    };

    mockUseAuth.mockReturnValue({
      user: { id: 'cu-1', fullName: 'Client Rep', role: 'CLIENT', status: 'ACTIVE', clients: [{ id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP' }] },
    });
    mockFetchFilings.mockResolvedValueOnce({
      filings: [clientSafeFiling],
      counts: { total: 1, active: 1, overdue: 0, dueWithinSevenDays: 0, completed: 0 },
      countsScope: 'AUTHORIZED_BASE_SCOPE',
      pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
    });
    mockFetchFilingById.mockResolvedValueOnce(clientSafeFiling);

    const mPortal = mountApp(<ClientPortalFilingsPage />);
    mounted.push(mPortal);
    await flushUi();
    expect(mockFetchServices).not.toHaveBeenCalled();
    expect(mPortal.container.textContent).toContain('My Filings');
    expect(mPortal.container.textContent).toContain('GSTR-3B Monthly');
    expect(mPortal.container.textContent).not.toContain('Create Filing');
    expect(mPortal.container.querySelector('select[aria-label="Filter by priority"]')).toBeNull();

    const mPortalDetail = mountApp(
      <Routes>
        <Route path="/client/filings/:filingId" element={<ClientPortalFilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/client/filings/fil-1'] }
    );
    mounted.push(mPortalDetail);
    await flushUi();
    expect(mPortalDetail.container.textContent).toContain('18 Nov 2026');
    expect(mPortalDetail.container.textContent).not.toContain('Workflow Actions');
    expect(mPortalDetail.container.textContent).not.toContain('Internal Notes');
    expect(mPortalDetail.container.textContent).not.toContain('Edit Metadata');

    // Client Profile integration via ClientFilingsSection uses client-scoped endpoint
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE' },
    });
    const mSection = mountApp(
      <ClientFilingsSection
        client={{ id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP', status: 'ACTIVE' }}
        basePath="/admin"
      />
    );
    mounted.push(mSection);
    await flushUi();
    expect(mockFetchClientFilings).toHaveBeenCalledWith('cli-1', expect.any(Object), expect.any(Object));
    expect(mSection.container.textContent).toContain('Filings (1)');
    expect(mSection.container.textContent).toContain('Apex Precision LLP');
  });

  it('handles loading, error retry, and empty state cleanly inside FilingsDirectoryPage without unmounting toolbar', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE' },
    });
    mockFetchFilings.mockRejectedValueOnce(new Error('Database temporarily unavailable'));

    const m = mountApp(<FilingsDirectoryPage />);
    mounted.push(m);
    await flushUi();

    expect(m.container.querySelector('input[aria-label="Search filings"]')).toBeTruthy();
    expect(m.container.textContent).toContain('Unable to load filings');
    expect(m.container.textContent).toContain('Database temporarily unavailable');

    mockFetchFilings.mockResolvedValueOnce({
      filings: [],
      counts: { total: 0, active: 0, awaitingDocuments: 0, underReview: 0, overdue: 0, dueWithinSevenDays: 0, completed: 0 },
      countsScope: 'AUTHORIZED_BASE_SCOPE',
      pagination: { page: 1, limit: 15, total: 0, totalPages: 1 },
    });

    const retryBtn = [...m.container.querySelectorAll('button')].find((b) => b.textContent.includes('Retry'));
    await act(async () => {
      retryBtn.click();
    });
    await flushUi();

    expect(m.container.textContent).toContain('No filings created yet');
  });

  it('populates ADMIN Assigned Staff dropdowns from real client assignment DTO (staff.status), excludes ineligible staff, refreshes on client change, and distinguishes loading/error/empty states', async () => {
    // Unit verification of helper against exact formatAssignmentItem DTO shape
    const filtered = filterEligibleAssignedStaff([
      {
        id: 'a-active',
        staffProfileId: 'sp-postman',
        assignmentRole: 'PRIMARY',
        isActive: true,
        staff: { id: 'sp-postman', fullName: 'Postman Test Staff', status: 'ACTIVE' },
      },
      {
        id: 'a-suspended',
        staffProfileId: 'sp-susp',
        assignmentRole: 'SECONDARY',
        isActive: true,
        staff: { id: 'sp-susp', fullName: 'Suspended Staff', status: 'SUSPENDED' },
      },
      {
        id: 'a-removed',
        staffProfileId: 'sp-rem',
        assignmentRole: 'PRIMARY',
        isActive: false,
        staff: { id: 'sp-rem', fullName: 'Removed Staff', status: 'ACTIVE' },
      },
    ]);
    expect(filtered.map((x) => x.staffProfileId)).toEqual(['sp-postman']);

    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', role: 'ADMIN', status: 'ACTIVE' },
    });
    mockFetchClients.mockResolvedValue({
      clients: [
        { id: 'cli-abc', clientCode: 'CA-ENT-001', legalName: 'ABC Technologies Pvt. Ltd.', status: 'ACTIVE' },
        { id: 'cli-beta', clientCode: 'CA-ENT-002', legalName: 'Beta Trading Co.', status: 'ACTIVE' },
      ],
    });
    // Rohan Mehta is ACTIVE on firm directory (/staff) with NO client assignment -> must never appear for cli-abc
    mockFetchStaffList.mockResolvedValue({
      staff: [
        { id: 'sp-postman', user: { fullName: 'Postman Test Staff', status: 'ACTIVE' } },
        { id: 'sp-rohan', user: { fullName: 'Rohan Mehta', status: 'ACTIVE' } },
      ],
    });

    mockFetchClientAssignments.mockImplementation(async (clientId) => {
      if (clientId === 'cli-abc') {
        return [
          {
            id: 'asgn-postman',
            clientId: 'cli-abc',
            staffProfileId: 'sp-postman',
            assignmentRole: 'PRIMARY',
            isActive: true,
            staff: { id: 'sp-postman', userId: 'u-p', fullName: 'Postman Test Staff', designation: 'Associate', status: 'ACTIVE' },
          },
          {
            id: 'asgn-susp',
            clientId: 'cli-abc',
            staffProfileId: 'sp-susp',
            assignmentRole: 'SECONDARY',
            isActive: true,
            staff: { id: 'sp-susp', userId: 'u-s', fullName: 'Suspended User', designation: 'Exec', status: 'SUSPENDED' },
          },
          {
            id: 'asgn-removed',
            clientId: 'cli-abc',
            staffProfileId: 'sp-rem',
            assignmentRole: 'REVIEWER',
            isActive: false,
            staff: { id: 'sp-rem', userId: 'u-r', fullName: 'Removed Assignee', designation: 'Exec', status: 'ACTIVE' },
          },
        ];
      }
      if (clientId === 'cli-beta') {
        return [];
      }
      throw new Error('Assignments service unreachable');
    });

    const mCreate = mountApp(
      <FilingFormDialog open onOpenChange={vi.fn()} role="ADMIN" onSubmitFiling={vi.fn()} />
    );
    mounted.push(mCreate);
    await flushUi();

    const clientSelect = document.body.querySelector('#create-filing-client');
    await act(async () => {
      setNativeValue(clientSelect, 'cli-abc');
      clientSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const createStaffSelect = document.body.querySelector('#create-filing-staff');
    const createOptionTexts = [...createStaffSelect.querySelectorAll('option')].map((o) => o.textContent);
    expect(createOptionTexts).toEqual(['Unassigned (assign later)', 'Postman Test Staff (PRIMARY)']);
    expect(createStaffSelect.innerHTML).not.toContain('Rohan Mehta');
    expect(createStaffSelect.innerHTML).not.toContain('Suspended User');
    expect(createStaffSelect.innerHTML).not.toContain('Removed Assignee');

    // Switch client to cli-beta -> refreshes options and shows genuinely empty state hint
    await act(async () => {
      setNativeValue(clientSelect, 'cli-beta');
      clientSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();
    expect(mockFetchClientAssignments).toHaveBeenCalledWith('cli-beta', {}, expect.any(Object));
    expect([...document.body.querySelector('#create-filing-staff').querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'Unassigned (assign later)',
    ]);
    expect(document.body.textContent).toContain('No active assigned staff for this client');

    mCreate.unmount();

    // Error state check when assignments request fails
    mockFetchClientAssignments.mockRejectedValueOnce(new Error('Failed to load assignments'));
    const mEditErr = mountApp(
      <EditFilingMetadataDialog
        open
        onOpenChange={vi.fn()}
        filing={{ ...SAMPLE_FILING_ADMIN, clientId: 'cli-abc', assignedStaffId: null }}
        role="ADMIN"
        actorUserId="adm-1"
        onSubmitMetadata={vi.fn()}
      />
    );
    mounted.push(mEditErr);
    await flushUi();
    expect(document.body.textContent).toContain('Failed to load assignments');
    mEditErr.unmount();

    // EditFilingMetadataDialog renders eligible staff properly for cli-abc:
    // - In IN_PREPARATION, clearing assigned staff is forbidden so only eligible assigned staff appear
    const mEditOk = mountApp(
      <EditFilingMetadataDialog
        open
        onOpenChange={vi.fn()}
        filing={{ ...SAMPLE_FILING_ADMIN, clientId: 'cli-abc', assignedStaffId: 'sp-postman' }}
        role="ADMIN"
        actorUserId="adm-1"
        onSubmitMetadata={vi.fn()}
      />
    );
    mounted.push(mEditOk);
    await flushUi();
    const editStaffOptionsPrep = [...document.body.querySelector('#edit-filing-staff').querySelectorAll('option')].map(
      (o) => o.textContent
    );
    expect(editStaffOptionsPrep).toEqual(['Postman Test Staff (PRIMARY)']);
    mEditOk.unmount();

    // - In CREATED, Unassigned option remains available alongside Postman Test Staff
    const mEditCreated = mountApp(
      <EditFilingMetadataDialog
        open
        onOpenChange={vi.fn()}
        filing={{ ...SAMPLE_FILING_ADMIN, status: 'CREATED', clientId: 'cli-abc', assignedStaffId: 'sp-postman' }}
        role="ADMIN"
        actorUserId="adm-1"
        onSubmitMetadata={vi.fn()}
      />
    );
    mounted.push(mEditCreated);
    await flushUi();
    const editStaffOptionsCreated = [...document.body.querySelector('#edit-filing-staff').querySelectorAll('option')].map(
      (o) => o.textContent
    );
    expect(editStaffOptionsCreated).toEqual(['Unassigned', 'Postman Test Staff (PRIMARY)']);
  });

  it('prevents long workflow button overflow, avoids duplicate Confirm Confirm wording, and renders accurate dashboard copy', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'adm-1', fullName: 'Partner One', email: 'p1@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logoutAll: vi.fn(),
    });
    mockFetchFilingById.mockResolvedValue({
      ...SAMPLE_FILING_ADMIN,
      status: 'AWAITING_DOCUMENTS',
      availableTransitions: [
        {
          toStatus: 'READY_FOR_PREPARATION',
          actionType: 'CONFIRM_DOCUMENTS_READY',
          label: 'Confirm Documents Ready',
          isResume: false,
          reasonRequired: true,
          requiredConfirmationField: 'confirmDocumentReadiness',
          requiresFiledAt: false,
          canExecuteNow: true,
          blockedCode: null,
          blockedReason: null,
        },
        {
          toStatus: 'READY_FOR_PREPARATION',
          actionType: 'BYPASS_DOCUMENTS_FOR_PREPARATION',
          label: 'Move to Ready for Preparation (No Docs Needed)',
          isResume: false,
          reasonRequired: true,
          requiredConfirmationField: null,
          requiresFiledAt: false,
          canExecuteNow: true,
          blockedCode: null,
          blockedReason: null,
        },
      ],
    });

    const mDetails = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-1'] }
    );
    mounted.push(mDetails);
    await flushUi();

    const longActionBtn = [...mDetails.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Move to Ready for Preparation (No Docs Needed)')
    );
    expect(longActionBtn).toBeTruthy();
    expect(longActionBtn.className).toContain('whitespace-normal');
    expect(longActionBtn.className).toContain('h-auto');

    const docsReadyBtn = [...mDetails.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Confirm Documents Ready')
    );
    await act(async () => {
      docsReadyBtn.click();
    });
    await flushUi();

    const dialogSubmit = [...document.body.querySelectorAll('button[type="submit"]')].find((b) =>
      b.textContent.includes('Confirm Documents Ready')
    );
    expect(dialogSubmit.textContent.trim()).toBe('Confirm Documents Ready');
    expect(document.body.textContent).not.toContain('Confirm Confirm');
    mDetails.unmount();

    // Dashboard descriptions accurately reflect active Services & Filings for ADMIN, STAFF, and CLIENT
    const mHomeAdmin = mountApp(<WorkspaceHomePage />);
    mounted.push(mHomeAdmin);
    await flushUi();
    expect(mHomeAdmin.container.textContent).toContain('filing lifecycle workflows');
    expect(mHomeAdmin.container.textContent).toContain('internal task tracking are active');
    expect(mHomeAdmin.container.textContent).not.toContain('Services, Filings, and Document workflows will be added');
    mHomeAdmin.unmount();

    mockUseAuth.mockReturnValue({
      user: { id: 'cu-1', fullName: 'Client Rep', email: 'c@corp.test', role: 'CLIENT', status: 'ACTIVE' },
    });
    const mHomeClient = mountApp(<ClientPortalHomePage />);
    mounted.push(mHomeClient);
    await flushUi();
    expect(mHomeClient.container.textContent).toContain('enrolled services, and compliance filing timelines');
    expect(mHomeClient.container.textContent).not.toContain('and filing tracking views will appear here in subsequent phases');
  });
});
