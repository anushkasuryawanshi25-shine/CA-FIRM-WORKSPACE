import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchDocumentRequests = vi.fn();
const mockFetchDocumentRequestById = vi.fn();
const mockFetchDocumentRequestHistory = vi.fn();
const mockCreateDocumentRequest = vi.fn();
const mockUpdateDocumentRequest = vi.fn();
const mockReassignDocumentRequest = vi.fn();
const mockFetchClientDocumentRequests = vi.fn();
const mockFetchFilingDocumentRequests = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchClientFilings = vi.fn();
const mockFetchChecklists = vi.fn();
const mockFetchChecklistById = vi.fn();
const mockFetchStaffList = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/documentRequests.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchDocumentRequestsRequest: (...args) => mockFetchDocumentRequests(...args),
    fetchClientDocumentRequestsRequest: (...args) => mockFetchClientDocumentRequests(...args),
    fetchFilingDocumentRequestsRequest: (...args) => mockFetchFilingDocumentRequests(...args),
    fetchDocumentRequestByIdRequest: (...args) => mockFetchDocumentRequestById(...args),
    fetchDocumentRequestHistoryRequest: (...args) => mockFetchDocumentRequestHistory(...args),
    createDocumentRequestRequest: (...args) => mockCreateDocumentRequest(...args),
    updateDocumentRequestMetadataRequest: (...args) => mockUpdateDocumentRequest(...args),
    addRequestItemRequest: vi.fn(),
    updateRequestItemRequest: vi.fn(),
    removeRequestItemRequest: vi.fn(),
    reorderRequestItemsRequest: vi.fn(),
    cancelDocumentRequestRequest: vi.fn(),
    reassignDocumentRequestRequest: (...args) => mockReassignDocumentRequest(...args),
  };
});

vi.mock('@/api/clients.api', () => ({
  fetchClientsRequest: (...args) => mockFetchClients(...args),
  fetchClientAssignmentsRequest: vi.fn().mockResolvedValue({ assignments: [] }),
}));

vi.mock('@/api/filings.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchClientFilingsRequest: (...args) => mockFetchClientFilings(...args),
  };
});

vi.mock('@/api/checklists.api', () => ({
  fetchChecklistsRequest: (...args) => mockFetchChecklists(...args),
  fetchChecklistByIdRequest: (...args) => mockFetchChecklistById(...args),
}));

vi.mock('@/api/staff.api', () => ({
  fetchStaffListRequest: (...args) => mockFetchStaffList(...args),
}));

import { DocumentRequestsDirectoryPage } from '@/features/documentRequests/DocumentRequestsDirectoryPage';
import { DocumentRequestDetailsPage } from '@/features/documentRequests/DocumentRequestDetailsPage';
import { ClientPortalDocumentRequestsPage } from '@/features/documentRequests/ClientPortalDocumentRequestsPage';
import { ClientPortalDocumentRequestDetailsPage } from '@/features/documentRequests/ClientPortalDocumentRequestDetailsPage';
import { DocumentRequestFormDialog } from '@/features/documentRequests/DocumentRequestFormDialog';
import { FilingDocumentRequestsSection } from '@/features/documentRequests/FilingDocumentRequestsSection';
import { WorkspaceShell } from '@/layouts/WorkspaceShell';
import { ClientShell } from '@/layouts/ClientShell';

async function flushUi() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

