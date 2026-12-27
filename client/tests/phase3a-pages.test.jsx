import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';

const mockUseAuth = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

import { ClientsManagementPage } from '../src/features/clients/ClientsManagementPage.jsx';
import { StaffManagementPage } from '../src/features/staff/StaffManagementPage.jsx';
import { StaffClientsPage } from '../src/features/clients/StaffClientsPage.jsx';
import { ClientPortalHomePage } from '../src/features/clients/ClientPortalHomePage.jsx';
import { ClientPortalProfilePage } from '../src/features/clients/ClientPortalProfilePage.jsx';
import { formatDateDDMMMYYYY } from '../src/features/clients/clientConstants.js';
import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { ClientShell } from '../src/layouts/ClientShell.jsx';
import { getSafeRedirectPath } from '../src/lib/redirects.js';

function renderWithQuery(element) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 3A Frontend Pages, Shells & Redirects Regression Tests', () => {
  it('enforces strict role-scoped navigation links in WorkspaceShell and ClientShell', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', email: 'partner@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const adminHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/admin/clients']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(adminHtml).toContain('href="/admin/clients"');
    expect(adminHtml).toContain('href="/admin/staff"');
    expect(adminHtml).toContain('href="/admin/users"');

    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Audit Staff', email: 'staff@firm.test', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const staffHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/staff/clients']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(staffHtml).toContain('href="/staff/clients"');
    expect(staffHtml).not.toContain('href="/admin/clients"');
    expect(staffHtml).not.toContain('href="/admin/staff"');

    mockUseAuth.mockReturnValue({
      user: { id: 'client-1', fullName: 'Client User', email: 'client@corp.test', role: 'CLIENT', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const clientHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/client/profile']}>
        <ClientShell />
      </MemoryRouter>
    );
    expect(clientHtml).toContain('href="/client"');
    expect(clientHtml).toContain('Client Workspace');
    expect(clientHtml).toContain('href="/client/profile"');
    expect(clientHtml).toContain('My Organization');
    expect(clientHtml).not.toContain('Staff Directory');
    expect(clientHtml).not.toContain('User Management');
    expect(clientHtml).not.toContain('System Diagnostics');
    expect(clientHtml).not.toContain('href="/admin/tasks"');
    expect(clientHtml).not.toContain('href="/staff/tasks"');
  });

  it('validates Phase 3A redirect paths with strict per-role allowlisting', () => {
    expect(getSafeRedirectPath('/admin/clients', 'ADMIN')).toBe('/admin/clients');
    expect(getSafeRedirectPath('/admin/staff', 'ADMIN')).toBe('/admin/staff');
    expect(getSafeRedirectPath('/admin/clients', 'STAFF')).toBe('/staff');
    expect(getSafeRedirectPath('/staff/clients', 'STAFF')).toBe('/staff/clients');
    expect(getSafeRedirectPath('/client/profile', 'CLIENT')).toBe('/client/profile');
    expect(getSafeRedirectPath('//evil.example.com', 'ADMIN')).toBe('/admin');
  });

  it('renders ClientsManagementPage, StaffManagementPage, and StaffClientsPage cleanly in initial loading state', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', email: 'partner@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });

    const clientsHtml = renderWithQuery(<ClientsManagementPage />);
    expect(clientsHtml).toContain('Client Directory');
    expect(clientsHtml).toContain('New Client');
    expect(clientsHtml).toContain('All Clients');

    const staffHtml = renderWithQuery(<StaffManagementPage />);
    expect(staffHtml).toContain('Staff Directory');
    expect(staffHtml).toContain('Provision Staff in Users');

    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Staff Member', email: 'staff@firm.test', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const myClientsHtml = renderWithQuery(<StaffClientsPage />);
    expect(myClientsHtml).toContain('My Assigned Clients');
  });

  it('renders ClientPortalHomePage and ClientPortalProfilePage cleanly without Admin controls', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'client-1', fullName: 'Client Owner', email: 'owner@client.test', role: 'CLIENT', status: 'ACTIVE' },
      logout: vi.fn(),
    });

    const homeHtml = renderWithQuery(<ClientPortalHomePage />);
    expect(homeHtml).toContain('Welcome back, Client Owner');
    expect(homeHtml).toContain('Linked Client Organization(s)');
    expect(homeHtml).not.toContain('Manage Users');

    const profileHtml = renderWithQuery(<ClientPortalProfilePage />);
    expect(profileHtml).toContain('My Organization Profile');
    expect(profileHtml).toContain('CA Nexus');
    expect(profileHtml).not.toContain('CA Practice Hub');
  });

  it('formats onboardingDate as DD MMM YYYY without timezone shifts and renders Onboarding Date column in ClientsManagementPage', () => {
    expect(formatDateDDMMMYYYY('2026-04-01')).toBe('01 Apr 2026');
    expect(formatDateDDMMMYYYY('2026-01-01T00:00:00.000Z')).toBe('01 Jan 2026');
    expect(formatDateDDMMMYYYY('2026-12-31')).toBe('31 Dec 2026');
    expect(formatDateDDMMMYYYY(null)).toBe('Not set');
    expect(formatDateDDMMMYYYY('')).toBe('Not set');

    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', email: 'partner@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(
      ['clients', { page: 1, search: '', entityType: 'ALL', status: 'ALL', sortBy: 'createdAt', sortOrder: 'desc' }],
      {
        clients: [
          {
            id: 'c-1',
            clientCode: 'CLI-001',
            legalName: 'Apex Precision Pvt Ltd',
            tradeName: null,
            entityType: 'PRIVATE_LIMITED',
            pan: 'AABCA1234F',
            gstin: null,
            contactPerson: 'Neha Kulkarni',
            primaryEmail: 'accounts@apex.test',
            primaryPhone: null,
            onboardingDate: '2026-04-01',
            status: 'ACTIVE',
            activeAssignmentsCount: 1,
            activePortalUsersCount: 1,
          },
          {
            id: 'c-2',
            clientCode: 'CLI-002',
            legalName: 'Asha Individual',
            tradeName: null,
            entityType: 'INDIVIDUAL',
            pan: null,
            gstin: null,
            contactPerson: null,
            primaryEmail: null,
            primaryPhone: null,
            onboardingDate: null,
            status: 'ONBOARDING',
            activeAssignmentsCount: 0,
            activePortalUsersCount: 0,
          },
        ],
        counts: { total: 2, ACTIVE: 1, ONBOARDING: 1, INACTIVE: 0 },
        pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
      }
    );

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ClientsManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(html).toContain('Onboarding Date (Newest First)');
    expect(html).toContain('Onboarding Date (Oldest First)');
    expect(html).toContain('>Onboarding Date<');
    expect(html).toContain('01 Apr 2026');
    expect(html).toContain('Not set');
  });
});
