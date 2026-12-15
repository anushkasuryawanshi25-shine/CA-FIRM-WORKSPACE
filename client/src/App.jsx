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
                    <Route path="/admin/users" element={<UsersManagementPage />} />
                    <Route path="/system/diagnostics" element={<SystemStatusPage />} />
                  </Route>
                </Route>

                <Route element={<RoleRoute allowedRoles={['STAFF']} />}>
                  <Route element={<WorkspaceShell />}>
                    <Route path="/staff" element={<WorkspaceHomePage />} />
                  </Route>
                </Route>

                <Route element={<RoleRoute allowedRoles={['CLIENT']} />}>
                  <Route element={<ClientShell />}>
                    <Route path="/client" element={<WorkspaceHomePage />} />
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
            richColors
            closeButton
          />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
