import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { ProtectedRoute, PublicOnlyRoute, RoleHomeRedirect, RoleRoute } from '@/routes/AuthGuards';
import { WorkspaceShell } from '@/layouts/WorkspaceShell';
import { ClientShell } from '@/layouts/ClientShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { ActivateAccountPage } from '@/features/auth/ActivateAccountPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { UnauthorizedPage } from '@/features/auth/UnauthorizedPage';
import { WorkspaceHomePage } from '@/features/workspace/WorkspaceHomePage';
import { UsersManagementPage } from '@/features/users/UsersManagementPage';
import { ClientsManagementPage } from '@/features/clients/ClientsManagementPage';
import { ClientDetailsPage } from '@/features/clients/ClientDetailsPage';
import { StaffManagementPage } from '@/features/staff/StaffManagementPage';
import { StaffClientsPage } from '@/features/clients/StaffClientsPage';
import { ClientPortalHomePage } from '@/features/clients/ClientPortalHomePage';
import { ClientPortalProfilePage } from '@/features/clients/ClientPortalProfilePage';
import { ServicesAndChecklistsPage } from '@/features/services/ServicesAndChecklistsPage';
import { ChecklistDetailsPage } from '@/features/services/ChecklistDetailsPage';
import { ServiceEnrollmentsPage } from '@/features/clientServices/ServiceEnrollmentsPage';
import { ClientPortalServicesPage } from '@/features/clientServices/ClientPortalServicesPage';
import { FilingsDirectoryPage } from '@/features/filings/FilingsDirectoryPage';
import { FilingDetailsPage } from '@/features/filings/FilingDetailsPage';
import { TasksDirectoryPage } from '@/features/tasks/TasksDirectoryPage';
import { TaskDetailsPage } from '@/features/tasks/TaskDetailsPage';
import { ClientPortalFilingsPage } from '@/features/filings/ClientPortalFilingsPage';
import { ClientPortalFilingDetailsPage } from '@/features/filings/ClientPortalFilingDetailsPage';
import { DocumentRequestsDirectoryPage } from '@/features/documentRequests/DocumentRequestsDirectoryPage';
import { DocumentRequestDetailsPage } from '@/features/documentRequests/DocumentRequestDetailsPage';
import { ClientPortalDocumentRequestsPage } from '@/features/documentRequests/ClientPortalDocumentRequestsPage';
import { ClientPortalDocumentRequestDetailsPage } from '@/features/documentRequests/ClientPortalDocumentRequestDetailsPage';
import { DocumentsDirectoryPage } from '@/features/documents/DocumentsDirectoryPage';
import { DocumentDetailsPage } from '@/features/documents/DocumentDetailsPage';
import { ClientPortalDocumentsPage } from '@/features/documents/ClientPortalDocumentsPage';
import { SystemStatusPage } from '@/features/system/SystemStatusPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30 * 1000,
    },
  },
});

