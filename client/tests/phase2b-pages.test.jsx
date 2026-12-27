import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchUsers = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/users.api', () => ({
  fetchUsersRequest: (...args) => mockFetchUsers(...args),
  fetchUserDetailsRequest: vi.fn(),
  createUserRequest: vi.fn(),
  updateUserRequest: vi.fn(),
  updateUserStatusRequest: vi.fn(),
  resendActivationRequest: vi.fn(),
  fetchDevOutboxRequest: vi.fn(),
  clearDevOutboxRequest: vi.fn(),
}));

import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { LoginPage } from '../src/features/auth/LoginPage.jsx';
import { ForgotPasswordPage } from '../src/features/auth/ForgotPasswordPage.jsx';
import { ActivateAccountPage } from '../src/features/auth/ActivateAccountPage.jsx';
import { ResetPasswordPage } from '../src/features/auth/ResetPasswordPage.jsx';
import { UsersManagementPage } from '../src/features/users/UsersManagementPage.jsx';

describe('Phase 2B Frontend Navigation & Auth Pages Regression Tests', () => {
  it('shows User Management link only to ADMIN and hides it from STAFF', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'a1', fullName: 'Partner', email: 'admin@firm.test', role: 'ADMIN' },
      logout: vi.fn(),
    });
    const adminShell = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/admin']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(adminShell).toContain('User Management');
    expect(adminShell).toContain('href="/admin/users"');

    mockUseAuth.mockReturnValue({
      user: { id: 's1', fullName: 'Staff User', email: 'staff@firm.test', role: 'STAFF' },
      logout: vi.fn(),
    });
    const staffShell = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/staff']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(staffShell).not.toContain('User Management');
    expect(staffShell).not.toContain('/admin/users');
  });

  it('renders functional Forgot password link on LoginPage and ForgotPasswordPage form', () => {
    mockUseAuth.mockReturnValue({
      login: vi.fn(),
      sessionExpired: false,
    });
    const loginHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    );
    expect(loginHtml).toContain('CA Nexus');
    expect(loginHtml).toContain('One Platform. Connected Practice');
    expect(loginHtml).toContain('Digital Document &amp; Filing Tracking System');
    expect(loginHtml).toContain('Simplify compliance.');
    expect(loginHtml).toContain('Connect your practice.');
    expect(loginHtml).toContain('Client Management');
    expect(loginHtml).toContain('Document Management');
    expect(loginHtml).toContain('Filing Management');
    expect(loginHtml).toContain('Security &amp; Audit');
    expect(loginHtml).toContain('Role-Based Access');
    expect(loginHtml).toContain('Document Versioning');
    expect(loginHtml).toContain('Filing Workflow Management');
    expect(loginHtml).toContain('Security &amp; Audit Integrity');
    expect(loginHtml).not.toContain('acknowledgement tracking');
    expect(loginHtml).toContain('surface-dark-panel');
    expect(loginHtml).toContain('bg-[#111827]');
    expect(loginHtml).toContain('text-white');
    expect(loginHtml).toContain('text-[#CBD5E1]');
    expect(loginHtml).toContain('border-[#334155]');
    expect(loginHtml).toContain('bg-[#4F46E5]');
    expect(loginHtml).toContain('lg:h-screen lg:grid-cols-[55fr_45fr] lg:overflow-hidden');
    expect(loginHtml).toContain('min-h-0 lg:flex-1 lg:overflow-y-auto');
    expect(loginHtml).toContain('HttpOnly session protection');
    expect(loginHtml).not.toContain('Encrypted session transport');
    expect(loginHtml).toContain('lg:h-full lg:overflow-y-auto overflow-x-hidden');
    expect(loginHtml).toContain('m-auto w-full max-w-md');
    expect(loginHtml).not.toContain('CA Practice Hub');
    expect(loginHtml).toContain('Forgot password?');
    expect(loginHtml).toContain('href="/forgot-password"');

    const forgotHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ForgotPasswordPage />
      </MemoryRouter>
    );
    expect(forgotHtml).toContain('CA Nexus');
    expect(forgotHtml).toContain('One Platform. Connected Practice');
    expect(forgotHtml).toContain('text-[#0F172A]');
    expect(forgotHtml).toContain('text-[#475569]');
    expect(forgotHtml).not.toContain('CA Practice Hub');
    expect(forgotHtml).toContain('Forgot password');
    expect(forgotHtml).toContain('Request Reset Link');
  });

  it('renders ActivateAccountPage and ResetPasswordPage cleanly with CA Nexus branding', () => {
    mockUseAuth.mockReturnValue({ clearAuthState: vi.fn() });

    const activateHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/activate']}>
        <ActivateAccountPage />
      </MemoryRouter>
    );
    expect(activateHtml).toContain('CA Nexus');
    expect(activateHtml).toContain('One Platform. Connected Practice');
    expect(activateHtml).not.toContain('CA Practice Hub');

    const resetHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/reset-password']}>
        <ResetPasswordPage />
      </MemoryRouter>
    );
    expect(resetHtml).toContain('CA Nexus');
    expect(resetHtml).toContain('One Platform. Connected Practice');
    expect(resetHtml).not.toContain('CA Practice Hub');
  });

  it('renders UsersManagementPage controls and loading state cleanly', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'a1', fullName: 'Partner', email: 'admin@firm.test', role: 'ADMIN' },
    });
    mockFetchUsers.mockResolvedValue({
      users: [],
      meta: { page: 1, limit: 15, total: 0, totalPages: 1 },
    });

    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <UsersManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(html).toContain('User Management');
    expect(html).toContain('Create Staff Account');
    expect(html).toContain('Create Client User');
    expect(html).toContain('All Roles');
    expect(html).toContain('All Statuses');
  });
});
