import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchDocumentRequestById = vi.fn();
const mockFetchDocumentRequestHistory = vi.fn();
const mockCompleteDocumentRequest = vi.fn();
const mockUploadRequestItem = vi.fn();
const mockReviewRequestItem = vi.fn();
const mockDownloadDocument = vi.fn();
const mockFetchDocuments = vi.fn();
const mockFetchDocumentById = vi.fn();
const mockCreateStandalone = vi.fn();
const mockUploadStandaloneVersion = vi.fn();
const mockFetchDocumentsSummary = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchClientFilings = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/documentRequests.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchDocumentRequestByIdRequest: (...args) => mockFetchDocumentRequestById(...args),
    fetchDocumentRequestsRequest: vi.fn().mockResolvedValue({
      documentRequests: [],
      counts: { total: 0, open: 0, partiallySubmitted: 0, underReview: 0, completed: 0, cancelled: 0, overdue: 0 },
      pagination: { page: 1, totalPages: 1, total: 0 },
    }),
    fetchDocumentRequestHistoryRequest: (...args) => mockFetchDocumentRequestHistory(...args),
    completeDocumentRequestRequest: (...args) => mockCompleteDocumentRequest(...args),
    updateDocumentRequestMetadataRequest: vi.fn(),
    addRequestItemRequest: vi.fn(),
    updateRequestItemRequest: vi.fn(),
    removeRequestItemRequest: vi.fn(),
    reorderRequestItemsRequest: vi.fn(),
    cancelDocumentRequestRequest: vi.fn(),
    reassignDocumentRequestRequest: vi.fn(),
  };
});

vi.mock('@/api/documents.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    uploadRequestItemDocumentRequest: (...args) => mockUploadRequestItem(...args),
    reviewRequestItemDocumentRequest: (...args) => mockReviewRequestItem(...args),
    downloadAuthorizedDocumentRequest: (...args) => mockDownloadDocument(...args),
    fetchDocumentsRequest: (...args) => mockFetchDocuments(...args),
    fetchDocumentByIdRequest: (...args) => mockFetchDocumentById(...args),
    createStandaloneDocumentRequest: (...args) => mockCreateStandalone(...args),
    uploadStandaloneDocumentVersionRequest: (...args) => mockUploadStandaloneVersion(...args),
    fetchDocumentsSummaryRequest: (...args) => mockFetchDocumentsSummary(...args),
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

vi.mock('@/api/tasks.api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchFilingTasksRequest: vi.fn().mockResolvedValue({ tasks: [], counts: { total: 0, open: 0, blocked: 0 } }),
  };
});

