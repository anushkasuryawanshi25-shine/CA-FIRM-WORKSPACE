import React from 'react';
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
import { UnauthorizedPage } from '../src/features/auth/UnauthorizedPage.jsx';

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
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin']}>
          <WorkspaceHomePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(html).toContain('Administrator / CA Workspace');
    expect(html).toContain('CA Managing Partner');
    expect(html).toContain('partner@firm.example');
    expect(html).toContain('href="/change-password"');
    expect(html).toContain('href="/system/diagnostics"');
    expect(html).toContain('Revoke All Sessions');
  });

  it('renders WorkspaceShell with ADMIN navigation and Sign Out control', () => {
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

    expect(html).toContain('CA Practice Hub');
    expect(html).toContain('Admin Workspace');
    expect(html).toContain('System Diagnostics');
    expect(html).toContain('Sign Out');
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
