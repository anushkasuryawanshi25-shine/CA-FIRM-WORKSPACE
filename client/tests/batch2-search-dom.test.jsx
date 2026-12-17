import { dom } from './setupJsdom.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseAuth = vi.fn();
const mockFetchServiceEnrollments = vi.fn();
const mockFetchClientEnrollments = vi.fn();
const mockFetchClients = vi.fn();
const mockFetchServices = vi.fn();
const mockFetchChecklists = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/clientServices.api', () => ({
  fetchServiceEnrollmentsRequest: (...args) => mockFetchServiceEnrollments(...args),
  fetchClientEnrollmentsRequest: (...args) => mockFetchClientEnrollments(...args),
  createClientEnrollmentRequest: vi.fn(),
  updateClientServiceRequest: vi.fn(),
  updateClientServiceStatusRequest: vi.fn(),
}));

vi.mock('@/api/clients.api', () => ({
  fetchClientsRequest: (...args) => mockFetchClients(...args),
}));

vi.mock('@/api/services.api', () => ({
  fetchServicesRequest: (...args) => mockFetchServices(...args),
  fetchAllActiveServicesRequest: vi.fn(),
}));

vi.mock('@/api/checklists.api', () => ({
  fetchChecklistsRequest: (...args) => mockFetchChecklists(...args),
}));

import { ServiceEnrollmentsPage } from '../src/features/clientServices/ServiceEnrollmentsPage.jsx';
import { ClientEnrolledServicesSection } from '../src/features/clientServices/ClientEnrolledServicesSection.jsx';
import { ClientPortalServicesPage } from '../src/features/clientServices/ClientPortalServicesPage.jsx';
import { ClientServiceFormDialog } from '../src/features/clientServices/ClientServiceFormDialog.jsx';
import { SEARCH_DEBOUNCE_MS } from '../src/features/services/useCatalogFilters.js';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setNativeValue(element, value) {
  const proto =
    element instanceof dom.window.HTMLSelectElement
      ? dom.window.HTMLSelectElement.prototype
      : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter.call(element, value);
}

async function flushUi(ms = 20) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await act(async () => {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(5);
    await Promise.resolve();
  });
}

async function typeIntoInput(input, text, { perKeyMs = 40 } = {}) {
  for (const ch of text) {
    await act(async () => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      const nextValue = input.value.slice(0, start) + ch + input.value.slice(end);
      setNativeValue(input, nextValue);
      input.setSelectionRange(start + 1, start + 1);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      if (perKeyMs > 0) {
        await vi.advanceTimersByTimeAsync(perKeyMs);
      }
    });
  }
}

async function backspaceInput(input, count = 1, { perKeyMs = 40 } = {}) {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      let nextValue = input.value;
      let nextCaret = start;
      if (start !== end) {
        nextValue = input.value.slice(0, start) + input.value.slice(end);
      } else if (start > 0) {
        nextValue = input.value.slice(0, start - 1) + input.value.slice(start);
        nextCaret = start - 1;
      }
      setNativeValue(input, nextValue);
      input.setSelectionRange(nextCaret, nextCaret);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      if (perKeyMs > 0) {
        await vi.advanceTimersByTimeAsync(perKeyMs);
      }
    });
  }
}

