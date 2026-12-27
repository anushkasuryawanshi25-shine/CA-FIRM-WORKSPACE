import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';

const mockUseAuth = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

import { ClientEnrolledServicesSection } from '../src/features/clientServices/ClientEnrolledServicesSection.jsx';
import { ServiceEnrollmentsPage } from '../src/features/clientServices/ServiceEnrollmentsPage.jsx';
import { ClientPortalServicesPage } from '../src/features/clientServices/ClientPortalServicesPage.jsx';
import {
  enrollmentFormSchema,
  formatRecurrenceSchedule,
  formatUtcDateDDMMMYYYY,
} from '../src/features/clientServices/enrollmentConstants.js';
import { ClientShell } from '../src/layouts/ClientShell.jsx';
import { ClientPortalHomePage } from '../src/features/clients/ClientPortalHomePage.jsx';
import { getSafeRedirectPath } from '../src/lib/redirects.js';

function renderWithQueryClient(element, { initialEntries = ['/'], queryData = [] } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  for (const [key, value] of queryData) {
    queryClient.setQueryData(key, value);
  }
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>{element}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 3B Batch 2 — Client-Service Enrollment Frontend Regression Tests', () => {
  it('validates dates, offsets, and safe CLIENT portal redirects', () => {
    expect(formatUtcDateDDMMMYYYY('2026-12-01T00:00:00.000Z')).toBe('01 Dec 2026');

    expect(
      enrollmentFormSchema.safeParse({
        serviceId: '11111111-1111-4111-8111-111111111101',
        startDate: '2026-12-10',
        endDate: '2026-12-01',
      }).success
    ).toBe(false);

    expect(
      enrollmentFormSchema.safeParse({
        serviceId: '11111111-1111-4111-8111-111111111101',
        startDate: '2026-12-01',
        enableRecurrence: true,
        frequency: 'MONTHLY',
        generationDayOfMonth: 1,
        internalDueDayOffset: 25,
        statutoryDueDayOffset: 20,
      }).success
    ).toBe(false);

    expect(getSafeRedirectPath('/client/services', 'CLIENT')).toBe('/client/services');
    expect(getSafeRedirectPath('/admin/clients', 'CLIENT')).toBe('/client');
    expect(getSafeRedirectPath('/client/services', 'STAFF')).toBe('/staff');
  });

  it('wires /client/services cleanly into ClientShell and ClientPortalHomePage', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'client-1', fullName: 'Client User', email: 'client@corp.test', role: 'CLIENT', status: 'ACTIVE' },
      logout: vi.fn(),
    });

    const shellHtml = renderWithQueryClient(<ClientShell />, { initialEntries: ['/client/services'] });
    expect(shellHtml).toContain('href="/client/services"');
    expect(shellHtml).toContain('Client Compliance Portal');
    expect(shellHtml).toContain('Enrolled Services');

    const homeHtml = renderWithQueryClient(<ClientPortalHomePage />);
    expect(homeHtml).toContain('Welcome back, Client User');
    expect(homeHtml).not.toContain('href="/client/services"');
    expect(homeHtml).not.toContain('href="/client/profile"');
    expect(homeHtml).not.toContain('href="/client/filings"');
    expect(homeHtml).not.toContain('href="/change-password"');
  });

  it('renders ClientEnrolledServicesSection with effective eligibility badges, Admin mutations, and Staff read-only mode', () => {
    const client = { id: 'cli-1', legalName: 'Apex Precision LLP', status: 'ACTIVE' };
    const seededPayload = {
      enrollments: [
        {
          id: 'enr-1',
          serviceId: 'svc-1',
          checklistTemplateId: 'tpl-1',
          status: 'ACTIVE',
          isActive: true,
          isCurrentlyOperational: false,
          effectiveState: 'SCHEDULED',
          effectiveNote: 'Effective start date is in the future',
          startDate: '2027-02-01T00:00:00.000Z',
          endDate: null,
          service: { code: 'GSTR_3B', name: 'GSTR-3B Monthly', defaultFrequency: 'MONTHLY', isActive: true },
          checklistTemplate: { id: 'tpl-1', name: 'GSTR-3B Standard', isActive: true },
          recurrenceRule: { frequency: 'MONTHLY', isActive: true },
        },
        {
          id: 'enr-2',
          serviceId: 'svc-2',
          checklistTemplateId: null,
          status: 'DISCONTINUED',
          isActive: false,
          isCurrentlyOperational: false,
          effectiveState: 'DISCONTINUED',
          startDate: '2026-01-01T00:00:00.000Z',
          endDate: '2026-10-31T00:00:00.000Z',
          service: { code: 'GST_REG', name: 'GST Registration', defaultFrequency: 'ONE_TIME', isActive: true },
          checklistTemplate: null,
          recurrenceRule: null,
        },
      ],
      counts: { total: 2, active: 1, paused: 0, discontinued: 1 },
      pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
    };

    const queryKey = [
      'client-enrollments',
      'cli-1',
      { page: 1, search: '', status: 'ALL', frequency: 'ALL', sortBy: 'createdAt', sortOrder: 'desc' },
    ];

    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const adminHtml = renderWithQueryClient(
      <ClientEnrolledServicesSection client={client} isAdmin basePath="/admin" />,
      { queryData: [[queryKey, seededPayload]] }
    );
    expect(adminHtml).toContain('Enrolled Services (2)');
    expect(adminHtml).toContain('Enroll Service');
    expect(adminHtml).toContain('GSTR_3B');
    expect(adminHtml).toContain('>Scheduled<');
    expect(adminHtml).toContain('GSTR-3B Standard');
    expect(adminHtml).toContain('Pause');
    expect(adminHtml).toContain('Reactivate');
    expect(adminHtml).toContain('One-Time (Non-recurring)');

    const staffHtml = renderWithQueryClient(
      <ClientEnrolledServicesSection client={client} isAdmin={false} basePath="/staff" />,
      { queryData: [[queryKey, seededPayload]] }
    );
    expect(staffHtml).toContain('GSTR_3B');
    expect(staffHtml).not.toContain('Enroll Service');
    expect(staffHtml).not.toContain('>Pause<');
    expect(staffHtml).not.toContain('>Reactivate<');
  });

  it('renders ServiceEnrollmentsPage and redacted ClientPortalServicesPage cleanly', () => {
    const svcId = 'svc-1';
    const serviceEnrollPayload = {
      service: { id: svcId, code: 'GSTR_3B', name: 'GSTR-3B Monthly', category: 'GST', defaultFrequency: 'MONTHLY', isActive: true },
      enrollments: [
        {
          id: 'enr-1',
          status: 'ACTIVE',
          effectiveState: 'EXPIRED',
          startDate: '2026-01-01T00:00:00.000Z',
          endDate: '2026-06-30T00:00:00.000Z',
          client: { id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP' },
          service: { defaultFrequency: 'MONTHLY' },
          checklistTemplate: { id: 'tpl-1', name: 'Standard GST Pack' },
          recurrenceRule: { frequency: 'MONTHLY', isActive: true },
        },
      ],
      counts: { total: 1, active: 1, paused: 0, discontinued: 0 },
      pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
    };

    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Audit Staff', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const svcPageHtml = renderWithQueryClient(
      <Routes>
        <Route path="/staff/services/:serviceId/enrollments" element={<ServiceEnrollmentsPage />} />
      </Routes>,
      {
        initialEntries: [`/staff/services/${svcId}/enrollments`],
        queryData: [
          [
            [
              'service-enrollments',
              svcId,
              { role: 'STAFF', page: 1, search: '', status: 'ALL', frequency: 'ALL', sortBy: 'clientName', sortOrder: 'asc' },
            ],
            serviceEnrollPayload,
          ],
        ],
      }
    );
    expect(svcPageHtml).toContain('GSTR-3B Monthly — Enrolled Clients');
    expect(svcPageHtml).toContain('Apex Precision LLP');
    expect(svcPageHtml).toContain('>Expired<');
    expect(svcPageHtml).not.toContain('>Discontinue<');

    mockUseAuth.mockReturnValue({
      user: { id: 'client-1', fullName: 'Client User', role: 'CLIENT', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const portalHtml = renderWithQueryClient(<ClientPortalServicesPage />, {
      queryData: [
        [['client-portal-linked-entities'], { clients: [{ id: 'cli-1', clientCode: 'CLI-1', legalName: 'Apex Precision LLP' }] }],
      ],
    });
    expect(portalHtml).toContain('Enrolled Services');
    expect(portalHtml).toContain('Search my enrolled services');
    expect(portalHtml).not.toContain('Checklist Template');
    expect(portalHtml).not.toContain('Internal Notes');
    expect(formatRecurrenceSchedule({ recurrence: { frequency: 'QUARTERLY', isActive: true } })).toBe(
      'Quarterly (Recurring On)'
    );
  });
});