describe('Phase 4A — Document Requests Frontend Pages & RBAC Tests', () => {
  let container;
  let root;

  beforeEach(() => {
    container = dom.window.document.createElement('div');
    dom.window.document.body.appendChild(container);
    root = createRoot(container);

    mockFetchDocumentRequests.mockResolvedValue({
      documentRequests: [
        {
          id: 'dr-1',
          clientId: 'client-1',
          filingId: null,
          requestType: 'CLIENT_GENERAL',
          title: 'Annual KYC Verification',
          instructions: 'Keep PDF ready',
          dueDate: '2027-02-20T00:00:00.000Z',
          isOverdue: false,
          status: 'OPEN',
          assignedStaffId: 'sp-1',
          assignedStaff: { id: 'sp-1', fullName: 'Staff One', designation: 'Executive' },
          client: { id: 'client-1', clientCode: 'CA-1', legalName: 'Alpha Corp' },
          itemsSummary: { total: 2, mandatory: 1, optional: 1, overdue: 0 },
          needsAssignmentRecovery: false,
          items: [
            {
              id: 'ri-1',
              title: 'PAN Card',
              description: 'Clear PDF',
              acceptedFormats: 'pdf,jpg',
              maxFileSizeMb: 5,
              dueDate: null,
              isOverdue: false,
              isMandatory: true,
              sortOrder: 0,
              status: 'REQUESTED',
            },
          ],
        },
      ],
      counts: {
        total: 1,
        open: 1,
        cancelled: 0,
        completed: 0,
        overdue: 0,
        assignmentRequired: 0,
        totalRequirements: 2,
        mandatoryRequirements: 1,
        optionalRequirements: 1,
        overdueRequirements: 0,
      },
      pagination: { page: 1, totalPages: 1, total: 1 },
    });
    mockFetchClients.mockResolvedValue({
      clients: [{ id: 'client-1', clientCode: 'CA-1', legalName: 'Alpha Corp', status: 'ACTIVE' }],
    });
    mockFetchStaffList.mockResolvedValue({
      staff: [{ id: 'sp-1', user: { fullName: 'Staff One' } }],
    });
    mockFetchClientFilings.mockResolvedValue({ filings: [] });
    mockFetchChecklists.mockResolvedValue({
      templates: [
        {
          id: 'tpl-1',
          serviceId: null,
          name: 'Generic KYC Template',
          isDefaultForService: false,
          isActive: true,
          itemsCount: 1,
          service: null,
        },
      ],
      counts: { total: 1, active: 1, inactive: 0 },
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    mockFetchChecklistById.mockResolvedValue({
      id: 'tpl-1',
      name: 'Generic KYC Template',
      items: [
        {
          id: 'ci-1',
          title: 'Certificate of Incorporation',
          description: 'Signed PDF',
          acceptedFormats: 'pdf',
          isMandatory: true,
        },
      ],
    });
    mockFetchFilingDocumentRequests.mockResolvedValue({
      documentRequests: [],
      counts: { total: 0, open: 0, overdue: 0, assignmentRequired: 0, totalRequirements: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  function renderWithProviders(ui, initialEntry = '/') {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
        </QueryClientProvider>
      );
    });
  }

  it('shows New Document Request for STAFF and hides routine creation controls from ADMIN monitoring directory', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-staff', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    await renderWithProviders(<DocumentRequestsDirectoryPage />, '/staff/document-requests');
    await flushUi();
    expect(container.textContent).toContain('New Document Request');
    expect(container.textContent).toContain('Annual KYC Verification');

    mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
    await renderWithProviders(<DocumentRequestsDirectoryPage />, '/admin/document-requests');
    await flushUi();
    expect(container.textContent).toContain('Firm Document Requests Monitor');
    expect(container.textContent).not.toContain('New Document Request');
  });

  it('supports checklist loading and requirement customization inside DocumentRequestFormDialog', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-staff', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    const onSubmit = vi.fn().mockResolvedValue({});

    await renderWithProviders(
      <DocumentRequestFormDialog open onOpenChange={() => {}} onSubmit={onSubmit} />
    );
    await flushUi();

    const loadBtn = [...dom.window.document.body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Load Checklist Items')
    );
    const tplSelect = dom.window.document.body.querySelector('select[aria-label="Select checklist template"]');
    await act(async () => {
      tplSelect.value = 'tpl-1';
      tplSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();
    await act(async () => {
      loadBtn.click();
    });
    await flushUi();

    expect(
      [...dom.window.document.body.querySelectorAll('input')].some(
        (input) => input.value === 'Certificate of Incorporation'
      )
    ).toBe(true);
    expect(dom.window.document.body.textContent).toContain('Checklist Snapshot');
  });

  it('enforces ADMIN exceptional-cancel visibility only when authorized and hides upload/review buttons', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      id: 'dr-1',
      clientId: 'client-1',
      filingId: null,
      requestType: 'CLIENT_GENERAL',
      title: 'Orphaned KYC Request',
      instructions: 'Docs',
      dueDate: null,
      isOverdue: false,
      status: 'OPEN',
      updatedAt: '2027-01-01T00:00:00.000Z',
      client: { id: 'client-1', clientCode: 'CA-1', legalName: 'Alpha Corp', status: 'ACTIVE' },
      assignedStaff: null,
      createdBy: { id: 'u-staff', fullName: 'Staff One' },
      needsAssignmentRecovery: true,
      assignmentRecoveryReason: 'STAFF_INACTIVE',
      itemsSummary: { total: 1, mandatory: 1, optional: 0, overdue: 0 },
      items: [
        {
          id: 'ri-1',
          title: 'PAN',
          acceptedFormats: 'pdf',
          maxFileSizeMb: 5,
          isMandatory: true,
          status: 'REQUESTED',
          isOverdue: false,
        },
      ],
      permissions: {
        canEditMetadata: false,
        canManageItems: false,
        canCancel: true,
        canReassign: false,
        exceptionalAdminCancelEligible: true,
        exceptionalCancelReasons: ['NO_ELIGIBLE_RESPONSIBLE_STAFF'],
        readOnlyReason: 'Administrators monitor firm-wide requests.',
      },
    });
    mockFetchDocumentRequestHistory.mockResolvedValue({ history: [] });

    await renderWithProviders(
      <Routes>
        <Route path="/admin/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
      </Routes>,
      '/admin/document-requests/dr-1'
    );
    await flushUi();

    expect(container.textContent).toContain('Exceptional Cancel');
    expect(container.textContent).toContain('Responsibility Recovery Needed');
    expect(container.textContent).not.toContain('Edit Request');
    expect(container.textContent).not.toContain('Add Requirement');
    expect(container.textContent).not.toContain('Upload');
    expect(container.textContent).not.toContain('Approve');
  });

  it('shows multi-org filter only when CLIENT has multiple linked organizations and keeps portal free of fake upload buttons', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-client', role: 'CLIENT' } });
    mockFetchClients.mockResolvedValue({
      clients: [
        { id: 'c1', clientCode: 'CA-1', legalName: 'Org One' },
        { id: 'c2', clientCode: 'CA-2', legalName: 'Org Two' },
      ],
    });

    await renderWithProviders(<ClientPortalDocumentRequestsPage />, '/client/document-requests');
    await flushUi();

    expect(container.querySelector('select[aria-label="Filter by organization"]')).toBeTruthy();
    expect(container.textContent).toContain('Online document uploads and correction resubmissions will be enabled');
    const uploadBtns = [...container.querySelectorAll('button')].filter((b) =>
      /upload|approve|reject/i.test(b.textContent)
    );
    expect(uploadBtns).toHaveLength(0);
  });

  it('renders cancelled client portal request details without internal audit metadata', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-client', role: 'CLIENT' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      id: 'dr-1',
      clientId: 'c1',
      filingId: null,
      requestType: 'CLIENT_GENERAL',
      title: 'Org One Request',
      instructions: 'Prepare PDF.',
      dueDate: null,
      status: 'CANCELLED',
      cancelledAt: '2027-01-05T00:00:00.000Z',
      createdAt: '2027-01-01T00:00:00.000Z',
      client: { id: 'c1', clientCode: 'CA-1', legalName: 'Org One' },
      itemsSummary: { total: 1, mandatory: 1, optional: 0 },
      items: [
        {
          id: 'ri-1',
          title: 'PAN Card',
          acceptedFormats: 'pdf',
          maxFileSizeMb: 5,
          isMandatory: true,
          status: 'REQUESTED',
        },
      ],
    });

    await renderWithProviders(
      <Routes>
        <Route path="/client/document-requests/:requestId" element={<ClientPortalDocumentRequestDetailsPage />} />
      </Routes>,
      '/client/document-requests/dr-1'
    );
    await flushUi();
    expect(container.textContent).toContain('This document request was cancelled');
    expect(container.textContent).not.toContain('Audit');
  });

  it('exposes Document Requests navigation in WorkspaceShell and blocks Staff creation when filing is unassigned', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-staff', role: 'STAFF', fullName: 'Staff User', email: 's@firm.local', staffProfile: { id: 'sp-1' } },
    });

    await renderWithProviders(
      <Routes>
        <Route element={<WorkspaceShell />}>
          <Route
            path="/staff/filings/:filingId"
            element={
              <FilingDocumentRequestsSection
                filing={{
                  id: 'f-1',
                  clientId: 'c-1',
                  status: 'AWAITING_DOCUMENTS',
                  assignedStaffId: null,
                  client: { status: 'ACTIVE' },
                }}
                role="STAFF"
                actorScope="STAFF:u-staff"
              />
            }
          />
        </Route>
      </Routes>,
      '/staff/filings/f-1'
    );
    await flushUi();
    expect(container.textContent).toContain('Document Requests');
    expect(container.textContent).toContain('Admin must assign an eligible staff member to this filing');
  });

  it('exposes Document Requests navigation in ClientShell', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-client', role: 'CLIENT' } });
    await renderWithProviders(
      <Routes>
        <Route element={<ClientShell />}>
          <Route path="/client/document-requests" element={<div>Client Portal</div>} />
        </Route>
      </Routes>,
      '/client/document-requests'
    );
    await flushUi();
    expect(container.textContent).toContain('Document Requests');
  });

  it('shows Admin Sync to Filing Assignee action only when canSyncToFilingAssignee is true and triggers reassign', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      id: 'dr-drift',
      clientId: 'c1',
      filingId: 'f1',
      requestType: 'FILING_SPECIFIC',
      title: 'Drifted Filing Request',
      status: 'OPEN',
      updatedAt: '2027-01-02T00:00:00.000Z',
      createdAt: '2027-01-01T00:00:00.000Z',
      client: { id: 'c1', clientCode: 'CA-1', legalName: 'Org One', status: 'ACTIVE' },
      filing: {
        id: 'f1',
        periodLabel: 'Jan 2027',
        status: 'AWAITING_DOCUMENTS',
        assignedStaffId: 'sp-1',
        service: { code: 'GSTR3B', name: 'GSTR-3B' },
      },
      needsAssignmentRecovery: true,
      assignmentRecoveryReason: 'FILING_STAFF_MISMATCH',
      itemsSummary: { total: 1, mandatory: 1, optional: 0 },
      items: [
        {
          id: 'ri-1',
          title: 'GSTR-2B JSON',
          acceptedFormats: 'json',
          maxFileSizeMb: 10,
          isMandatory: true,
          status: 'REQUESTED',
        },
      ],
      permissions: {
        canEditMetadata: false,
        canManageItems: false,
        canCancel: false,
        canReassign: false,
        canSyncToFilingAssignee: true,
      },
    });
    mockReassignDocumentRequest.mockResolvedValue({ id: 'dr-drift', permissions: { canSyncToFilingAssignee: false } });

    await renderWithProviders(
      <Routes>
        <Route path="/admin/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
      </Routes>,
      '/admin/document-requests/dr-drift'
    );
    await flushUi();

    const syncBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Sync to Filing Assignee')
    );
    expect(syncBtn).toBeTruthy();

    await act(async () => {
      syncBtn.click();
    });
    await flushUi();

    expect(mockReassignDocumentRequest).toHaveBeenCalledWith('dr-drift', {
      assignedStaffId: 'sp-1',
      expectedUpdatedAt: '2027-01-02T00:00:00.000Z',
      reason: 'Sync request responsibility to parent filing assignee',
    });
  });

  it('prevents checklistTemplateId provenance mismatch when switching template dropdown without reloading items', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-staff', role: 'STAFF', staffProfile: { id: 'sp-1' } },
    });
    mockFetchClients.mockResolvedValue({
      clients: [{ id: 'c1', clientCode: 'CA-1', legalName: 'Org One', status: 'ACTIVE' }],
    });
    mockFetchChecklists.mockResolvedValue({
      templates: [
        {
          id: 'tpl-1',
          name: 'KYC Generic',
          serviceId: null,
          isDefaultForService: false,
          isActive: true,
          itemsCount: 1,
          service: null,
        },
        {
          id: 'tpl-2',
          name: 'Onboarding Extra',
          serviceId: null,
          isDefaultForService: false,
          isActive: true,
          itemsCount: 1,
          service: null,
        },
      ],
      counts: { total: 2, active: 2, inactive: 0 },
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    mockFetchChecklistById.mockResolvedValue({
      id: 'tpl-1',
      name: 'KYC Generic',
      items: [{ id: 'ci-1', title: 'PAN Card', isMandatory: true, acceptedFormats: 'pdf' }],
    });
    const handleSubmit = vi.fn().mockResolvedValue({});

    await renderWithProviders(
      <DocumentRequestFormDialog open onOpenChange={() => {}} onSubmit={handleSubmit} />
    );
    await flushUi();

    const body = dom.window.document.body;
    const clientSelect = body.querySelector('#dr-client');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
      setter.call(clientSelect, 'c1');
      clientSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const tplSelect = body.querySelector('select[aria-label="Select checklist template"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
      setter.call(tplSelect, 'tpl-1');
      tplSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const loadBtn = [...body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Load Checklist Items')
    );
    await act(async () => {
      loadBtn.click();
    });
    await flushUi();

    // Switch dropdown to tpl-2 WITHOUT clicking Load Checklist Items
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
      setter.call(tplSelect, 'tpl-2');
      tplSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const submitBtn = [...body.querySelectorAll('button')].find(
      (b) => b.getAttribute('type') === 'submit'
    );
    await act(async () => {
      submitBtn.click();
    });
    await flushUi();

    expect(handleSubmit).toHaveBeenCalledTimes(1);
    const submittedPayload = handleSubmit.mock.calls[0][0];
    expect(submittedPayload.checklistTemplateId).toBe('tpl-1');
    expect(submittedPayload.items[0].checklistItemId).toBe('ci-1');
  });

  it('populates GSTR-3B filing checklists from real API templates contract, excludes 0-item templates, and loads Sales Register Export snapshot', async () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u-staff',
        role: 'STAFF',
        fullName: 'Postman Test Staff',
        staffProfile: { id: 'sp-1' },
      },
    });
    mockFetchClients.mockResolvedValue({
      clients: [
        { id: 'c-abc', clientCode: 'CA-ENT-001', legalName: 'ABC Technologies Pvt. Ltd.', status: 'ACTIVE' },
      ],
    });
    mockFetchClientFilings.mockResolvedValue({
      filings: [
        {
          id: 'f-feb-2027',
          clientId: 'c-abc',
          serviceId: 'svc-gstr3b',
          checklistTemplateId: 'tpl-gstr3b',
          assignedStaffId: 'sp-1',
          periodLabel: 'February 2027',
          status: 'CREATED',
          service: { id: 'svc-gstr3b', code: 'GSTR_3B_M', name: 'GSTR-3B Monthly Filing' },
        },
        {
          id: 'f-itr-2027',
          clientId: 'c-abc',
          serviceId: 'svc-itr',
          checklistTemplateId: null,
          assignedStaffId: 'sp-1',
          periodLabel: 'AY 2027-28',
          status: 'AWAITING_DOCUMENTS',
          service: { id: 'svc-itr', code: 'ITR_INDIVIDUAL', name: 'Individual ITR Filing' },
        },
      ],
    });
    mockFetchChecklists.mockImplementation(async (params) => {
      if (params?.serviceId === 'GENERIC') {
        return {
          templates: [
            {
              id: 'tpl-kyc-empty',
              serviceId: null,
              name: 'Generic Client KYC Checklist',
              isDefaultForService: false,
              isActive: true,
              itemsCount: 0,
              service: null,
            },
          ],
          counts: { total: 1, active: 1, inactive: 0 },
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        };
      }
      if (params?.eligibleForServiceId === 'svc-gstr3b') {
        return {
          templates: [
            {
              id: 'tpl-gstr3b',
              serviceId: 'svc-gstr3b',
              name: 'GSTR-3B Monthly Standard Pack',
              isDefaultForService: true,
              isActive: true,
              itemsCount: 1,
              service: {
                id: 'svc-gstr3b',
                code: 'GSTR_3B_M',
                name: 'GSTR-3B Monthly Filing',
                category: 'GST',
                isActive: true,
              },
            },
            {
              id: 'tpl-kyc-empty',
              serviceId: null,
              name: 'Generic Client KYC Checklist',
              isDefaultForService: false,
              isActive: true,
              itemsCount: 0,
              service: null,
            },
          ],
          counts: { total: 2, active: 2, inactive: 0 },
          pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
        };
      }
      return {
        templates: [
          {
            id: 'tpl-itr',
            serviceId: 'svc-itr',
            name: 'Individual ITR Standard Checklist',
            isDefaultForService: true,
            isActive: true,
            itemsCount: 2,
            service: { id: 'svc-itr', code: 'ITR_INDIVIDUAL', name: 'Individual ITR Filing', isActive: true },
          },
        ],
        counts: { total: 1, active: 1, inactive: 0 },
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      };
    });
    mockFetchChecklistById.mockResolvedValue({
      id: 'tpl-gstr3b',
      serviceId: 'svc-gstr3b',
      name: 'GSTR-3B Monthly Standard Pack',
      items: [
        {
          id: 'ci-sales-reg',
          title: 'Sales Register Export',
          description: 'Month-end outward supply register with HSN summary.',
          acceptedFormats: 'xlsx,csv,pdf',
          isMandatory: true,
          sortOrder: 0,
        },
      ],
    });

    const handleSubmit = vi.fn().mockResolvedValue({});
    await renderWithProviders(<DocumentRequestFormDialog open onOpenChange={() => {}} onSubmit={handleSubmit} />);
    await flushUi();

    const body = dom.window.document.body;
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;

    // General mode shows empty Generic Client KYC Checklist excluded notice (cannot generate invalid request)
    expect(body.textContent).toContain('Excluded empty active template with 0 items');
    expect(body.textContent).toContain('Generic Client KYC Checklist');

    // Switch to Filing-Specific Request & select CA-ENT-001 + February 2027 GSTR_3B_M
    const filingModeBtn = [...body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Filing-Specific Request')
    );
    await act(async () => {
      filingModeBtn.click();
    });
    await flushUi();

    const clientSelect = body.querySelector('#dr-client');
    await act(async () => {
      setter.call(clientSelect, 'c-abc');
      clientSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const filingSelect = body.querySelector('#dr-filing');
    await act(async () => {
      setter.call(filingSelect, 'f-feb-2027');
      filingSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    const tplSelect = body.querySelector('select[aria-label="Select checklist template"]');
    const optionValues = [...tplSelect.querySelectorAll('option')].map((o) => o.value);
    expect(optionValues).toContain('tpl-gstr3b');
    expect(optionValues).not.toContain('tpl-kyc-empty');
    expect(tplSelect.value).toBe('tpl-gstr3b');
    expect(body.textContent).toContain('Linked to filing checklist');
    expect(body.textContent).toContain('GSTR-3B Monthly Standard Pack');

    const loadBtn = [...body.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Load Checklist Items')
    );
    await act(async () => {
      loadBtn.click();
    });
    await flushUi();

    expect(
      [...body.querySelectorAll('input')].some((input) => input.value === 'Sales Register Export')
    ).toBe(true);
    expect(
      [...body.querySelectorAll('input')].some(
        (input) => input.value === 'Month-end outward supply register with HSN summary.'
      )
    ).toBe(true);

    const submitBtn = [...body.querySelectorAll('button')].find((b) => b.getAttribute('type') === 'submit');
    await act(async () => {
      submitBtn.click();
    });
    await flushUi();

    expect(handleSubmit).toHaveBeenCalledTimes(1);
    const payload = handleSubmit.mock.calls[0][0];
    expect(payload.filingId).toBe('f-feb-2027');
    expect(payload.checklistTemplateId).toBe('tpl-gstr3b');
    expect(payload.items[0]).toMatchObject({
      checklistItemId: 'ci-sales-reg',
      title: 'Sales Register Export',
      description: 'Month-end outward supply register with HSN summary.',
      isMandatory: true,
      acceptedFormats: 'xlsx,csv,pdf',
    });

    // Switching filing refreshes checklist eligibility without silent fallback
    await act(async () => {
      setter.call(filingSelect, 'f-itr-2027');
      filingSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await flushUi();

    expect(body.textContent).toContain('Filing has no pre-linked checklist');
    expect(tplSelect.value).toBe('');
    expect(body.textContent).toContain('Individual ITR Standard Checklist');
  });

  it('distinguishes checklist API errors from empty template states and supports retry', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-staff', role: 'STAFF', staffProfile: { id: 'sp-1' } },
    });
    mockFetchChecklists.mockRejectedValueOnce(new Error('Checklist catalog temporarily unreachable'));

    await renderWithProviders(
      <DocumentRequestFormDialog
        open
        onOpenChange={() => {}}
        onSubmit={vi.fn()}
        fixedFiling={{
          id: 'f-1',
          clientId: 'c-1',
          serviceId: 'svc-1',
          checklistTemplateId: 'tpl-1',
          periodLabel: 'February 2027',
          service: { id: 'svc-1', code: 'GSTR_3B_M', name: 'GSTR-3B Monthly Filing' },
          client: { legalName: 'ABC Technologies Pvt. Ltd.' },
        }}
      />
    );
    await flushUi();

    const body = dom.window.document.body;
    expect(body.textContent).toContain('Checklist catalog temporarily unreachable');
    expect(body.textContent).toContain('Retry');
    expect(body.textContent).not.toContain('No eligible active templates found');
  });

  it('displays Active Requirements summary card and contextual badge counts consistently across Admin, Staff, Client Portal, and Filing sections', async () => {
    const ownerCounts = {
      total: 2,
      open: 1,
      partiallySubmitted: 0,
      underReview: 0,
      completed: 0,
      cancelled: 1,
      overdue: 0,
      totalRequirements: 4,
      mandatoryRequirements: 3,
      optionalRequirements: 1,
      overdueRequirements: 0,
    };

    mockUseAuth.mockReturnValue({ user: { id: 'u-client', role: 'CLIENT' } });
    mockFetchClients.mockResolvedValue({
      clients: [{ id: 'c1', clientCode: 'CA-1', legalName: 'ABC Technologies Pvt. Ltd.' }],
    });
    mockFetchDocumentRequests.mockResolvedValue({
      documentRequests: [],
      counts: ownerCounts,
      pagination: { page: 1, totalPages: 1, total: 2 },
    });

    await renderWithProviders(<ClientPortalDocumentRequestsPage />, '/client/document-requests');
    await flushUi();

    expect(container.textContent).toContain('Active Requirements');
    expect(container.textContent).toContain('3 mandatory • 1 optional');
    expect(container.textContent).toContain('1 cancelled • 0 completed');
    expect(container.textContent).toContain('Overdue Items');

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
    mockFetchDocumentRequests.mockResolvedValue({
      documentRequests: [],
      counts: { ...ownerCounts, assignmentRequired: 0 },
      pagination: { page: 1, totalPages: 1, total: 2 },
    });

    await renderWithProviders(<DocumentRequestsDirectoryPage />, '/admin/document-requests');
    await flushUi();

    expect(container.textContent).toContain('Active Requirements');
    expect(container.textContent).toContain('3 mandatory • 1 optional');

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    mockFetchFilingDocumentRequests.mockResolvedValue({
      documentRequests: [],
      counts: { ...ownerCounts, assignmentRequired: 0 },
      pagination: { page: 1, totalPages: 1, total: 2 },
    });
    await renderWithProviders(
      <FilingDocumentRequestsSection
        filing={{ id: 'f1', clientId: 'c1', status: 'CREATED', client: { status: 'ACTIVE' } }}
        role="ADMIN"
        actorScope="ADMIN:u-admin"
      />
    );
    await flushUi();
    expect(container.textContent).toContain('1 Open • 4 Active Requirements');
  });
});