async function pasteIntoInput(input, value) {
  await act(async () => {
    setNativeValue(input, value);
    input.setSelectionRange(value.length, value.length);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}

async function changeSelect(select, value) {
  await act(async () => {
    setNativeValue(select, value);
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
}

const SERVICE_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';

const BASE_SERVICE = {
  id: SERVICE_ID,
  code: 'ITR_FILING',
  name: 'Income Tax Return Filing',
  category: 'INCOME_TAX',
  defaultFrequency: 'ANNUAL',
  requiresReceiptFile: true,
  isActive: true,
};

const ALL_SERVICE_ENROLLMENTS = [
  {
    id: 'enr-1',
    status: 'ACTIVE',
    effectiveState: 'OPERATIONAL',
    startDate: '2026-04-01T00:00:00.000Z',
    endDate: null,
    client: { id: CLIENT_ID, clientCode: 'CLI-001', legalName: 'Rahul Verma' },
    service: { id: SERVICE_ID, code: 'ITR_FILING', name: 'Income Tax Return Filing', defaultFrequency: 'ANNUAL', isActive: true },
    checklistTemplate: { id: 'tpl-1', name: 'ITR Salaried Checklist', isActive: true },
    recurrenceRule: { frequency: 'ANNUAL', generationDayOfMonth: 1, internalDueDayOffset: 10, statutoryDueDayOffset: 20, isActive: true },
  },
  {
    id: 'enr-2',
    status: 'PAUSED',
    effectiveState: 'PAUSED',
    startDate: '2026-05-01T00:00:00.000Z',
    endDate: null,
    client: { id: 'cli-2', clientCode: 'CLI-002', legalName: 'ITR Advisory Partners LLP' },
    service: { id: SERVICE_ID, code: 'ITR_FILING', name: 'Income Tax Return Filing', defaultFrequency: 'MONTHLY', isActive: true },
    checklistTemplate: { id: 'tpl-2', name: 'Corporate Tax Pack', isActive: true },
    recurrenceRule: { frequency: 'MONTHLY', generationDayOfMonth: 1, internalDueDayOffset: 5, statutoryDueDayOffset: 15, isActive: false },
  },
];

function buildServiceEnrollmentResponse(params = {}) {
  const q = (params.search || '').trim().toLowerCase();
  const filtered = ALL_SERVICE_ENROLLMENTS.filter((item) => {
    if (params.status && params.status !== 'ALL' && item.status !== params.status) return false;
    if (params.frequency && params.frequency !== 'ALL' && item.recurrenceRule?.frequency !== params.frequency) return false;
    if (!q) return true;
    return (
      item.client.legalName.toLowerCase().includes(q) ||
      item.client.clientCode.toLowerCase().includes(q) ||
      item.service.code.toLowerCase().includes(q) ||
      (item.checklistTemplate?.name || '').toLowerCase().includes(q)
    );
  });

  return {
    service: BASE_SERVICE,
    enrollments: filtered,
    counts: { total: ALL_SERVICE_ENROLLMENTS.length, active: 1, paused: 1, discontinued: 0 },
    pagination: { page: params.page || 1, limit: 15, total: filtered.length, totalPages: 2 },
  };
}

describe('Phase 3B Batch 2 — Search Bar DOM & Focus Preservation Regression Tests', () => {
  let container;
  let root;
  let queryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    dom.window.document.body.innerHTML = '';
    container = dom.window.document.createElement('div');
    dom.window.document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', fullName: 'Partner Admin', role: 'ADMIN', status: 'ACTIVE' },
      logout: vi.fn(),
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    queryClient.clear();
    dom.window.document.body.innerHTML = '';
    vi.useRealTimers();
  });

  async function mountServiceEnrollments(role = 'ADMIN') {
    mockUseAuth.mockReturnValue({
      user: { id: `${role.toLowerCase()}-1`, fullName: `${role} User`, role, status: 'ACTIVE' },
      logout: vi.fn(),
    });
    const prefix = role === 'ADMIN' ? '/admin' : '/staff';
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`${prefix}/services/${SERVICE_ID}/enrollments`]}>
            <Routes>
              <Route path={`${prefix}/services/:serviceId/enrollments`} element={<ServiceEnrollmentsPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flushUi(20);
  }

  it('keeps ServiceEnrollmentsPage input mounted and focused when typing "ITR" continuously even as first-char query stays pending', async () => {
    const firstQueryDeferred = createDeferred();
    const calls = [];

    mockFetchServiceEnrollments.mockImplementation(async (serviceId, params, opts) => {
      calls.push({ serviceId, params, signal: opts?.signal });
      if (params.search === 'I') {
        return firstQueryDeferred.promise;
      }
      return buildServiceEnrollmentResponse(params);
    });

    await mountServiceEnrollments('ADMIN');
    expect(calls).toHaveLength(1);
    expect(calls[0].params.search).toBeUndefined();

    const searchInput = container.querySelector('input[aria-label="Search enrolled clients"]');
    expect(searchInput).not.toBeNull();

    // Focus and type 'I', then let debounce fire so 'I' request stays in-flight
    await act(async () => {
      searchInput.focus();
    });
    expect(dom.window.document.activeElement).toBe(searchInput);

    await typeIntoInput(searchInput, 'I', { perKeyMs: 0 });
    await flushUi(SEARCH_DEBOUNCE_MS + 10);

    // Critical regression check: input node must NOT unmount during pending search fetch
    expect(calls.map((c) => c.params.search)).toEqual([undefined, 'I']);
    expect(container.querySelector('input[aria-label="Search enrolled clients"]')).toBe(searchInput);
    expect(dom.window.document.activeElement).toBe(searchInput);
    expect(searchInput.value).toBe('I');
    expect(searchInput.selectionStart).toBe(1);

    // Continue typing 'T' and 'R' smoothly while 'I' request is still pending
    await typeIntoInput(searchInput, 'TR', { perKeyMs: 40 });
    expect(searchInput.value).toBe('ITR');
    expect(searchInput.selectionStart).toBe(3);
    expect(dom.window.document.activeElement).toBe(searchInput);

    // Before debounce completes for 'ITR', only initial + 'I' should have requested
    expect(calls).toHaveLength(2);

    // Finish debounce -> 'ITR' runs cleanly and aborts superseded 'I' signal
    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    expect(calls.map((c) => c.params.search)).toEqual([undefined, 'I', 'ITR']);
    expect(calls[1].signal.aborted).toBe(true);
    expect(container.querySelector('input[aria-label="Search enrolled clients"]')).toBe(searchInput);
    expect(dom.window.document.activeElement).toBe(searchInput);

    // Even if stale 'I' promise settles late, stale results never overwrite 'ITR'
    firstQueryDeferred.resolve({
      ...buildServiceEnrollmentResponse({}),
      enrollments: [
        {
          ...ALL_SERVICE_ENROLLMENTS[0],
          client: { id: 'stale', clientCode: 'STALE', legalName: 'Stale Response Client' },
        },
      ],
    });
    await flushUi(10);

    expect(container.textContent).not.toContain('Stale Response Client');
    expect(container.textContent).toContain('Rahul Verma');
    expect(dom.window.document.activeElement).toBe(searchInput);
  });

  it('handles "Rahul Verma" continuous typing, cursor mid-edit, Backspace, paste, Enter submit, Search button, Clear Filters, nonexistent records, and filters/pagination reset', async () => {
    const calls = [];
    mockFetchServiceEnrollments.mockImplementation(async (_serviceId, params) => {
      calls.push(params);
      return buildServiceEnrollmentResponse(params);
    });

    await mountServiceEnrollments('ADMIN');
    const searchInput = container.querySelector('input[aria-label="Search enrolled clients"]');

    // Advance to page 2 first so we verify search/filter resets page back to 1
    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Next');
    expect(nextBtn).toBeDefined();
    await act(async () => {
      nextBtn.click();
    });
    await flushUi(10);
    expect(calls.at(-1).page).toBe(2);

    // Continuous typing "Rahul Verma" with fast cadence (< 350ms): only ONE API call fires at end
    await act(async () => {
      searchInput.focus();
    });
    const beforeTypingCount = calls.length;
    await typeIntoInput(searchInput, 'Rahul Verma', { perKeyMs: 50 });
    expect(searchInput.value).toBe('Rahul Verma');
    expect(searchInput.selectionStart).toBe('Rahul Verma'.length);
    expect(dom.window.document.activeElement).toBe(searchInput);
    expect(calls).toHaveLength(beforeTypingCount);

    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    expect(calls).toHaveLength(beforeTypingCount + 1);
    expect(calls.at(-1)).toMatchObject({ search: 'Rahul Verma', page: 1 });
    expect(container.textContent).toContain('Rahul Verma');
    expect(container.textContent).not.toContain('ITR Advisory Partners LLP');

    // Test cursor position preservation mid-edit during debounce/re-render (insert " K", then backspace back)
    await act(async () => {
      searchInput.setSelectionRange(5, 5);
    });
    expect(searchInput.selectionStart).toBe(5);
    await typeIntoInput(searchInput, ' K', { perKeyMs: 20 });
    expect(searchInput.value).toBe('Rahul K Verma');
    expect(searchInput.selectionStart).toBe(7);
    expect(dom.window.document.activeElement).toBe(searchInput);

    // Backspace inserted ' K' at cursor -> returns to 'Rahul Verma' with caret at 5
    await backspaceInput(searchInput, 2, { perKeyMs: 20 });
    expect(searchInput.value).toBe('Rahul Verma');
    expect(searchInput.selectionStart).toBe(5);
    expect(dom.window.document.activeElement).toBe(searchInput);

    // Move cursor to end and backspace character-by-character back to empty string -> restores original unfiltered rows
    await act(async () => {
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
    });
    await backspaceInput(searchInput, searchInput.value.length, { perKeyMs: 30 });
    expect(searchInput.value).toBe('');
    expect(dom.window.document.activeElement).toBe(searchInput);
    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    expect(calls.at(-1).search).toBeUndefined();
    expect(container.textContent).toContain('ITR Advisory Partners LLP');

    // Paste term + immediate Search button submit
    await pasteIntoInput(searchInput, 'Corporate Tax');
    expect(searchInput.value).toBe('Corporate Tax');
    const searchBtn = Array.from(container.querySelectorAll('button[type="submit"]')).find((b) =>
      b.textContent.includes('Search')
    );
    await act(async () => {
      searchBtn.click();
    });
    await flushUi(10);
    expect(calls.at(-1)).toMatchObject({ search: 'Corporate Tax', page: 1 });
    expect(container.textContent).toContain('ITR Advisory Partners LLP');
    expect(container.textContent).not.toContain('Rahul Verma');

    // Search nonexistent term + combine with Status & Frequency filters without unmounting toolbar
    await pasteIntoInput(searchInput, 'NO_SUCH_RECORD_XYZ');
    await act(async () => {
      searchInput.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi(10);
    expect(container.textContent).toContain('No enrolled clients found');
    expect(container.querySelector('input[aria-label="Search enrolled clients"]')).toBe(searchInput);

    // Combine with status & frequency
    const statusSelect = container.querySelector('select[aria-label="Filter by enrollment status"]');
    const freqSelect = container.querySelector('select[aria-label="Filter by frequency"]');
    await pasteIntoInput(searchInput, 'ITR');
    await changeSelect(statusSelect, 'PAUSED');
    await changeSelect(freqSelect, 'MONTHLY');
    await flushUi(10);
    expect(calls.at(-1)).toMatchObject({ search: 'ITR', status: 'PAUSED', frequency: 'MONTHLY', page: 1 });
    expect(container.textContent).toContain('ITR Advisory Partners LLP');

    // Clear Filters restores original unfiltered results and clears searchInput
    const clearBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Clear Filters')
    );
    await act(async () => {
      clearBtn.click();
    });
    await flushUi(10);
    expect(searchInput.value).toBe('');
    expect(statusSelect.value).toBe('ALL');
    expect(freqSelect.value).toBe('ALL');
    expect(calls.at(-1)).toMatchObject({ search: undefined, status: 'ALL', frequency: 'ALL', page: 1 });
    expect(container.textContent).toContain('Rahul Verma');
    expect(container.textContent).toContain('ITR Advisory Partners LLP');
  });

  it('keeps Staff ServiceEnrollmentsPage, ClientEnrolledServicesSection, and ClientPortalServicesPage inputs focused during pending fetches & errors', async () => {
    const slowStaffDeferred = createDeferred();
    mockFetchServiceEnrollments.mockImplementation(async (_id, params) => {
      if (params.search === 'Ra') return slowStaffDeferred.promise;
      return buildServiceEnrollmentResponse(params);
    });

    // 1. Staff view of ServiceEnrollmentsPage
    await mountServiceEnrollments('STAFF');
    const staffInput = container.querySelector('input[aria-label="Search enrolled clients"]');
    await act(async () => {
      staffInput.focus();
    });
    await typeIntoInput(staffInput, 'Ra', { perKeyMs: 0 });
    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    expect(container.querySelector('input[aria-label="Search enrolled clients"]')).toBe(staffInput);
    expect(dom.window.document.activeElement).toBe(staffInput);
    await typeIntoInput(staffInput, 'hul', { perKeyMs: 20 });
    expect(staffInput.value).toBe('Rahul');
    expect(dom.window.document.activeElement).toBe(staffInput);
    slowStaffDeferred.resolve(buildServiceEnrollmentResponse({ search: 'Ra' }));
    await flushUi(10);

    // 2. ClientEnrolledServicesSection (keeps toolbar mounted during pending fetch and search error)
    const slowClientEnrDeferred = createDeferred();
    mockFetchClientEnrollments.mockImplementation(async (_cid, params) => {
      if (params.search === 'I') return slowClientEnrDeferred.promise;
      if (params.search === 'ERR') throw new Error('Transient network failure');
      return {
        client: { id: CLIENT_ID, clientCode: 'CLI-001', legalName: 'Rahul Verma', status: 'ACTIVE' },
        enrollments: [ALL_SERVICE_ENROLLMENTS[0]],
        counts: { total: 1, active: 1, paused: 0, discontinued: 0 },
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ClientEnrolledServicesSection
              client={{ id: CLIENT_ID, legalName: 'Rahul Verma', status: 'ACTIVE' }}
              isAdmin
            />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flushUi(20);

    const clientSectionInput = container.querySelector('input[aria-label="Search client enrolled services"]');
    await act(async () => {
      clientSectionInput.focus();
    });
    await typeIntoInput(clientSectionInput, 'I', { perKeyMs: 0 });
    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    await typeIntoInput(clientSectionInput, 'TR', { perKeyMs: 30 });
    expect(clientSectionInput.value).toBe('ITR');
    expect(dom.window.document.activeElement).toBe(clientSectionInput);

    // Triggering a search error renders ErrorState WITHOUT unmounting the search input
    await pasteIntoInput(clientSectionInput, 'ERR');
    await act(async () => {
      clientSectionInput.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi(10);
    expect(container.textContent).toContain('Unable to load enrolled services');
    expect(container.querySelector('input[aria-label="Search client enrolled services"]')).toBe(clientSectionInput);
    slowClientEnrDeferred.resolve({
      enrollments: [],
      counts: { total: 0, active: 0, paused: 0, discontinued: 0 },
      pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
    });

    // 3. ClientPortalServicesPage (CLIENT role)
    mockUseAuth.mockReturnValue({
      user: { id: 'client-user-1', fullName: 'Client Portal User', role: 'CLIENT', status: 'ACTIVE' },
      logout: vi.fn(),
    });
    mockFetchClients.mockResolvedValue({
      clients: [{ id: CLIENT_ID, clientCode: 'CLI-001', legalName: 'Rahul Verma' }],
    });
    mockFetchClientEnrollments.mockResolvedValue({
      client: { id: CLIENT_ID, clientCode: 'CLI-001', legalName: 'Rahul Verma', status: 'ACTIVE' },
      enrollments: [ALL_SERVICE_ENROLLMENTS[0]],
      counts: { total: 1, active: 1, paused: 0, discontinued: 0 },
      pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ClientPortalServicesPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flushUi(30);

    const portalInput = container.querySelector('input[aria-label="Search my enrolled services"]');
    expect(portalInput).not.toBeNull();
    await act(async () => {
      portalInput.focus();
    });
    await typeIntoInput(portalInput, 'ITR', { perKeyMs: 50 });
    expect(portalInput.value).toBe('ITR');
    expect(dom.window.document.activeElement).toBe(portalInput);
    await flushUi(SEARCH_DEBOUNCE_MS + 10);
    expect(container.querySelector('input[aria-label="Search my enrolled services"]')).toBe(portalInput);
    expect(dom.window.document.activeElement).toBe(portalInput);

    // Verify Clear (X) restores focus, and verify Sort + Clear Filters layout separation on ClientPortalServicesPage
    const clearPortalBtn = container.querySelector('button[aria-label="Clear search"]');
    expect(clearPortalBtn).not.toBeNull();
    await act(async () => {
      clearPortalBtn.click();
    });
    await flushUi(10);
    expect(portalInput.value).toBe('');
    expect(dom.window.document.activeElement).toBe(portalInput);

    const portalSortSelect = container.querySelector('select[aria-label="Sort my enrolled services"]');
    const portalClearFiltersBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Clear Filters')
    );
    expect(portalSortSelect).not.toBeNull();
    expect(portalClearFiltersBtn).not.toBeNull();
    // Action row must be a separate flex-wrap sibling outside the dropdown grid (prevents col-span overlap)
    expect(portalClearFiltersBtn.parentElement).not.toBe(portalSortSelect.parentElement.parentElement);
    expect(portalClearFiltersBtn.parentElement.className).toContain('flex-wrap');
    expect(portalSortSelect.parentElement.parentElement.className).toContain('lg:grid-cols-12');

    // Verify sorting + Clear Filters still work end-to-end
    await changeSelect(portalSortSelect, 'startDate:desc');
    await flushUi(10);
    expect(mockFetchClientEnrollments.mock.calls.at(-1)[1]).toMatchObject({
      sortBy: 'startDate',
      sortOrder: 'desc',
      page: 1,
    });
    expect(portalClearFiltersBtn.disabled).toBe(false);
    await act(async () => {
      portalClearFiltersBtn.click();
    });
    await flushUi(10);
    expect(portalSortSelect.value).toBe('serviceName:asc');
    expect(portalInput.value).toBe('');
  });

  it('prevents Enter inside modal service search from accidentally submitting the outer enrollment form', async () => {
    const onSubmitEnrollment = vi.fn();
    mockFetchServices.mockResolvedValue({
      services: [BASE_SERVICE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    mockFetchChecklists.mockResolvedValue({
      templates: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ClientServiceFormDialog
              open
              onOpenChange={vi.fn()}
              clientName="Rahul Verma"
              onSubmitEnrollment={onSubmitEnrollment}
            />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flushUi(30);

    const modalSearchInput = dom.window.document.querySelector('#enroll-service-search');
    expect(modalSearchInput).not.toBeNull();

    await act(async () => {
      modalSearchInput.focus();
    });
    await typeIntoInput(modalSearchInput, 'ITR', { perKeyMs: 30 });
    await act(async () => {
      modalSearchInput.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await flushUi(10);

    expect(onSubmitEnrollment).not.toHaveBeenCalled();
    expect(mockFetchServices.mock.calls.some((c) => c[0]?.search === 'ITR')).toBe(true);
    expect(dom.window.document.activeElement).toBe(modalSearchInput);
  });
});
