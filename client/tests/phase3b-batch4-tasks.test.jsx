import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchTasks = vi.fn();
const mockFetchFilingTasks = vi.fn();
const mockFetchTaskById = vi.fn();
const mockCreateTask = vi.fn();
const mockUpdateTaskMetadata = vi.fn();
const mockTransitionTask = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchClientAssignments = vi.fn();
const mockFetchClientFilings = vi.fn();
const mockFetchStaffList = vi.fn();
const mockFetchFilingById = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/tasks.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchTasksRequest: (...args) => mockFetchTasks(...args),
    fetchFilingTasksRequest: (...args) => mockFetchFilingTasks(...args),
    fetchTaskByIdRequest: (...args) => mockFetchTaskById(...args),
    createTaskRequest: (...args) => mockCreateTask(...args),
    updateTaskMetadataRequest: (...args) => mockUpdateTaskMetadata(...args),
    transitionTaskRequest: (...args) => mockTransitionTask(...args),
  };
});

vi.mock('@/api/filings.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchClientFilingsRequest: (...args) => mockFetchClientFilings(...args),
    fetchFilingByIdRequest: (...args) => mockFetchFilingById(...args),
  };
});

vi.mock('@/api/clients.api', () => ({
  fetchClientsRequest: (...args) => mockFetchClients(...args),
  fetchClientAssignmentsRequest: (...args) => mockFetchClientAssignments(...args),
}));

vi.mock('@/api/staff.api', () => ({
  fetchStaffListRequest: (...args) => mockFetchStaffList(...args),
}));

import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { RoleRoute } from '../src/routes/AuthGuards.jsx';
import { WorkspaceHomePage } from '../src/features/workspace/WorkspaceHomePage.jsx';
import { TasksDirectoryPage } from '../src/features/tasks/TasksDirectoryPage.jsx';
import { TaskDetailsPage } from '../src/features/tasks/TaskDetailsPage.jsx';
import { TaskFormDialog } from '../src/features/tasks/TaskFormDialog.jsx';
import { FilingDetailsPage } from '../src/features/filings/FilingDetailsPage.jsx';
import { getSafeRedirectPath } from '../src/lib/redirects.js';

