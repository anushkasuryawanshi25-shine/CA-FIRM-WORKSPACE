import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';

const mockUseAuth = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

import { ServicesAndChecklistsPage } from '../src/features/services/ServicesAndChecklistsPage.jsx';
import { ChecklistDetailsPage } from '../src/features/services/ChecklistDetailsPage.jsx';
import { validateAcceptedFormatsString } from '../src/features/services/serviceConstants.js';
import {
  SEARCH_DEBOUNCE_MS,
  catalogFilterReducer,
  createInitialCatalogFilters,
  hasActiveCatalogFilters,
} from '../src/features/services/useCatalogFilters.js';
import { WorkspaceShell } from '../src/layouts/WorkspaceShell.jsx';
import { WorkspaceHomePage } from '../src/features/workspace/WorkspaceHomePage.jsx';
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

describe('Phase 3B Batch 1 Frontend Regression Tests', () => {
  it('renders Services & Checklists navigation and allowlisted redirects by role', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', email: 'partner@firm.test', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
      logoutAll: vi.fn(),
    });
    const adminShell = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/admin/services']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(adminShell).toContain('href="/admin/services"');
    expect(adminShell).toContain('Administrator / CA Workspace');
    expect(adminShell).toContain('Services &amp; Checklists');

    const adminHome = renderWithQueryClient(<WorkspaceHomePage />);
    expect(adminHome).toContain('Welcome back, Partner Admin');
    expect(adminHome).not.toContain('href="/admin/services"');

    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Audit Staff', email: 'staff@firm.test', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
      logoutAll: vi.fn(),
    });
    const staffShell = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/staff/services']}>
        <WorkspaceShell />
      </MemoryRouter>
    );
    expect(staffShell).toContain('href="/staff/services"');
    expect(staffShell).not.toContain('href="/admin/services"');

    expect(getSafeRedirectPath('/admin/services', 'ADMIN')).toBe('/admin/services');
    expect(getSafeRedirectPath('/staff/services', 'STAFF')).toBe('/staff/services');
    expect(getSafeRedirectPath('/admin/services', 'STAFF')).toBe('/staff');
    expect(getSafeRedirectPath('/staff/services', 'CLIENT')).toBe('/client');
  });

  it('validates accepted file extension whitelists consistently in serviceConstants', () => {
    expect(validateAcceptedFormatsString(' .PDF, jpg, pdf ')).toEqual({
      ok: true,
      value: 'pdf,jpg',
    });
    expect(validateAcceptedFormatsString('pdf,exe').ok).toBe(false);
    expect(validateAcceptedFormatsString('svg').ok).toBe(false);
    expect(validateAcceptedFormatsString('').ok).toBe(false);
  });

  it('synchronizes search clearing, category switching, combined filters, pagination, and full reset cleanly', () => {
    expect(SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(300);
    expect(SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(400);

    let state = createInitialCatalogFilters(
      { category: 'ALL', defaultFrequency: 'ALL', isActive: 'ALL' },
      'code:asc'
    );
    expect(hasActiveCatalogFilters(state)).toBe(false);

    // Navigate to page 2 before searching
    state = catalogFilterReducer(state, { type: 'PAGE_CHANGED', page: 2 });
    expect(state.page).toBe(2);

    // User types "ITR" and submits immediate search -> resets page to 1
    state = catalogFilterReducer(state, { type: 'INPUT_CHANGED', value: 'ITR' });
    state = catalogFilterReducer(state, { type: 'SUBMIT_SEARCH' });
    expect(state.appliedSearch).toBe('ITR');
    expect(state.page).toBe(1);
    expect(hasActiveCatalogFilters(state)).toBe(true);

    // User clears search input via backspace, then selects GST BEFORE debounce fires -> appliedSearch becomes '' immediately
    state = catalogFilterReducer(state, { type: 'INPUT_CHANGED', value: '' });
    state = catalogFilterReducer(state, { type: 'FILTER_CHANGED', key: 'category', value: 'GST' });
    expect(state.searchInput).toBe('');
    expect(state.appliedSearch).toBe('');
    expect(state.filters.category).toBe('GST');
    expect(state.page).toBe(1);

    // Clearing search via debounce commit automatically restores empty appliedSearch
    state = catalogFilterReducer(state, { type: 'INPUT_CHANGED', value: '  GSTR  ' });
    state = catalogFilterReducer(state, { type: 'DEBOUNCE_COMMIT' });
    expect(state.appliedSearch).toBe('GSTR');
    state = catalogFilterReducer(state, { type: 'INPUT_CHANGED', value: '' });
    state = catalogFilterReducer(state, { type: 'DEBOUNCE_COMMIT' });
    expect(state.appliedSearch).toBe('');

    // Combined filters + pagination reset + CLEAR_SEARCH + RESET_FILTERS
    state = catalogFilterReducer(state, { type: 'INPUT_CHANGED', value: 'Audit' });
    state = catalogFilterReducer(state, { type: 'DEBOUNCE_COMMIT' });
    state = catalogFilterReducer(state, { type: 'FILTER_CHANGED', key: 'defaultFrequency', value: 'ANNUAL' });
    state = catalogFilterReducer(state, { type: 'PAGE_CHANGED', page: 3 });
    expect(state.page).toBe(3);

    state = catalogFilterReducer(state, { type: 'SORT_CHANGED', value: 'name:asc' });
    expect(state.page).toBe(1);
    expect(state.appliedSearch).toBe('Audit');
    expect(state.filters.category).toBe('GST');
    expect(state.filters.defaultFrequency).toBe('ANNUAL');

    state = catalogFilterReducer(state, { type: 'CLEAR_SEARCH' });
    expect(state.searchInput).toBe('');
    expect(state.appliedSearch).toBe('');
    expect(state.filters.category).toBe('GST');

    state = catalogFilterReducer(state, { type: 'RESET_FILTERS' });
    expect(state.searchInput).toBe('');
    expect(state.appliedSearch).toBe('');
    expect(state.filters).toEqual({ category: 'ALL', defaultFrequency: 'ALL', isActive: 'ALL' });
    expect(state.sort).toBe('code:asc');
    expect(state.page).toBe(1);
    expect(hasActiveCatalogFilters(state)).toBe(false);
  });

  it('prevents stale slow search responses from overriding newer filter results via QueryClient & AbortSignal', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    let slowItrAborted = false;
    let resolveSlowItr;
    const slowItrPromise = new Promise((resolve) => {
      resolveSlowItr = resolve;
    });

    const itrKey = ['services', { search: 'ITR', category: 'ALL' }];
    const gstKey = ['services', { search: '', category: 'GST' }];

    const itrFetch = queryClient.fetchQuery({
      queryKey: itrKey,
      queryFn: ({ signal }) => {
        signal.addEventListener('abort', () => {
          slowItrAborted = true;
        });
        return slowItrPromise;
      },
    });

    // Cancel stale in-flight ITR query when newer GST filter query starts
    await queryClient.cancelQueries({ queryKey: itrKey });
    expect(slowItrAborted).toBe(true);

    const gstPayload = { services: [{ id: 'gst-1', code: 'GSTR_3B' }] };
    const gstResult = await queryClient.fetchQuery({
      queryKey: gstKey,
      queryFn: async () => gstPayload,
    });
    expect(gstResult).toEqual(gstPayload);

    // Even if the older slow ITR promise settles afterward, the GST cache remains authoritative and isolated
    resolveSlowItr({ services: [{ id: 'itr-1', code: 'ITR_1' }] });
    await itrFetch.catch(() => {});
    expect(queryClient.getQueryData(gstKey)).toEqual(gstPayload);
  });

  it('renders readable Category, Acknowledgement, and Status badges on Service Catalog & Checklist Templates', () => {
    const seededServicesPayload = {
      services: [
        {
          id: 'svc-1',
          code: 'GSTR_3B',
          name: 'GSTR-3B Monthly',
          category: 'GST',
          defaultFrequency: 'MONTHLY',
          requiresReceiptFile: true,
          isActive: true,
          checklistTemplatesCount: 1,
        },
        {
          id: 'svc-2',
          code: 'ADVISORY',
          name: 'Tax Consultation',
          category: 'INCOME_TAX',
          defaultFrequency: 'ONE_TIME',
          requiresReceiptFile: false,
          isActive: false,
          checklistTemplatesCount: 0,
        },
      ],
      counts: { total: 2, active: 1, inactive: 1 },
      pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
    };

    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const adminHtml = renderWithQueryClient(<ServicesAndChecklistsPage />, {
      initialEntries: ['/admin/services'],
      queryData: [
        [
          [
            'services',
            {
              role: 'ADMIN',
              page: 1,
              search: '',
              category: 'ALL',
              defaultFrequency: 'ALL',
              isActive: 'ALL',
              sortBy: 'code',
              sortOrder: 'asc',
            },
          ],
          seededServicesPayload,
        ],
      ],
    });
    expect(adminHtml).toContain('Services &amp; Checklists');
    expect(adminHtml).toContain('New Service');
    expect(adminHtml).toContain('Clear Filters');
    expect(adminHtml).toContain('GSTR_3B');
    // Badge text and non-grey variant classes
    expect(adminHtml).toContain('>GST<');
    expect(adminHtml).toContain('>Income Tax<');
    expect(adminHtml).toContain('>Required<');
    expect(adminHtml).toContain('>Not Required<');
    expect(adminHtml).toContain('Active</span>');
    expect(adminHtml).toContain('Inactive</span>');
    expect(adminHtml).toContain('bg-indigo-50');
    expect(adminHtml).toContain('bg-teal-light/80');
    expect(adminHtml).toContain('bg-success-soft');

    // Checklist Templates tab badge rendering
    const seededChecklistsPayload = {
      templates: [
        {
          id: 'tpl-1',
          name: 'GSTR-3B Standard',
          serviceId: 'svc-1',
          service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', isActive: true },
          isDefaultForService: true,
          isActive: true,
          itemsCount: 3,
        },
        {
          id: 'tpl-2',
          name: 'Generic KYC',
          serviceId: null,
          service: null,
          isDefaultForService: false,
          isActive: false,
          itemsCount: 1,
        },
      ],
      counts: { total: 2, active: 1, inactive: 1 },
      pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
    };
    const checklistTabHtml = renderWithQueryClient(<ServicesAndChecklistsPage />, {
      initialEntries: ['/admin/services?tab=checklists'],
      queryData: [
        [
          [
            'checklists',
            {
              role: 'ADMIN',
              page: 1,
              search: '',
              serviceId: '',
              isDefaultForService: 'ALL',
              isActive: 'ALL',
              sortBy: 'name',
              sortOrder: 'asc',
            },
          ],
          seededChecklistsPayload,
        ],
      ],
    });
    expect(checklistTabHtml).toContain('>Generic / Standalone<');
    expect(checklistTabHtml).toContain('>Default<');
    expect(checklistTabHtml).toContain('Active</span>');
    expect(checklistTabHtml).toContain('Inactive</span>');

    // Staff view stays read-only and preserves badge text
    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Audit Staff', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const staffHtml = renderWithQueryClient(<ServicesAndChecklistsPage />, {
      initialEntries: ['/staff/services'],
      queryData: [
        [
          [
            'services',
            {
              role: 'STAFF',
              page: 1,
              search: '',
              category: 'ALL',
              defaultFrequency: 'ALL',
              isActive: 'true',
              sortBy: 'code',
              sortOrder: 'asc',
            },
          ],
          seededServicesPayload,
        ],
      ],
    });
    expect(staffHtml).toContain('GSTR_3B');
    expect(staffHtml).toContain('>GST<');
    expect(staffHtml).toContain('>Required<');
    expect(staffHtml).not.toContain('New Service');
    expect(staffHtml).not.toContain('Deactivate');
    expect(staffHtml).not.toContain('All Statuses');
  });

  it('renders ChecklistDetailsPage with readable Status/Default/Mandatory badges and role controls', () => {
    const tplId = 'tpl-1';
    const seededTemplate = {
      id: tplId,
      name: 'GSTR-3B Standard Pack',
      description: 'Monthly GST filings',
      isActive: true,
      isDefaultForService: true,
      service: { id: 'svc-1', code: 'GSTR_3B', name: 'GSTR-3B Monthly', isActive: true },
      createdBy: { id: 'admin-1', fullName: 'Partner Admin' },
      items: [
        {
          id: 'item-1',
          title: 'Sales Register',
          description: 'Excel export',
          acceptedFormats: 'xlsx,csv',
          isMandatory: true,
          sortOrder: 1,
        },
        {
          id: 'item-2',
          title: 'Optional Notes',
          description: null,
          acceptedFormats: 'pdf',
          isMandatory: false,
          sortOrder: 2,
        },
      ],
    };

    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const adminDetailHtml = renderWithQueryClient(
      <Routes>
        <Route path="/admin/checklists/:id" element={<ChecklistDetailsPage />} />
      </Routes>,
      {
        initialEntries: [`/admin/checklists/${tplId}`],
        queryData: [[['checklist-template', tplId], seededTemplate]],
      }
    );
    expect(adminDetailHtml).toContain('GSTR-3B Standard Pack');
    expect(adminDetailHtml).toContain('Sales Register');
    expect(adminDetailHtml).toContain('Active</span>');
    expect(adminDetailHtml).toContain('>Default for Service<');
    expect(adminDetailHtml).toContain('>Mandatory<');
    expect(adminDetailHtml).toContain('>Optional<');
    expect(adminDetailHtml).toContain('Move Sales Register up');
    expect(adminDetailHtml).toContain('Add Item');
    expect(adminDetailHtml).toContain('Edit Template');

    mockUseAuth.mockReturnValue({
      user: { id: 'staff-1', fullName: 'Audit Staff', role: 'STAFF', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const staffDetailHtml = renderWithQueryClient(
      <Routes>
        <Route path="/staff/checklists/:id" element={<ChecklistDetailsPage />} />
      </Routes>,
      {
        initialEntries: [`/staff/checklists/${tplId}`],
        queryData: [[['checklist-template', tplId], seededTemplate]],
      }
    );
    expect(staffDetailHtml).toContain('GSTR-3B Standard Pack');
    expect(staffDetailHtml).toContain('Sales Register');
    expect(staffDetailHtml).toContain('>Mandatory<');
    expect(staffDetailHtml).toContain('href="/staff/services?tab=checklists"');
    expect(staffDetailHtml).not.toContain('Move Sales Register up');
    expect(staffDetailHtml).not.toContain('Add Item');
    expect(staffDetailHtml).not.toContain('Edit Template');
  });
});