function RoleAwareShell() {
  const { user } = useAuth();
  if (user?.role === 'CLIENT') {
    return <ClientShell />;
  }
  return <WorkspaceShell />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<PublicOnlyRoute />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              </Route>

              {/* Token-based onboarding & recovery links accessible directly */}
              <Route path="/activate" element={<ActivateAccountPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />

              <Route element={<ProtectedRoute />}>
                <Route path="/unauthorized" element={<UnauthorizedPage />} />

                {/* Role-specific protected home workspaces */}
                <Route element={<RoleRoute allowedRoles={['ADMIN']} />}>
                  <Route element={<WorkspaceShell />}>
                    <Route path="/admin" element={<WorkspaceHomePage />} />
                    <Route path="/admin/clients" element={<ClientsManagementPage />} />
                    <Route path="/admin/clients/:id" element={<ClientDetailsPage />} />
                    <Route path="/admin/services" element={<ServicesAndChecklistsPage />} />
                    <Route path="/admin/services/:serviceId/enrollments" element={<ServiceEnrollmentsPage />} />
                    <Route path="/admin/checklists/:id" element={<ChecklistDetailsPage />} />
                    <Route path="/admin/filings" element={<FilingsDirectoryPage />} />
                    <Route path="/admin/filings/:filingId" element={<FilingDetailsPage />} />
                    <Route path="/admin/document-requests" element={<DocumentRequestsDirectoryPage />} />
                    <Route path="/admin/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
                    <Route path="/admin/documents" element={<DocumentsDirectoryPage />} />
                    <Route path="/admin/documents/:documentId" element={<DocumentDetailsPage />} />
                    <Route path="/admin/tasks" element={<TasksDirectoryPage />} />
                    <Route path="/admin/tasks/:taskId" element={<TaskDetailsPage />} />
                    <Route path="/admin/staff" element={<StaffManagementPage />} />
                    <Route path="/admin/users" element={<UsersManagementPage />} />
                    <Route path="/system/diagnostics" element={<SystemStatusPage />} />
                  </Route>
                </Route>

                <Route element={<RoleRoute allowedRoles={['STAFF']} />}>
                  <Route element={<WorkspaceShell />}>
                    <Route path="/staff" element={<WorkspaceHomePage />} />
                    <Route path="/staff/clients" element={<StaffClientsPage />} />
                    <Route path="/staff/clients/:id" element={<ClientDetailsPage />} />
                    <Route path="/staff/services" element={<ServicesAndChecklistsPage />} />
                    <Route path="/staff/services/:serviceId/enrollments" element={<ServiceEnrollmentsPage />} />
                    <Route path="/staff/checklists/:id" element={<ChecklistDetailsPage />} />
                    <Route path="/staff/filings" element={<FilingsDirectoryPage />} />
                    <Route path="/staff/filings/:filingId" element={<FilingDetailsPage />} />
                    <Route path="/staff/document-requests" element={<DocumentRequestsDirectoryPage />} />
                    <Route path="/staff/document-requests/:requestId" element={<DocumentRequestDetailsPage />} />
                    <Route path="/staff/documents" element={<DocumentsDirectoryPage />} />
                    <Route path="/staff/documents/:documentId" element={<DocumentDetailsPage />} />
                    <Route path="/staff/tasks" element={<TasksDirectoryPage />} />
                    <Route path="/staff/tasks/:taskId" element={<TaskDetailsPage />} />
                  </Route>
                </Route>

                <Route element={<RoleRoute allowedRoles={['CLIENT']} />}>
                  <Route element={<ClientShell />}>
                    <Route path="/client" element={<ClientPortalHomePage />} />
                    <Route path="/client/profile" element={<ClientPortalProfilePage />} />
                    <Route path="/client/services" element={<ClientPortalServicesPage />} />
                    <Route path="/client/filings" element={<ClientPortalFilingsPage />} />
                    <Route path="/client/filings/:filingId" element={<ClientPortalFilingDetailsPage />} />
                    <Route path="/client/document-requests" element={<ClientPortalDocumentRequestsPage />} />
                    <Route path="/client/document-requests/:requestId" element={<ClientPortalDocumentRequestDetailsPage />} />
                    <Route path="/client/documents" element={<ClientPortalDocumentsPage />} />
                    <Route path="/client/documents/:documentId" element={<DocumentDetailsPage />} />
                  </Route>
                </Route>

                {/* Shared authenticated security route inside user's role shell */}
                <Route element={<RoleAwareShell />}>
                  <Route path="/change-password" element={<ChangePasswordPage />} />
                </Route>
              </Route>

              <Route path="/" element={<RoleHomeRedirect />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
          <Toaster
            position="top-right"
            offset={{ top: 68, right: 20 }}
            mobileOffset={{ top: 64, right: 12 }}
            toastOptions={{
              className: 'font-sans text-sm border border-line shadow-elevated',
            }}
            richColors
            closeButton
          />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
