import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchClientDetails = vi.fn();
const mockFetchClientEnrollments = vi.fn();
const mockFetchClientFilings = vi.fn();
const mockFetchFilings = vi.fn();
const mockFetchFilingById = vi.fn();
const mockTransitionFiling = vi.fn();
const mockFetchServices = vi.fn();
const mockFetchStaffList = vi.fn();
const mockFetchClientTasks = vi.fn();
const mockFetchFilingTasks = vi.fn();
const mockFetchTaskById = vi.fn();
const mockUpdateTaskMetadata = vi.fn();
const mockFetchUsers = vi.fn();
const mockUpdateUserStatus = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/clients.api', () => ({
  fetchClientsRequest: (...args) => mockFetchClients(...args),
  fetchClientDetailsRequest: (...args) => mockFetchClientDetails(...args),
  fetchEligiblePortalUsersRequest: vi.fn().mockResolvedValue([]),
  fetchClientAssignmentsRequest: vi.fn().mockResolvedValue([]),
  createClientRequest: vi.fn(),
  updateClientRequest: vi.fn(),
  updateClientStatusRequest: vi.fn(),
  linkClientPortalUserRequest: vi.fn(),
  updateClientPortalUserRequest: vi.fn(),
  unlinkClientPortalUserRequest: vi.fn(),
  assignStaffToClientRequest: vi.fn(),
  updateClientAssignmentRequest: vi.fn(),
  removeClientAssignmentRequest: vi.fn(),
}));

vi.mock('@/api/clientServices.api', () => ({
  fetchClientEnrollmentsRequest: (...args) => mockFetchClientEnrollments(...args),
  fetchServiceEnrollmentsRequest: vi.fn().mockResolvedValue({ enrollments: [], counts: {}, pagination: {} }),
  fetchGlobalEnrollmentsRequest: vi.fn().mockResolvedValue({ enrollments: [], pagination: {} }),
  createClientEnrollmentRequest: vi.fn(),
  updateClientServiceRequest: vi.fn(),
  updateClientServiceStatusRequest: vi.fn(),
}));

vi.mock('@/api/filings.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchFilingsRequest: (...args) => mockFetchFilings(...args),
    fetchClientFilingsRequest: (...args) => mockFetchClientFilings(...args),
    fetchFilingByIdRequest: (...args) => mockFetchFilingById(...args),
    transitionFilingRequest: (...args) => mockTransitionFiling(...args),
  };
});

vi.mock('@/api/services.api', () => ({
  fetchServicesRequest: (...args) => mockFetchServices(...args),
  fetchAllActiveServicesRequest: vi.fn().mockResolvedValue({ services: [] }),
  fetchServiceByIdRequest: vi.fn(),
  createServiceRequest: vi.fn(),
  updateServiceRequest: vi.fn(),
}));

vi.mock('@/api/staff.api', () => ({
  fetchStaffListRequest: (...args) => mockFetchStaffList(...args),
  updateStaffProfileRequest: vi.fn(),
}));

vi.mock('@/api/tasks.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchClientTasksRequest: (...args) => mockFetchClientTasks(...args),
    fetchFilingTasksRequest: (...args) => mockFetchFilingTasks(...args),
    fetchTaskByIdRequest: (...args) => mockFetchTaskById(...args),
    updateTaskMetadataRequest: (...args) => mockUpdateTaskMetadata(...args),
  };
});

vi.mock('@/api/users.api', () => ({
  fetchUsersRequest: (...args) => mockFetchUsers(...args),
  updateUserStatusRequest: (...args) => mockUpdateUserStatus(...args),
  fetchDevOutboxRequest: vi.fn().mockResolvedValue({ messages: [] }),
  createUserRequest: vi.fn(),
  resendActivationRequest: vi.fn(),
  fetchUserDetailsRequest: vi.fn(),
  updateUserRequest: vi.fn(),
  clearDevOutboxRequest: vi.fn(),
}));

import { TaskToolbar } from '../src/features/tasks/TaskToolbar.jsx';
import { EditTaskDialog } from '../src/features/tasks/EditTaskDialog.jsx';
import { TasksTableSection } from '../src/features/tasks/TasksTableSection.jsx';
import { ClientDetailsPage } from '../src/features/clients/ClientDetailsPage.jsx';
import { FilingsDirectoryPage } from '../src/features/filings/FilingsDirectoryPage.jsx';
import { ClientPortalFilingsPage } from '../src/features/filings/ClientPortalFilingsPage.jsx';
import { FilingDetailsPage } from '../src/features/filings/FilingDetailsPage.jsx';
import { FilingTransitionDialog } from '../src/features/filings/FilingTransitionDialog.jsx';
import { UsersManagementPage } from '../src/features/users/UsersManagementPage.jsx';
import {
  invalidateClientQueries,
  invalidateEnrollmentQueries,
  invalidateServiceAndChecklistQueries,
  invalidateUserAndStaffQueries,
} from '../src/api/invalidation.js';