function setNativeValue(element, value) {
  const proto = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor.set.call(element, value);
  element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  element.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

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
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

const SAMPLE_TASK = {
  id: 'task-1',
  clientId: 'cli-1',
  filingId: 'fil-1',
  taskType: 'FILING_LINKED',
  title: 'Verify GSTR-2B credit mismatches',
  description: 'Match supplier invoices with Tally books',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  assignedToId: 'sp-1',
  createdById: 'admin-1',
  dueDate: '2026-12-20T00:00:00.000Z',
  completedAt: null,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-15T12:00:00.000Z',
  isAssignedToMe: true,
  isCreator: false,
  permissions: { canEditMetadata: true, canAssignStaff: true, canTransition: true },
  client: { id: 'cli-1', clientCode: 'CL-001', legalName: 'ABC Technologies Pvt Ltd', entityType: 'PRIVATE_LIMITED', status: 'ACTIVE' },
  filing: {
    id: 'fil-1',
    filingPeriodKey: '2026-12',
    periodLabel: 'December 2026',
    financialYear: 'FY2026-27',
    status: 'IN_PREPARATION',
    service: { id: 'svc-1', code: 'GSTR-3B', name: 'GSTR-3B Monthly', category: 'GST' },
  },
  assignedTo: { id: 'sp-1', userId: 'staff-1', designation: 'Senior Associate', fullName: 'Aarav Sharma', email: 'a@firm.test' },
  createdBy: { id: 'admin-1', fullName: 'Firm Admin', email: 'admin@firm.test', role: 'ADMIN' },
  availableTransitions: [
    { toStatus: 'DONE', actionType: 'COMPLETE_TASK', label: 'Mark Completed', isCleanup: false, isReopen: false, reasonRequired: false, canExecuteNow: true },
    { toStatus: 'BLOCKED', actionType: 'BLOCK_TASK', label: 'Mark Blocked', isCleanup: false, isReopen: false, reasonRequired: true, canExecuteNow: true },
    { toStatus: 'CANCELLED', actionType: 'CANCEL_TASK', label: 'Cancel Task', isCleanup: false, isReopen: false, reasonRequired: true, canExecuteNow: true },
  ],
  activityHistory: [
    {
      id: 'hist-1',
      action: 'TASK_CREATED',
      entityId: 'task-1',
      summary: 'Created task linked to compliance filing',
      createdAt: '2026-12-10T09:00:00.000Z',
      actor: { id: 'admin-1', fullName: 'Firm Admin', role: 'ADMIN' },
      details: { status: 'TODO' },
    },
  ],
};

describe('Phase 3B Batch 4 — Tasks UI, Integration & Guards', () => {
  const mounted = [];

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Firm Admin', email: 'admin@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
      logoutAll: vi.fn(),
    });
    mockFetchTasks.mockResolvedValue({
      tasks: [SAMPLE_TASK],
      counts: {
        total: 3,
        open: 2,
        todo: 1,
        inProgress: 1,
        blocked: 0,
        done: 1,
        cancelled: 0,
        overdue: 1,
        completionPercentage: 33,
      },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });
    mockFetchFilingTasks.mockResolvedValue({
      tasks: [SAMPLE_TASK],
      counts: {
        total: 2,
        open: 1,
        todo: 0,
        inProgress: 0,
        blocked: 1,
        done: 1,
        cancelled: 0,
        overdue: 1,
        completionPercentage: 50,
      },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });
    mockFetchTaskById.mockResolvedValue(SAMPLE_TASK);
    mockFetchClients.mockResolvedValue({
      clients: [SAMPLE_TASK.client],
    });
    mockFetchClientFilings.mockResolvedValue({
      filings: [SAMPLE_TASK.filing],
    });
    mockFetchStaffList.mockResolvedValue({
      staff: [{ id: 'sp-1', designation: 'Senior Associate', user: { fullName: 'Aarav Sharma', status: 'ACTIVE' } }],
    });
    mockFetchClientAssignments.mockResolvedValue([
      {
        id: 'assign-1',
        assignmentRole: 'PRIMARY',
        isActive: true,
        staffProfileId: 'sp-1',
        staff: {
          id: 'sp-1',
          fullName: 'Aarav Sharma',
          designation: 'Senior Associate',
          isAvailable: true,
          status: 'ACTIVE',
        },
      },
    ]);
    mockFetchFilingById.mockResolvedValue({
      ...SAMPLE_TASK.filing,
      clientId: 'cli-1',
      client: SAMPLE_TASK.client,
      priority: 'HIGH',
      internalDueDate: '2026-12-15T00:00:00.000Z',
      statutoryDueDate: '2026-12-20T00:00:00.000Z',
      assignedStaffId: 'sp-1',
      assignedStaff: { id: 'sp-1', fullName: 'Aarav Sharma', designation: 'Senior Associate' },
      createdBy: { id: 'admin-1', fullName: 'Firm Admin' },
      availableTransitions: [],
      statusHistory: [],
    });
  });

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop().unmount();
    }
  });

  it('renders Admin Task Directory summary cards, retains search focus while filtering, and supports Staff MY_TASKS default scope', async () => {
    const mAdmin = mountApp(<TasksDirectoryPage />);
    mounted.push(mAdmin);
    await flushUi();

    expect(mAdmin.container.textContent).toContain('Task Directory');
    expect(mAdmin.container.textContent).toContain('Verify GSTR-2B credit mismatches');
    expect(mAdmin.container.textContent).toContain('1 (33%)');

    const searchInput = mAdmin.container.querySelector('input[aria-label="Search tasks"]');
    searchInput.focus();
    expect(document.activeElement).toBe(searchInput);
    setNativeValue(searchInput, 'GSTR');
    await flushUi();
    expect(document.activeElement).toBe(searchInput);
    mAdmin.unmount();

    // Staff defaults to MY_TASKS scope and hides Admin assignee filter
    mockUseAuth.mockReturnValue({
      user: {
        id: 'staff-1',
        fullName: 'Aarav Sharma',
        email: 'a@firm.test',
        role: 'STAFF',
        status: 'ACTIVE',
        staffProfile: { id: 'sp-1', designation: 'Senior Associate' },
      },
      logout: vi.fn(),
    });
    const mStaff = mountApp(<TasksDirectoryPage />);
    mounted.push(mStaff);
    await flushUi();

    expect(mStaff.container.textContent).toContain('My Tasks Workspace');
    expect(mStaff.container.textContent).toContain('Assigned to You');
    expect(mStaff.container.querySelector('select[aria-label="Filter by assignee"]')).toBeNull();
    expect(mockFetchTasks).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: 'MY_TASKS' }),
      expect.any(Object)
    );
  });

  it('extracts eligible client-assigned staff in TaskFormDialog and supports standalone task mode', async () => {
    const onSubmitTask = vi.fn().mockResolvedValue(SAMPLE_TASK);
    const m = mountApp(<TaskFormDialog open onOpenChange={vi.fn()} role="ADMIN" onSubmitTask={onSubmitTask} />);
    mounted.push(m);
    await flushUi();

    // Switch to Standalone Client Task mode and select client
    const standaloneBtn = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Standalone Client Task')
    );
    await act(async () => {
      standaloneBtn.click();
    });
    await flushUi();

    const clientSelect = document.body.querySelector('#task-client');
    setNativeValue(clientSelect, 'cli-1');
    await flushUi();

    const assigneeSelect = document.body.querySelector('#task-assignee');
    expect(assigneeSelect.textContent).toContain('Aarav Sharma — Senior Associate (PRIMARY)');

    setNativeValue(document.body.querySelector('#task-title'), 'Annual KYC verification');
    setNativeValue(assigneeSelect, 'sp-1');

    const submitBtn = [...document.body.querySelectorAll('button[type="submit"]')].find((b) =>
      b.textContent.includes('Create Task')
    );
    await act(async () => {
      submitBtn.click();
    });
    await flushUi();

    expect(onSubmitTask).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'cli-1',
        filingId: null,
        title: 'Annual KYC verification',
        assignedToId: 'sp-1',
      })
    );
  });

  it('renders TaskDetailsPage wrapped workflow actions, timeline, and clean TaskTransitionDialog wording', async () => {
    const m = mountApp(
      <Routes>
        <Route path="/admin/tasks/:taskId" element={<TaskDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/tasks/task-1'] }
    );
    mounted.push(m);
    await flushUi();

    expect(m.container.textContent).toContain('Verify GSTR-2B credit mismatches');
    expect(m.container.textContent).toContain('Created task linked to compliance filing');

    const completeBtn = [...m.container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Mark Completed')
    );
    expect(completeBtn.className).toContain('whitespace-normal');
    expect(completeBtn.className).toContain('h-auto');

    await act(async () => {
      completeBtn.click();
    });
    await flushUi();

    const submitBtn = [...document.body.querySelectorAll('button[type="submit"]')].find((b) =>
      b.textContent.includes('Mark Completed')
    );
    expect(submitBtn.textContent.trim()).toBe('Mark Completed');
    expect(document.body.textContent).not.toContain('Confirm Confirm');
  });

  it('embeds FilingTasksSection with genuine DB progress & blocked indicators inside FilingDetailsPage', async () => {
    const m = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-1'] }
    );
    mounted.push(m);
    await flushUi();

    expect(m.container.textContent).toContain('Filing Tasks & Work Progress');
    expect(m.container.textContent).toContain('Task Completion: 50%');
    expect(m.container.textContent).toContain('1 blocked task(s)');
    expect(m.container.textContent).toContain('Verify GSTR-2B credit mismatches');
  });

  it('exposes Tasks navigation for ADMIN/STAFF and blocks CLIENT access to task routes', async () => {
    const mShell = mountApp(
      <Routes>
        <Route path="/admin/*" element={<WorkspaceShell />} />
      </Routes>,
      { initialEntries: ['/admin/tasks'] }
    );
    mounted.push(mShell);
    await flushUi();
    expect(mShell.container.textContent).toContain('Tasks');
    mShell.unmount();

    const mHome = mountApp(<WorkspaceHomePage />);
    mounted.push(mHome);
    await flushUi();
    expect(mHome.container.textContent).toContain('internal task tracking');
    expect(mHome.container.textContent).toContain('document collection, verification, and vault');
    mHome.unmount();

    // CLIENT blocked on /admin/tasks & /staff/tasks via RoleRoute + redirect allowlist
    mockUseAuth.mockReturnValue({
      user: { id: 'cu-1', fullName: 'Client User', email: 'c@corp.test', role: 'CLIENT', status: 'ACTIVE' },
    });
    expect(getSafeRedirectPath('/admin/tasks', 'CLIENT')).toBe('/client');
    expect(getSafeRedirectPath('/staff/tasks', 'CLIENT')).toBe('/client');
    expect(getSafeRedirectPath('/admin/tasks', 'ADMIN')).toBe('/admin/tasks');
    expect(getSafeRedirectPath('/staff/tasks', 'STAFF')).toBe('/staff/tasks');

    const mClientDenied = mountApp(
      <Routes>
        <Route element={<RoleRoute allowedRoles={['ADMIN', 'STAFF']} />}>
          <Route path="/staff/tasks" element={<div>Tasks Workspace</div>} />
        </Route>
        <Route path="/unauthorized" element={<div>Unauthorized Access</div>} />
      </Routes>,
      { initialEntries: ['/staff/tasks'] }
    );
    mounted.push(mClientDenied);
    await flushUi();
    expect(mClientDenied.container.textContent).toContain('Unauthorized Access');
    expect(mClientDenied.container.textContent).not.toContain('Tasks Workspace');
  });

  it('displays clear reopen unassignment notice and 0% progress empty notice cleanly', async () => {
    mockFetchTaskById.mockResolvedValue({
      ...SAMPLE_TASK,
      status: 'TODO',
      assignedToId: null,
      assignedTo: null,
      activityHistory: [
        ...SAMPLE_TASK.activityHistory,
        {
          id: 'hist-reopen',
          action: 'TASK_STATUS_CHANGED',
          entityId: 'task-1',
          summary: 'Reopened task (CANCELLED -> TODO) and cleared ineligible assignee',
          createdAt: '2026-12-16T10:00:00.000Z',
          actor: { id: 'admin-1', fullName: 'Firm Admin', role: 'ADMIN' },
          details: {
            fromStatus: 'CANCELLED',
            toStatus: 'TODO',
            reason: 'Client restarted engagement',
            reopened: true,
            clearedIneligibleAssigneeId: 'sp-1',
          },
        },
      ],
    });

    const mReopen = mountApp(
      <Routes>
        <Route path="/admin/tasks/:taskId" element={<TaskDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/tasks/task-1'] }
    );
    mounted.push(mReopen);
    await flushUi();
    expect(mReopen.container.textContent).toContain('cleared ineligible assignee');
    expect(mReopen.container.textContent).toContain('automatically unassigned during reopen');
    mReopen.unmount();

    mockFetchFilingTasks.mockResolvedValue({
      tasks: [],
      counts: {
        total: 0,
        open: 0,
        todo: 0,
        inProgress: 0,
        blocked: 0,
        done: 0,
        cancelled: 0,
        overdue: 0,
        completionPercentage: 0,
      },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });
    const mEmptyFiling = mountApp(
      <Routes>
        <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
      </Routes>,
      { initialEntries: ['/admin/filings/fil-1'] }
    );
    mounted.push(mEmptyFiling);
    await flushUi();
    expect(mEmptyFiling.container.textContent).toContain('No active or completed tasks exist on this filing yet (0% progress)');
  });
});
