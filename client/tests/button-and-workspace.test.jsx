import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { describe, it, expect, vi } from 'vitest';
import { Button } from '../src/components/ui/Button.jsx';
import { ErrorBoundary } from '../src/components/common/ErrorBoundary.jsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
void __dirname;

const mockUseAuth = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

import { WorkspaceHomePage } from '../src/features/workspace/WorkspaceHomePage.jsx';
import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { ClientPortalHomePage } from '../src/features/clients/ClientPortalHomePage.jsx';
import { ClientShell } from '../src/layouts/ClientShell.jsx';
import { documentKeys } from '../src/api/documents.api.js';
import { UnauthorizedPage } from '../src/features/auth/UnauthorizedPage.jsx';

const SAMPLE_SUMMARY = {
  requests: { active: 2, completed: 1, cancelled: 0 },
  activeRequirements: {
    requested: 2,
    pendingVerification: 1,
    correctionRequired: 0,
    mandatoryOutstanding: 2,
    overdue: 0,
    accepted: 1,
  },
  documents: { logicalCount: 3, totalVersions: 4, standaloneCount: 1 },
  governance: { assignmentAttentionCount: 0 },
  personalWorkload: {
    activeRequests: 1,
    pendingReviewItems: 1,
    correctionRequiredItems: 0,
    overdueRequirements: 0,
  },
};

describe('Button & Radix Slot Regression Tests', () => {
  it('renders a standard button with text and icon', () => {
    const html = renderToStaticMarkup(
      <Button variant="primary">
        <KeyRound className="h-4 w-4" />
        Save Changes
      </Button>
    );

    expect(html).toContain('<button');
    expect(html).toContain('type="button"');
    expect(html).toContain('Save Changes');
    expect(html).toContain('<svg');
  });

  it('renders loading state on normal button with disabled and aria-busy', () => {
    const html = renderToStaticMarkup(
      <Button type="submit" loading>
        Signing In
      </Button>
    );

    expect(html).toContain('type="submit"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('animate-spin');
    expect(html).toContain('Signing In');
  });

  it('renders Button with asChild and React Router Link without throwing Slot error', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Button asChild variant="outline" size="md">
          <Link to="/change-password">
            <KeyRound className="h-4 w-4" />
            Change Password
          </Link>
        </Button>
      </MemoryRouter>
    );

    expect(html).toContain('<a');
    expect(html).toContain('href="/change-password"');
    expect(html).toContain('Change Password');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('disabled=');
  });

  it('renders Button with asChild when loading or disabled safely via aria attributes', () => {
    const htmlLoading = renderToStaticMarkup(
      <MemoryRouter>
        <Button asChild loading>
          <Link to="/admin">Navigating</Link>
        </Button>
      </MemoryRouter>
    );
    expect(htmlLoading).toContain('href="/admin"');
    expect(htmlLoading).toContain('aria-disabled="true"');
    expect(htmlLoading).toContain('aria-busy="true"');
    expect(htmlLoading).toContain('animate-spin');
    expect(htmlLoading).toContain('Navigating');
  });
});