async function flushUi() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function mountApp(ui, { initialEntries = ['/'] } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRoot(container);
  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe('Phase 3B Batch 5 — Integrated Frontend Regression Checks', () => {
  const mounted = [];

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: {
        id: 'admin-1',
        role: 'ADMIN',
        fullName: 'Firm Admin',
        staffProfile: null,
      },
    });
    mockFetchServices.mockResolvedValue({ services: [], pagination: { page: 1, totalPages: 1, total: 0 } });
    mockFetchClients.mockResolvedValue({ clients: [], pagination: { page: 1, totalPages: 1, total: 0 } });
    mockFetchStaffList.mockResolvedValue({ staff: [], pagination: { page: 1, totalPages: 1, total: 0 } });
    mockFetchClientEnrollments.mockResolvedValue({
      enrollments: [],
      counts: { total: 0, active: 0, paused: 0, discontinued: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });
    mockFetchClientFilings.mockResolvedValue({
      filings: [],
      counts: { total: 0, active: 0, awaitingDocuments: 0, readyForPreparation: 0, inPreparation: 0, underCaReview: 0, readyToFile: 0, filed: 0, completed: 0, onHold: 0, correctionRequired: 0, cancelled: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });
    mockFetchClientTasks.mockResolvedValue({
      tasks: [],
      counts: { total: 0, open: 0, todo: 0, inProgress: 0, blocked: 0, done: 0, cancelled: 0, overdue: 0, completionPercentage: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });
    mockFetchFilingTasks.mockResolvedValue({
      tasks: [],
      counts: { total: 1, open: 1, todo: 0, inProgress: 0, blocked: 1, done: 0, cancelled: 0, overdue: 0, completionPercentage: 0 },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });
  });

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop().unmount();
    }
    document.body.innerHTML = '';
  });

  it('fixes TaskToolbar Clear Filters binding and EditTaskDialog normalized apiClient error conflict handling', async () => {
    const resetFilters = vi.fn();
    const m1 = mountApp(
      <TaskToolbar
        filters={{
          state: {
            searchInput: 'ITR',
            appliedSearch: 'ITR',
            filters: { scope: 'ALL', status: 'ALL', priority: 'ALL', dueBucket: 'ALL', taskType: 'ALL', clientId: '', assignedToId: '' },
            sort: 'dueDate:asc',
          },
          isFiltered: true,
          resetFilters,
          setSearchInput: vi.fn(),
          submitSearch: vi.fn(),
          clearSearch: vi.fn(),
          setFilter: vi.fn(),
          setSort: vi.fn(),
        }}
        role="ADMIN"
      />
    );
    mounted.push(m1);
    const clearBtn = [...m1.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Clear Filters')
    );
    expect(clearBtn).toBeTruthy();
    act(() => clearBtn.click());
    expect(resetFilters).toHaveBeenCalledTimes(1);
    m1.unmount();

    const onRefreshTask = vi.fn();
    const m2 = mountApp(
      <EditTaskDialog
        open
        onOpenChange={vi.fn()}
        task={{
          id: 't1',
          clientId: 'c1',
          title: 'Collect Bank Statements',
          priority: 'HIGH',
          updatedAt: '2026-12-16T10:00:00.000Z',
        }}
        role="ADMIN"
        onSubmitMetadata={vi.fn()}
        onRefreshTask={onRefreshTask}
        serverError={{
          code: 'STALE_TASK_CONFLICT',
          message: 'Task modified concurrently by another user.',
        }}
      />
    );
    mounted.push(m2);
    await flushUi();
    const refreshBtn = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Refresh Latest Task')
    );
    expect(document.body.textContent).toContain('Task modified concurrently by another user.');
    expect(refreshBtn).toBeTruthy();
    act(() => refreshBtn.click());
    expect(onRefreshTask).toHaveBeenCalledTimes(1);
  });

  it('mounts ClientTasksSection on ClientDetailsPage with INACTIVE guard and renders clickable client links in TasksTableSection', async () => {
    mockFetchClientDetails.mockResolvedValue({
      id: 'cli-inactive',
      clientCode: 'INACT-01',
      legalName: 'Dormant Traders LLP',
      entityType: 'LLP',
      status: 'INACTIVE',
      assignments: [],
      clientUsers: [],
      auditLogs: [],
    });

    const mClient = mountApp(
      <Routes>
        <Route path="/admin/clients/:clientId" element={<ClientDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/clients/cli-inactive'] }
    );
    mounted.push(mClient);
    await flushUi();

    expect(mockFetchClientTasks).toHaveBeenCalledWith('cli-inactive', expect.any(Object), expect.any(Object));
    expect(mClient.container.textContent).toContain('Internal Client Tasks');
    const createFilingBtn = [...mClient.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Create Filing')
    );
    const createTaskBtn = [...mClient.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Create Task')
    );
    expect(createFilingBtn?.disabled).toBe(true);
    expect(createTaskBtn?.disabled).toBe(true);
    mClient.unmount();

    const mTable = mountApp(
      <TasksTableSection
        tasks={[
          {
            id: 't-100',
            title: 'Verify GSTR-2B',
            clientId: 'cli-1',
            client: { id: 'cli-1', legalName: 'ABC Technologies Pvt. Ltd.', clientCode: 'CA-ENT-001' },
            status: 'TODO',
            priority: 'HIGH',
          },
        ]}
        basePath="/admin/tasks"
        filingBasePath="/admin/filings"
      />
    );
    mounted.push(mTable);
    const clientLink = [...mTable.container.querySelectorAll('a')].find((a) =>
      a.textContent.includes('ABC Technologies Pvt. Ltd.')
    );
    expect(clientLink?.getAttribute('href')).toBe('/admin/clients/cli-1');
  });

  it('prevents STAFF 403 on FilingsDirectoryPage services dropdown and renders FilingTaskAdvisory non-blockingly', async () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'staff-1',
        role: 'STAFF',
        fullName: 'Staff Member',
        staffProfile: { id: 'sp-1' },
      },
    });
    mockFetchFilings.mockResolvedValue({
      filings: [],
      counts: { total: 0, active: 0, awaitingDocuments: 0, readyForPreparation: 0, inPreparation: 0, underCaReview: 0, readyToFile: 0, filed: 0, completed: 0, onHold: 0, correctionRequired: 0, cancelled: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });

    const mDir = mountApp(<FilingsDirectoryPage role="STAFF" />);
    mounted.push(mDir);
    await flushUi();

    expect(mockFetchServices).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: 'true' }),
      expect.any(Object)
    );
    mDir.unmount();

    const mDialog = mountApp(
      <FilingTransitionDialog
        open
        onOpenChange={vi.fn()}
        filing={{
          id: 'fil-1',
          status: 'IN_PREPARATION',
          updatedAt: '2026-12-17T10:00:00.000Z',
          service: { name: 'GSTR-3B' },
          periodLabel: 'Dec 2026',
          availableTransitions: [
            {
              toStatus: 'UNDER_CA_REVIEW',
              actionType: 'SUBMIT_FOR_CA_REVIEW',
              label: 'Submit for CA Review',
              reasonRequired: false,
              requiredConfirmationField: 'confirmPreparationComplete',
              canExecuteNow: true,
            },
          ],
        }}
        action={{
          toStatus: 'UNDER_CA_REVIEW',
          actionType: 'SUBMIT_FOR_CA_REVIEW',
          label: 'Submit for CA Review',
          reasonRequired: false,
          requiredConfirmationField: 'confirmPreparationComplete',
          canExecuteNow: true,
        }}
        onSubmitTransition={vi.fn()}
      />
    );
    mounted.push(mDialog);
    await flushUi();
    expect(document.body.textContent).toContain('Task advisory:');
    expect(document.body.textContent).toContain('1 blocked');
    expect(document.body.textContent).toContain('advisory only');
  });

  it('displays reopen recovery cleanup details in FilingDetailsPage & multi-client selector in ClientPortalFilingsPage & Restore Pending in UsersManagementPage', async () => {
    mockFetchFilingById.mockResolvedValue({
      id: 'fil-reopened',
      clientId: 'cli-1',
      serviceId: 'svc-1',
      status: 'CREATED',
      priority: 'MEDIUM',
      filingPeriodKey: '2026-12',
      periodLabel: 'December 2026',
      internalDueDate: '2027-01-10',
      statutoryDueDate: '2027-01-20',
      updatedAt: '2026-12-17T10:00:00.000Z',
      client: { id: 'cli-1', clientCode: 'C1', legalName: 'Client One', status: 'ACTIVE' },
      service: { id: 'svc-1', code: 'GSTR3B', name: 'GSTR-3B', category: 'GST' },
      availableTransitions: [],
      statusHistory: [
        {
          id: 'h-reopen',
          fromStatus: 'CANCELLED',
          toStatus: 'CREATED',
          createdAt: '2026-12-17T10:00:00.000Z',
          reason: 'Reopened filing',
          metadata: {
            reopenedFromStatus: 'CANCELLED',
            preservedFilingPeriodKey: '2026-12',
            clearedAssignedStaffId: 'sp-1',
            staffClearReason: 'INVALID_STAFF_ASSIGNMENT',
          },
        },
      ],
    });

    const mFil = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-reopened'] }
    );
    mounted.push(mFil);
    await flushUi();
    expect(mFil.container.textContent).toContain('Reopen recovery cleanup:');
    expect(mFil.container.textContent).toContain('Retained assigned staff cleared');
    mFil.unmount();

    // Multi-client ClientPortalFilingsPage
    mockUseAuth.mockReturnValue({
      user: {
        id: 'portal-1',
        role: 'CLIENT',
        fullName: 'Director',
      },
    });
    mockFetchClients.mockResolvedValue({
      clients: [
        { id: 'c1', clientCode: 'C1', legalName: 'Org Alpha' },
        { id: 'c2', clientCode: 'C2', legalName: 'Org Beta' },
      ],
    });
    mockFetchFilings.mockResolvedValue({
      filings: [
        {
          id: 'f-p1',
          clientId: 'c1',
          client: { id: 'c1', clientCode: 'C1', legalName: 'Org Alpha' },
          service: { id: 's1', code: 'GSTR3B', name: 'GSTR-3B' },
          periodLabel: 'Dec 2026',
          filingPeriodKey: '2026-12',
          status: 'FILED',
          statutoryDueDate: '2027-01-20',
          filedAt: '2027-01-18',
        },
      ],
      counts: { total: 1, active: 0, filed: 1, completed: 0 },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });

    const mPortal = mountApp(<ClientPortalFilingsPage />);
    mounted.push(mPortal);
    await flushUi();
    expect(mPortal.container.textContent).toContain('Organization');
    expect(mPortal.container.textContent).toContain('Org Alpha');
    mPortal.unmount();

    // UsersManagementPage suspended unactivated user -> Restore Pending -> PENDING_ACTIVATION
    mockUseAuth.mockReturnValue({ user: { id: 'admin-1', role: 'ADMIN' } });
    mockFetchUsers.mockResolvedValue({
      users: [
        {
          id: 'u-susp',
          fullName: 'Never Activated Staff',
          email: 'pending@firm.test',
          role: 'STAFF',
          status: 'SUSPENDED',
          hasPassword: false,
          createdAt: '2026-12-17T00:00:00.000Z',
        },
      ],
      meta: { page: 1, totalPages: 1, total: 1 },
    });

    const mUsers = mountApp(<UsersManagementPage />);
    mounted.push(mUsers);
    await flushUi();
    const restoreBtn = [...mUsers.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Restore Pending')
    );
    expect(restoreBtn).toBeTruthy();
  });

  it('invalidates dependent cross-module query caches and keeps single-client portal view free of Organization switcher', async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    await invalidateUserAndStaffQueries(queryClient);
    await invalidateClientQueries(queryClient, { clientId: 'cli-x' });
    await invalidateServiceAndChecklistQueries(queryClient, { serviceId: 'svc-x', templateId: 'tpl-x' });
    await invalidateEnrollmentQueries(queryClient, { clientId: 'cli-x', serviceId: 'svc-x' });

    const invalidatedPrefixes = new Set(
      invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))
    );
    expect(invalidatedPrefixes.has(JSON.stringify(['clients']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['staff']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['services']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['checklists']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['filings', 'list']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['tasks', 'list']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['client', 'cli-x']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['service-detail', 'svc-x']))).toBe(true);
    expect(invalidatedPrefixes.has(JSON.stringify(['checklist-template', 'tpl-x']))).toBe(true);

    mockUseAuth.mockReturnValue({
      user: {
        id: 'portal-single',
        role: 'CLIENT',
        fullName: 'Single Org User',
      },
    });
    mockFetchClients.mockResolvedValue({
      clients: [{ id: 'c-single', clientCode: 'CS1', legalName: 'Solo Entity Pvt. Ltd.' }],
    });
    mockFetchFilings.mockResolvedValue({
      filings: [
        {
          id: 'f-s1',
          clientId: 'c-single',
          client: { id: 'c-single', clientCode: 'CS1', legalName: 'Solo Entity Pvt. Ltd.' },
          service: { id: 's1', code: 'ITR1', name: 'ITR-1' },
          periodLabel: 'FY 2026-27',
          filingPeriodKey: '2026-27',
          status: 'CREATED',
          statutoryDueDate: '2027-07-31',
        },
      ],
      counts: { total: 1, active: 1, filed: 0, completed: 0 },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });

    const mSinglePortal = mountApp(<ClientPortalFilingsPage />);
    mounted.push(mSinglePortal);
    await flushUi();
    expect(mSinglePortal.container.textContent).not.toContain('Organization');
  });
});