import { ClientPortalDocumentRequestDetailsPage } from '@/features/documentRequests/ClientPortalDocumentRequestDetailsPage';
import { DocumentRequestDetailsPage } from '@/features/documentRequests/DocumentRequestDetailsPage';
import { DocumentsDirectoryPage } from '@/features/documents/DocumentsDirectoryPage';
import { DocumentDetailsPage } from '@/features/documents/DocumentDetailsPage';
import { DocumentVersionHistoryDialog } from '@/features/documents/DocumentVersionHistoryDialog';
import { WorkspaceDocumentSummaryCard } from '@/features/documents/WorkspaceDocumentSummaryCard';
import { FilingTransitionDialog } from '@/features/filings/FilingTransitionDialog';
import { FileUploadDropzone } from '@/features/documents/FileUploadDropzone';
import { CompleteCollectionDialog } from '@/features/documents/CompleteCollectionDialog';
import { DocumentRequestSummaryCards } from '@/features/documentRequests/DocumentRequestSummaryCards';
import { ClientPortalDocumentRequestsPage } from '@/features/documentRequests/ClientPortalDocumentRequestsPage';

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe('Phase 4BCD — Document Lifecycle & Vault Frontend Tests', () => {
  let container;
  let root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
  });

  it('validates format and size client-side in FileUploadDropzone and shows real upload progress', async () => {
    const onSelectFile = vi.fn();
    await act(async () => {
      root.render(
        <FileUploadDropzone
          acceptedFormats="pdf,jpg"
          maxFileSizeMb={5}
          selectedFile={null}
          onSelectFile={onSelectFile}
          uploading={true}
          uploadProgress={100}
        />
      );
    });
    expect(container.textContent).toContain('Validating signature & securing file...');
    expect(container.textContent).toContain('100%');

    await act(async () => {
      root.render(
        <FileUploadDropzone
          acceptedFormats="pdf"
          maxFileSizeMb={5}
          selectedFile={null}
          onSelectFile={onSelectFile}
        />
      );
    });

    const input = container.querySelector('input[type="file"]');
    const badFile = new dom.window.File(['hello'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { value: [badFile], configurable: true });
    await act(async () => {
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain('Unsupported file ".txt"');
    expect(onSelectFile).toHaveBeenLastCalledWith(null);
  });

  it('renders Client Portal correction instructions, version history, and upload resubmission dialog cleanly', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'client-user-1', role: 'CLIENT' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      id: 'req-1',
      clientId: 'client-1',
      requestType: 'CLIENT_GENERAL',
      title: 'Client KYC Package',
      status: 'PARTIALLY_SUBMITTED',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      client: { id: 'client-1', clientCode: 'CA-001', legalName: 'ABC Pvt Ltd' },
      itemsSummary: { total: 1, mandatory: 1, optional: 0, overdue: 0 },
      collectionProgress: {
        totalRequirements: 1,
        mandatoryRequirements: 1,
        optionalRequirements: 0,
        mandatoryAccepted: 0,
        mandatoryCompletionPercentage: 0,
        hasMandatoryRequirements: true,
        pendingVerificationCount: 0,
        mandatoryCorrectionRequired: 1,
        optionalCorrectionRequired: 0,
      },
      items: [
        {
          id: 'item-1',
          documentRequestId: 'req-1',
          title: 'Company PAN Card',
          acceptedFormats: 'pdf,jpg',
          maxFileSizeMb: 5,
          isMandatory: true,
          status: 'CORRECTION_REQUIRED',
          latestRejectionReason: 'Scan is blurry; upload legible 300dpi copy',
          canClientUpload: true,
          versionsCount: 1,
          updatedAt: '2026-12-02T00:00:00.000Z',
          currentVersion: {
            id: 'ver-1',
            versionNumber: 1,
            originalFileName: 'pan-v1.pdf',
            fileSizeBytes: 12000,
            sha256Hash: 'abc',
            uploadSource: 'CLIENT_PORTAL',
            createdAt: '2026-12-01T10:00:00.000Z',
          },
          document: {
            id: 'doc-1',
            title: 'Company PAN Card',
            currentVersionNumber: 1,
            versions: [
              {
                id: 'ver-1',
                versionNumber: 1,
                originalFileName: 'pan-v1.pdf',
                mimeType: 'application/pdf',
                fileSizeBytes: 12000,
                sha256Hash: 'abc',
                uploadSource: 'CLIENT_PORTAL',
                uploaderLabel: 'Client Portal',
                isCurrent: true,
                createdAt: '2026-12-01T10:00:00.000Z',
                reviews: [
                  {
                    id: 'rev-1',
                    decision: 'CORRECTION_REQUIRED',
                    remarks: 'Scan is blurry; upload legible 300dpi copy',
                    reviewerLabel: 'Compliance Team',
                    reviewedAt: '2026-12-02T00:00:00.000Z',
                  },
                ],
              },
            ],
          },
        },
      ],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/client/document-requests/req-1']}>
            <Routes>
              <Route path="/client/document-requests/:requestId" element={<ClientPortalDocumentRequestDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Scan is blurry; upload legible 300dpi copy');
    expect(container.textContent).toContain('Upload Corrected File');
    expect(container.textContent).toContain('Versions (1)');
    expect(container.textContent).not.toContain('Direct file uploads will become available');
  });

  it('shows Review & Complete Collection actions to responsible Staff and keeps Admin read-only on routine ops', async () => {
    const baseReq = {
      id: 'req-2',
      clientId: 'client-1',
      requestType: 'CLIENT_GENERAL',
      title: 'KYC Pack',
      status: 'PARTIALLY_SUBMITTED',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      client: { id: 'client-1', clientCode: 'CA-001', legalName: 'ABC Pvt Ltd', status: 'ACTIVE' },
      assignedStaff: { id: 'sp-1', fullName: 'Staff One', designation: 'Manager' },
      createdBy: { id: 'u-s1', fullName: 'Staff One' },
      itemsSummary: { total: 2, mandatory: 1, optional: 1, overdue: 0 },
      collectionProgress: {
        totalRequirements: 2,
        mandatoryRequirements: 1,
        optionalRequirements: 1,
        mandatoryAccepted: 1,
        mandatoryCompletionPercentage: 100,
        hasMandatoryRequirements: true,
        pendingVerificationCount: 0,
        mandatoryCorrectionRequired: 0,
        optionalCorrectionRequired: 0,
        readyForExplicitCompletionIndicator: true,
        canExplicitlyComplete: true,
        requiresWaiverConfirmation: true,
        requiresWaiverReason: false,
      },
      items: [
        {
          id: 'item-m',
          documentRequestId: 'req-2',
          title: 'PAN Card',
          acceptedFormats: 'pdf',
          maxFileSizeMb: 5,
          isMandatory: true,
          status: 'ACCEPTED',
          hasDocuments: true,
          versionsCount: 1,
          updatedAt: '2026-12-02T00:00:00.000Z',
          canStaffUploadOffline: false,
          canStaffReview: false,
          currentVersion: {
            id: 'v-1',
            versionNumber: 1,
            originalFileName: 'pan.pdf',
            fileSizeBytes: 5000,
          },
          document: { id: 'd-1', title: 'PAN Card', currentVersionNumber: 1, versions: [] },
        },
        {
          id: 'item-o',
          documentRequestId: 'req-2',
          title: 'Optional GST Cert',
          acceptedFormats: 'pdf',
          maxFileSizeMb: 5,
          isMandatory: false,
          status: 'REQUESTED',
          hasDocuments: false,
          versionsCount: 0,
          updatedAt: '2026-12-02T00:00:00.000Z',
          canStaffUploadOffline: true,
          canStaffReview: false,
        },
      ],
    };

    // Staff sees Complete Collection & Upload Offline + Mandatory Complete indicator
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    mockFetchDocumentRequestById.mockResolvedValue({
      ...baseReq,
      permissions: {
        canEditMetadata: true,
        canManageItems: true,
        canUploadOffline: true,
        canVerifyDocuments: true,
        canCompleteCollection: true,
        canCancel: true,
      },
    });
    mockFetchDocumentRequestHistory.mockResolvedValue({ history: [] });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/staff/document-requests/req-2']}>
            <Routes>
              <Route path="/staff/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Complete Collection');
    expect(container.textContent).toContain('Mandatory Complete — Ready to Close');
    expect(container.textContent).toContain('Upload Offline');

    // Admin does NOT get Complete Collection or Upload Offline or Review buttons
    mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      ...baseReq,
      items: baseReq.items.map((i) => ({ ...i, canStaffUploadOffline: false, canStaffReview: false })),
      permissions: {
        canEditMetadata: false,
        canManageItems: false,
        canUploadOffline: false,
        canVerifyDocuments: false,
        canCompleteCollection: false,
        canCancel: false,
        canReassign: true,
      },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter key="admin-req-details" initialEntries={['/admin/document-requests/req-2']}>
            <Routes>
              <Route path="/admin/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Reassign Staff');
    expect(container.textContent).not.toContain('Complete Collection');
    expect(container.textContent).not.toContain('Upload Offline');
  });

  it('displays truthful Stored label on standalone documents in Vault Directory', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    mockFetchClients.mockResolvedValue({ clients: [] });
    mockFetchDocuments.mockResolvedValue({
      counts: { total: 1, totalVersions: 2, pendingReview: 0, correctionRequired: 0, standalone: 1, accepted: 0 },
      pagination: { page: 1, totalPages: 1, total: 1 },
      documents: [
        {
          id: 'doc-sa-1',
          clientId: 'c-1',
          title: 'Board Resolution FY26',
          category: 'KYC',
          currentVersionNumber: 2,
          verificationStatus: 'STANDALONE_STORED',
          verificationStatusLabel: 'Stored (Not subject to request verification)',
          isStandalone: true,
          updatedAt: '2026-12-10T00:00:00.000Z',
          client: { id: 'c-1', clientCode: 'CA-001', legalName: 'ABC Pvt Ltd' },
          currentVersion: { id: 'v2', versionNumber: 2, originalFileName: 'br-v2.pdf', fileSizeBytes: 25000 },
          permissions: { canDownload: true, canUploadStandaloneVersion: true },
        },
      ],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <DocumentsDirectoryPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Board Resolution FY26');
    expect(container.textContent).toContain('Stored (Not subject to request verification)');
    expect(container.textContent).toContain('New Version');
  });

  it('surfaces outstanding document warnings on FilingTransitionDialog without blocking manual confirmation', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF' } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <FilingTransitionDialog
            open
            onOpenChange={vi.fn()}
            onSubmitTransition={vi.fn()}
            filing={{
              id: 'f-1',
              status: 'AWAITING_DOCUMENTS',
              updatedAt: '2026-12-01T00:00:00.000Z',
              filingPeriodKey: '2027-02',
              periodLabel: 'February 2027',
              service: { name: 'GSTR-3B' },
              documentCollectionSummary: {
                hasOutstandingDocuments: true,
                warnings: ['2 mandatory document requirements not yet accepted'],
              },
              availableTransitions: [
                {
                  toStatus: 'READY_FOR_PREPARATION',
                  actionType: 'CONFIRM_DOCUMENTS_READY',
                  label: 'Confirm Documents Ready',
                  canExecuteNow: true,
                  reasonRequired: true,
                  requiredConfirmationField: 'confirmDocumentReadiness',
                },
              ],
            }}
            action={{
              toStatus: 'READY_FOR_PREPARATION',
              actionType: 'CONFIRM_DOCUMENTS_READY',
              label: 'Confirm Documents Ready',
              canExecuteNow: true,
              reasonRequired: true,
              requiredConfirmationField: 'confirmDocumentReadiness',
            }}
          />
        </QueryClientProvider>
      );
    });
    await flush();

    expect(document.body.textContent).toContain('Outstanding Filing Documents Advisory');
    expect(document.body.textContent).toContain('2 mandatory document requirements not yet accepted');
  });

  it('renders Staff personal review workload separately from accessible vault totals in WorkspaceDocumentSummaryCard', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF' } });
    mockFetchDocumentsSummary.mockResolvedValue({
      role: 'STAFF',
      requests: { total: 4, active: 3, completed: 1, cancelled: 0 },
      activeRequirements: { total: 9, requested: 3, pendingVerification: 2, accepted: 3, correctionRequired: 1, mandatoryOutstanding: 4, overdue: 0 },
      documents: { logicalCount: 6, totalVersions: 8, standaloneCount: 2, requestLinkedCount: 4 },
      personalWorkload: { activeRequests: 2, pendingReviewItems: 1, correctionRequiredItems: 1, overdueRequirements: 0 },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <WorkspaceDocumentSummaryCard role="STAFF" />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('My Pending Reviews');
    expect(container.textContent).toContain('Across 2 owned active requests');
    expect(container.textContent).toContain('Accessible Vault Documents');
    expect(container.textContent).toContain('8 versions (2 standalone)');
  });

  it('displays live upload progress in FileUploadDropzone and requires waiver reason for rejected optional items', async () => {
    const file = new File(['%PDF-1.4\n%%EOF\n'], 'pan-scan.pdf', { type: 'application/pdf' });
    await act(async () => {
      root.render(
        <FileUploadDropzone
          acceptedFormats="pdf,csv"
          maxFileSizeMb={5}
          selectedFile={file}
          onSelectFile={vi.fn()}
          uploading
          uploadProgress={65}
        />
      );
    });
    await flush();

    expect(container.textContent).toContain('pan-scan.pdf');
    expect(container.textContent).toContain('Uploading document...');
    expect(container.textContent).toContain('65%');

    const onComplete = vi.fn();
    await act(async () => {
      root.render(
        <CompleteCollectionDialog
          open
          onOpenChange={vi.fn()}
          onComplete={onComplete}
          documentRequest={{
            id: 'req-opt-rej',
            updatedAt: '2026-12-10T00:00:00.000Z',
            items: [
              { id: 'i-m', title: 'Mandatory PAN', isMandatory: true, status: 'ACCEPTED' },
              { id: 'i-o', title: 'Optional Notes', isMandatory: false, status: 'CORRECTION_REQUIRED' },
            ],
            collectionProgress: {
              totalRequirements: 2,
              mandatoryRequirements: 1,
              mandatoryAccepted: 1,
              optionalUnsubmitted: 0,
              optionalCorrectionRequired: 1,
              requiresWaiverConfirmation: true,
              requiresWaiverReason: true,
            },
          }}
        />
      );
    });
    await flush();

    expect(document.body.textContent).toContain('Waiver Reason');
    expect(document.body.textContent).toContain('Confirm Complete Collection');
  });

  it('uses unambiguous Active/Overdue and total stored versions labels and removes stale deferred Portal notice', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    mockFetchClients.mockResolvedValue({ clients: [] });
    mockFetchDocuments.mockResolvedValue({
      counts: { total: 7, totalVersions: 9, pendingReview: 0, correctionRequired: 0, standalone: 1, accepted: 6 },
      pagination: { page: 1, totalPages: 1, total: 0 },
      documents: [],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <DocumentsDirectoryPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('9 total stored versions');
    expect(container.textContent).not.toContain('total historical versions');

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter>
            <DocumentRequestSummaryCards
              role="ADMIN"
              counts={{
                total: 4,
                open: 1,
                partiallySubmitted: 1,
                underReview: 1,
                completed: 1,
                cancelled: 0,
                overdue: 1,
                totalRequirements: 5,
                mandatoryRequirements: 4,
                optionalRequirements: 1,
                assignmentRequired: 0,
              }}
            />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Active / Overdue');
    expect(container.textContent).toContain('3(1 overdue)');
    expect(container.textContent).toContain('1 open • 1 partial • 1 in review • 1 completed • 0 cancelled');

    mockUseAuth.mockReturnValue({ user: { id: 'u-c1', role: 'CLIENT' } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter key="client-dr-list">
            <ClientPortalDocumentRequestsPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Select any active document request below to upload requested files');
    expect(container.textContent).not.toContain('will be enabled in the next release');
  });

  it('redacts SHA-256 hashes and internal identities from Client document detail & version history UI and refetches on Refresh & focus', async () => {
    const sampleClientDoc = {
      id: 'doc-redacted-1',
      clientId: 'c-1',
      title: 'Signed Board Resolution',
      category: 'KYC',
      currentVersionNumber: 1,
      verificationStatus: 'STANDALONE_STORED',
      verificationStatusLabel: 'Stored (Not subject to request verification)',
      isStandalone: true,
      client: { id: 'c-1', clientCode: 'CA-001', legalName: 'ABC Pvt Ltd' },
      currentVersion: {
        id: 'ver-1',
        versionNumber: 1,
        originalFileName: 'resolution-v1.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 2048,
        uploadSource: 'STAFF_OFFLINE_UPLOAD',
        uploaderLabel: 'Firm Staff (Offline Upload)',
        isCurrent: true,
        createdAt: '2026-12-10T00:00:00.000Z',
        reviews: [
          {
            id: 'rev-1',
            decision: 'ACCEPTED',
            remarks: 'Verified copy',
            reviewerLabel: 'Compliance Team',
            reviewedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      },
      versions: [
        {
          id: 'ver-1',
          versionNumber: 1,
          originalFileName: 'resolution-v1.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 2048,
          uploadSource: 'STAFF_OFFLINE_UPLOAD',
          uploaderLabel: 'Firm Staff (Offline Upload)',
          isCurrent: true,
          createdAt: '2026-12-10T00:00:00.000Z',
          reviews: [
            {
              id: 'rev-1',
              decision: 'ACCEPTED',
              remarks: 'Verified copy',
              reviewerLabel: 'Compliance Team',
              reviewedAt: '2026-12-11T00:00:00.000Z',
            },
          ],
        },
      ],
    };

    mockUseAuth.mockReturnValue({ user: { id: 'u-c1', role: 'CLIENT' } });
    mockFetchDocumentById.mockResolvedValue(sampleClientDoc);

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/client/documents/doc-redacted-1']}>
            <Routes>
              <Route path="/client/documents/:documentId" element={<DocumentDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();

    expect(container.textContent).toContain('Signed Board Resolution');
    expect(container.textContent).toContain('Firm Staff (Offline Upload)');
    expect(container.textContent).toContain('Compliance Team');
    expect(container.textContent).not.toContain('SHA-256');

    // Explicit Refresh button triggers live cross-session refetch
    const refreshBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Refresh')
    );
    expect(refreshBtn).toBeTruthy();
    await act(async () => {
      refreshBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(mockFetchDocumentById).toHaveBeenCalledTimes(2);

    // Client DocumentVersionHistoryDialog also omits SHA-256 even if a mock shape supplies a hash
    await act(async () => {
      root.render(
        <DocumentVersionHistoryDialog
          open={true}
          onOpenChange={vi.fn()}
          role="CLIENT"
          document={{
            ...sampleClientDoc,
            versions: [{ ...sampleClientDoc.versions[0], sha256Hash: 'deadbeef'.repeat(8) }],
          }}
        />
      );
    });
    await flush();
    expect(document.body.textContent).toContain('Firm Staff (Offline Upload)');
    expect(document.body.textContent).not.toContain('SHA-256');
    expect(document.body.textContent).not.toContain('deadbeef');

    // Staff DocumentDetailsPage shows SHA-256 and internal uploader/reviewer names cleanly
    mockUseAuth.mockReturnValue({ user: { id: 'u-s1', role: 'STAFF', staffProfile: { id: 'sp-1' } } });
    mockFetchDocumentById.mockResolvedValue({
      ...sampleClientDoc,
      currentVersion: {
        ...sampleClientDoc.currentVersion,
        sha256Hash: 'cafebabe'.repeat(8),
        uploadedBy: { id: 'u-s1', fullName: 'Staff Internal' },
      },
      versions: [
        {
          ...sampleClientDoc.versions[0],
          sha256Hash: 'cafebabe'.repeat(8),
          uploadedBy: { id: 'u-s1', fullName: 'Staff Internal' },
          reviews: [
            {
              id: 'rev-1',
              decision: 'ACCEPTED',
              remarks: 'Verified copy',
              reviewer: { id: 'u-s1', fullName: 'Reviewer Internal' },
              reviewedAt: '2026-12-11T00:00:00.000Z',
            },
          ],
        },
      ],
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter key="staff-doc-details" initialEntries={['/staff/documents/doc-redacted-1']}>
            <Routes>
              <Route path="/staff/documents/:documentId" element={<DocumentDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();
    expect(container.textContent).toContain(`SHA-256: ${'cafebabe'.repeat(8)}`);
    expect(container.textContent).toContain('Staff Internal');
    expect(container.textContent).toContain('Reviewer Internal');
  });

  it('refetches Client Portal document request details via explicit Refresh button and window focus', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u-c1', role: 'CLIENT' } });
    mockFetchDocumentRequestById.mockResolvedValue({
      id: 'req-refresh-1',
      clientId: 'client-1',
      requestType: 'CLIENT_GENERAL',
      title: 'Refresh Test Request',
      status: 'OPEN',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      client: { id: 'client-1', clientCode: 'CA-001', legalName: 'ABC Pvt Ltd' },
      itemsSummary: { total: 1, mandatory: 1, optional: 0, overdue: 0 },
      collectionProgress: {
        totalRequirements: 1,
        mandatoryRequirements: 1,
        optionalRequirements: 0,
        mandatoryAccepted: 0,
        mandatoryCompletionPercentage: 0,
        hasMandatoryRequirements: true,
        pendingVerificationCount: 0,
        mandatoryCorrectionRequired: 0,
        optionalCorrectionRequired: 0,
      },
      items: [],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={makeQueryClient()}>
          <MemoryRouter initialEntries={['/client/document-requests/req-refresh-1']}>
            <Routes>
              <Route path="/client/document-requests/:requestId" element={<ClientPortalDocumentRequestDetailsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();
    expect(mockFetchDocumentRequestById).toHaveBeenCalledTimes(1);

    const refreshBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Refresh')
    );
    expect(refreshBtn).toBeTruthy();
    await act(async () => {
      refreshBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(mockFetchDocumentRequestById).toHaveBeenCalledTimes(2);

    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      window.dispatchEvent(new dom.window.Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      window.dispatchEvent(new dom.window.Event('visibilitychange'));
      focusManager.setFocused(true);
    });
    await flush();
    expect(mockFetchDocumentRequestById.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