describe('Admin Workspace & ErrorBoundary Regression Tests', () => {
  it('renders WorkspaceHomePage for authenticated ADMIN without runtime errors', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'admin-1',
        fullName: 'CA Managing Partner',
        email: 'partner@firm.example',
        role: 'ADMIN',
        status: 'ACTIVE',
        lastLoginAt: '2026-12-15T10:30:00.000Z',
      },
      logoutAll: vi.fn(),
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(documentKeys.summary('ADMIN:admin-1'), SAMPLE_SUMMARY);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin']}>
          <WorkspaceHomePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(html).toContain('Welcome back, CA Managing Partner');
    expect(html).toContain('Workspace Overview');
    expect(html).toContain("Oversee your firm&#x27;s clients, compliance filings, documents and team operations.");
    expect(html).toContain('border-l-[3px] border-[#4F46E5]');
    expect(html).toContain('font-semibold');
    expect(html).toContain('CA Managing Partner');
    expect(html).toContain('partner@firm.example');
    expect(html).not.toContain('data-testid="dashboard-user-summary"');
    expect(html).toContain('Session &amp; Security Controls');
    expect(html).toContain('Revoke All Sessions');
    expect(html).toContain('href="/admin/document-requests"');
    expect(html).toContain('href="/admin/documents"');

    // Redundant header navigation buttons removed from Admin dashboard
    expect(html).not.toContain('href="/change-password"');
    expect(html).not.toContain('href="/admin/clients"');
    expect(html).not.toContain('href="/admin/services"');
    expect(html).not.toContain('href="/admin/filings"');
    expect(html).not.toContain('href="/admin/tasks"');
    expect(html).not.toContain('href="/admin/staff"');
    expect(html).not.toContain('href="/admin/users"');
    expect(html).not.toContain('href="/system/diagnostics"');
    expect(html).not.toContain('Verified live via /api/v1/auth/me');
    expect(html).not.toContain('Phase 2A active protection summary');
    expect(html).not.toContain('subsequent phases');
  });

  it('renders WorkspaceHomePage cleanly for authenticated STAFF without redundant header links', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'staff-1',
        fullName: 'Audit Associate',
        email: 'staff@firm.example',
        role: 'STAFF',
        status: 'ACTIVE',
      },
      logoutAll: vi.fn(),
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(documentKeys.summary('STAFF:staff-1'), SAMPLE_SUMMARY);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/staff']}>
          <WorkspaceHomePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(html).toContain('Welcome back, Audit Associate');
    expect(html).toContain('Workspace Overview');
    expect(html).toContain('Manage your clients, filings, documents and daily tasks in one place.');
    expect(html).toContain('Audit Associate');
    expect(html).toContain('staff@firm.example');
    expect(html).not.toContain('data-testid="dashboard-user-summary"');
    expect(html).toContain('Revoke All Sessions');
    expect(html).toContain('href="/staff/document-requests"');
    expect(html).toContain('href="/staff/documents"');

    expect(html).not.toContain('href="/change-password"');
    expect(html).not.toContain('href="/staff/clients"');
    expect(html).not.toContain('href="/staff/services"');
    expect(html).not.toContain('href="/staff/filings"');
    expect(html).not.toContain('href="/staff/tasks"');
    expect(html).not.toContain('Verified live via /api/v1/auth/me');
    expect(html).not.toContain('Phase 2A');
  });

  it('renders ClientPortalHomePage cleanly without redundant header buttons while preserving ClientShell nav', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'client-1',
        fullName: 'Client Director',
        email: 'director@client.example',
        role: 'CLIENT',
        status: 'ACTIVE',
      },
      logout: vi.fn(),
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(documentKeys.summary('CLIENT:client-1'), SAMPLE_SUMMARY);
    const homeHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/client']}>
          <ClientPortalHomePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(homeHtml).toContain('Welcome back, Client Director');
    expect(homeHtml).toContain('Workspace Overview');
    expect(homeHtml).toContain('Track your compliance filings, submit documents and manage your organization.');
    expect(homeHtml).toContain('Client Director');
    expect(homeHtml).toContain('director@client.example');
    expect(homeHtml).not.toContain('data-testid="dashboard-user-summary"');
    expect(homeHtml).toContain('href="/client/document-requests"');
    expect(homeHtml).toContain('href="/client/documents"');
    expect(homeHtml).not.toContain('href="/client/profile"');
    expect(homeHtml).not.toContain('href="/client/services"');
    expect(homeHtml).not.toContain('href="/client/filings"');
    expect(homeHtml).not.toContain('href="/change-password"');
    expect(homeHtml).not.toContain('Verified live via /api/v1/auth/me');
    expect(homeHtml).not.toContain('subsequent phases');

    const shellHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/client']}>
        <ClientShell />
      </MemoryRouter>
    );
    expect(shellHtml).toContain('CA Nexus');
    expect(shellHtml).toContain('One Platform. Connected Practice');
    expect(shellHtml).toContain('Client Compliance Portal');
    expect(shellHtml).toContain('data-testid="topbar-user-profile"');
    expect(shellHtml).toContain('>CD<');
    expect(shellHtml).not.toContain('Digital Document &amp; Filing Tracking System');
    expect(shellHtml).toContain('surface-dark-panel');
    expect(shellHtml).toContain('bg-[#111827]');
    expect(shellHtml).toContain('text-white');
    expect(shellHtml).toContain('text-[#CBD5E1]');
    expect(shellHtml).toContain('bg-[#4F46E5]');
    expect(shellHtml).toContain('Client Director');
    expect(shellHtml).toContain('director@client.example');
    expect(shellHtml).toContain('Client Workspace');
    expect(shellHtml).not.toContain('Portal Overview');
    expect(shellHtml).not.toContain('CA Practice Hub');
    expect(shellHtml).toContain('h-screen overflow-hidden');
    expect(shellHtml).toContain('min-h-0 flex-1 space-y-1.5 overflow-y-auto');
    expect(shellHtml).toContain('min-h-0 flex-1 overflow-y-auto overflow-x-hidden');
    expect(shellHtml).toContain('href="/client"');
    expect(shellHtml).toContain('href="/client/profile"');
    expect(shellHtml).toContain('href="/client/services"');
    expect(shellHtml).toContain('href="/client/filings"');
    expect(shellHtml).toContain('href="/client/document-requests"');
    expect(shellHtml).toContain('href="/client/documents"');
    expect(shellHtml).toContain('href="/change-password"');
    expect(shellHtml).not.toContain('Staff Directory');
    expect(shellHtml).not.toContain('User Management');
    expect(shellHtml).not.toContain('System Diagnostics');
    expect(shellHtml).not.toContain('/admin/tasks');
    expect(shellHtml).not.toContain('/staff/tasks');
    expect(shellHtml).not.toContain('href="/admin/clients"');
    expect(shellHtml).toContain('Sign Out');
  });

  it('renders WorkspaceShell with ADMIN and STAFF CA Nexus branding and preserves formal title', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'admin-1',
        fullName: 'CA Managing Partner',
        email: 'partner@firm.example',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
      logout: vi.fn(),
    });

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/admin']}>
        <WorkspaceShell />
      </MemoryRouter>
    );

    expect(html).toContain('CA Nexus');
    expect(html).toContain('One Platform. Connected Practice');
    expect(html).toContain('Administrator / CA Workspace');
    expect(html).toContain('text-[18px] sm:text-[19px] font-semibold');
    expect(html).toContain('data-testid="topbar-user-profile"');
    expect(html).toContain('>CP<');
    expect(html).not.toContain('Digital Document &amp; Filing Tracking System');
    expect(html).not.toContain('CA Practice Hub');
    expect(html).not.toContain('Compliance Operations');
    expect(html).toContain('Admin Workspace');
    expect(html).toContain('System Diagnostics');
    expect(html).toContain('Sign Out');
    expect(html).toContain('h-screen overflow-hidden');
    expect(html).toContain('min-h-0 flex-1 space-y-1.5 overflow-y-auto');
    expect(html).toContain('min-h-0 flex-1 overflow-y-auto overflow-x-hidden');
    expect(html).toContain('surface-dark-panel');
    expect(html).toContain('bg-[#111827]');
    expect(html).toContain('text-[#E2E8F0]');
    expect(html).toContain('bg-[#4F46E5]');
    expect(html).toContain('border-[#334155]');
    expect(html).toContain('text-white');
    expect(html).toContain('text-[#CBD5E1]');

    mockUseAuth.mockReturnValue({
      user: {
        id: 'staff-1',
        fullName: 'Audit Associate',
        email: 'staff@firm.example',
        role: 'STAFF',
        status: 'ACTIVE',
      },
      logout: vi.fn(),
    });

    const staffHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/staff']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(staffHtml).toContain('CA Nexus');
    expect(staffHtml).toContain('One Platform. Connected Practice');
    expect(staffHtml).toContain('Staff Operations Workspace');
    expect(staffHtml).toContain('data-testid="topbar-user-profile"');
    expect(staffHtml).toContain('>AA<');
    expect(staffHtml).not.toContain('Digital Document &amp; Filing Tracking System');
    expect(staffHtml).toContain('surface-dark-panel');
    expect(staffHtml).toContain('bg-[#111827]');
    expect(staffHtml).not.toContain('CA Practice Hub');
    expect(staffHtml).not.toContain('Compliance Operations');

    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    expect(indexHtml).toContain('<title>CA Nexus — Digital Document &amp; Filing Tracking System</title>');
  });

  it('renders UnauthorizedPage with asChild Link safely', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'STAFF' },
    });

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <UnauthorizedPage />
      </MemoryRouter>
    );

    expect(html).toContain('Access Restricted');
    expect(html).toContain('href="/staff"');
    expect(html).toContain('Return to Workspace');
  });

  it('ErrorBoundary renders children normally and exposes fallback state cleanly', () => {
    const okHtml = renderToStaticMarkup(
      <ErrorBoundary>
        <div>Healthy Child</div>
      </ErrorBoundary>
    );
    expect(okHtml).toContain('Healthy Child');

    const derived = ErrorBoundary.getDerivedStateFromError(new Error('boom'));
    expect(derived).toEqual({ hasError: true });
  });
});
