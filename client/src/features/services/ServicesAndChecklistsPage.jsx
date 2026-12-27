import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  ClipboardCheck,
  Edit3,
  Eye,
  ListChecks,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  createServiceRequest,
  fetchAllActiveServicesRequest,
  fetchServiceByIdRequest,
  fetchServicesRequest,
  updateServiceRequest,
} from '@/api/services.api';
import {
  createChecklistRequest,
  fetchChecklistsRequest,
  updateChecklistRequest,
} from '@/api/checklists.api';
import { invalidateServiceAndChecklistQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { ServiceFormDialog } from './ServiceFormDialog';
import { ChecklistTemplateFormDialog } from './ChecklistTemplateFormDialog';
import {
  SERVICE_CATEGORY_OPTIONS,
  SERVICE_FREQUENCY_OPTIONS,
  formatServiceCategory,
  formatServiceFrequency,
} from './serviceConstants';
import { SEARCH_DEBOUNCE_MS, useCatalogFilters } from './useCatalogFilters';

const SERVICE_DEFAULT_FILTERS = {
  category: 'ALL',
  defaultFrequency: 'ALL',
  isActive: 'ALL',
};

const CHECKLIST_DEFAULT_FILTERS = {
  serviceId: '',
  isDefaultForService: 'ALL',
  isActive: 'ALL',
};

export function ServicesAndChecklistsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'ADMIN';
  const basePath = isAdmin ? '/admin' : '/staff';

  const activeTab = searchParams.get('tab') === 'checklists' ? 'checklists' : 'services';

  const serviceFilters = useCatalogFilters({
    defaultFilters: SERVICE_DEFAULT_FILTERS,
    defaultSort: 'code:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const checklistFilters = useCatalogFilters({
    defaultFilters: CHECKLIST_DEFAULT_FILTERS,
    defaultSort: 'name:asc',
    debounceMs: SEARCH_DEBOUNCE_MS,
  });

  const urlSearch = searchParams.get('search') || '';
  useEffect(() => {
    if (activeTab === 'services' && urlSearch && urlSearch !== serviceFilters.state.appliedSearch) {
      serviceFilters.setSearchInput(urlSearch);
      serviceFilters.submitSearch(urlSearch);
    }
    // Sync initial/route ?search= parameter when switching from Checklists or Filings links
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, urlSearch]);

  // Modals & action state
  const [serviceFormOpen, setServiceFormOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [serviceFormError, setServiceFormError] = useState(null);
  const [submittingService, setSubmittingService] = useState(false);

  const [serviceStatusDialog, setServiceStatusDialog] = useState(null);
  const [updatingServiceStatus, setUpdatingServiceStatus] = useState(false);

  const [viewingServiceId, setViewingServiceId] = useState(null);

  const [templateFormOpen, setTemplateFormOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [templateFormError, setTemplateFormError] = useState(null);
  const [submittingTemplate, setSubmittingTemplate] = useState(false);

  const [templateStatusDialog, setTemplateStatusDialog] = useState(null);
  const [updatingTemplateStatus, setUpdatingTemplateStatus] = useState(false);

  const [svcSortBy, svcSortOrder] = serviceFilters.state.sort.split(':');
  const [tplSortBy, tplSortOrder] = checklistFilters.state.sort.split(':');

  const servicesQuery = useQuery({
    queryKey: [
      'services',
      {
        role: user?.role,
        page: serviceFilters.state.page,
        search: serviceFilters.state.appliedSearch,
        category: serviceFilters.state.filters.category,
        defaultFrequency: serviceFilters.state.filters.defaultFrequency,
        isActive: isAdmin ? serviceFilters.state.filters.isActive : 'true',
        sortBy: svcSortBy,
        sortOrder: svcSortOrder,
      },
    ],
    queryFn: ({ signal }) =>
      fetchServicesRequest(
        {
          page: serviceFilters.state.page,
          limit: 15,
          search: serviceFilters.state.appliedSearch || undefined,
          category: serviceFilters.state.filters.category,
          defaultFrequency: serviceFilters.state.filters.defaultFrequency,
          ...(isAdmin ? { isActive: serviceFilters.state.filters.isActive } : {}),
          sortBy: svcSortBy,
          sortOrder: svcSortOrder,
        },
        { signal }
      ),
    enabled: activeTab === 'services',
  });

  const checklistsQuery = useQuery({
    queryKey: [
      'checklists',
      {
        role: user?.role,
        page: checklistFilters.state.page,
        search: checklistFilters.state.appliedSearch,
        serviceId: checklistFilters.state.filters.serviceId,
        isDefaultForService: checklistFilters.state.filters.isDefaultForService,
        isActive: isAdmin ? checklistFilters.state.filters.isActive : 'true',
        sortBy: tplSortBy,
        sortOrder: tplSortOrder,
      },
    ],
    queryFn: ({ signal }) =>
      fetchChecklistsRequest(
        {
          page: checklistFilters.state.page,
          limit: 15,
          search: checklistFilters.state.appliedSearch || undefined,
          serviceId: checklistFilters.state.filters.serviceId || undefined,
          isDefaultForService: checklistFilters.state.filters.isDefaultForService,
          ...(isAdmin ? { isActive: checklistFilters.state.filters.isActive } : {}),
          sortBy: tplSortBy,
          sortOrder: tplSortOrder,
        },
        { signal }
      ),
    enabled: activeTab === 'checklists',
  });

  const activeServicesDropdownQuery = useQuery({
    queryKey: ['services-dropdown-active'],
    queryFn: ({ signal }) => fetchAllActiveServicesRequest({ signal }),
    enabled: activeTab === 'checklists' || (isAdmin && templateFormOpen),
  });

  const serviceDetailsQuery = useQuery({
    queryKey: ['service-detail', viewingServiceId],
    queryFn: ({ signal }) => fetchServiceByIdRequest(viewingServiceId, { signal }),
    enabled: Boolean(viewingServiceId),
  });

  const servicesData = servicesQuery.data;
  const services = servicesData?.services || [];
  const serviceCounts = servicesData?.counts || { total: 0, active: 0, inactive: 0 };
  const servicePagination = servicesData?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  const checklistsData = checklistsQuery.data;
  const templates = checklistsData?.templates || [];
  const templateCounts = checklistsData?.counts || { total: 0, active: 0, inactive: 0 };
  const templatePagination = checklistsData?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  const activeServiceOptions = activeServicesDropdownQuery.data?.services || [];

  const switchTab = (tab) => {
    setSearchParams(tab === 'checklists' ? { tab: 'checklists' } : {});
  };

  const openCreateService = () => {
    setEditingService(null);
    setServiceFormError(null);
    setServiceFormOpen(true);
  };

  const openEditService = (service) => {
    setEditingService(service);
    setServiceFormError(null);
    setServiceFormOpen(true);
  };

  const handleSaveService = async (payload) => {
    setSubmittingService(true);
    setServiceFormError(null);
    try {
      if (editingService) {
        await updateServiceRequest(editingService.id, payload);
        toast.success(`Updated service ${payload.code}`);
      } else {
        await createServiceRequest(payload);
        toast.success(`Created service ${payload.code}`);
      }
      setServiceFormOpen(false);
      await invalidateServiceAndChecklistQueries(queryClient, {
        serviceId: editingService?.id || null,
      });
    } catch (error) {
      setServiceFormError(error?.message || 'Unable to save service');
    } finally {
      setSubmittingService(false);
    }
  };

  const handleConfirmServiceStatus = async () => {
    if (!serviceStatusDialog) return;
    setUpdatingServiceStatus(true);
    try {
      const nextActive = !serviceStatusDialog.isActive;
      await updateServiceRequest(serviceStatusDialog.id, { isActive: nextActive });
      toast.success(
        nextActive
          ? `Activated service ${serviceStatusDialog.code}`
          : `Deactivated service ${serviceStatusDialog.code}`
      );
      setServiceStatusDialog(null);
      await invalidateServiceAndChecklistQueries(queryClient, {
        serviceId: serviceStatusDialog.id,
      });
    } catch (error) {
      toast.error(error?.message || 'Unable to update service status');
    } finally {
      setUpdatingServiceStatus(false);
    }
  };

  const openCreateTemplate = () => {
    setEditingTemplate(null);
    setTemplateFormError(null);
    setTemplateFormOpen(true);
  };

  const openEditTemplate = (template) => {
    setEditingTemplate(template);
    setTemplateFormError(null);
    setTemplateFormOpen(true);
  };

  const handleSaveTemplate = async (payload) => {
    setSubmittingTemplate(true);
    setTemplateFormError(null);
    try {
      if (editingTemplate) {
        await updateChecklistRequest(editingTemplate.id, payload);
        toast.success(`Updated checklist template "${payload.name}"`);
      } else {
        await createChecklistRequest(payload);
        toast.success(`Created checklist template "${payload.name}"`);
      }
      setTemplateFormOpen(false);
      await invalidateServiceAndChecklistQueries(queryClient, {
        templateId: editingTemplate?.id || null,
        serviceId: payload.serviceId || editingTemplate?.serviceId || null,
      });
    } catch (error) {
      setTemplateFormError(error?.message || 'Unable to save checklist template');
    } finally {
      setSubmittingTemplate(false);
    }
  };

  const handleConfirmTemplateStatus = async () => {
    if (!templateStatusDialog) return;
    setUpdatingTemplateStatus(true);
    try {
      const nextActive = !templateStatusDialog.isActive;
      await updateChecklistRequest(templateStatusDialog.id, { isActive: nextActive });
      toast.success(
        nextActive
          ? `Activated template "${templateStatusDialog.name}"`
          : `Deactivated template "${templateStatusDialog.name}"`
      );
      setTemplateStatusDialog(null);
      await invalidateServiceAndChecklistQueries(queryClient, {
        templateId: templateStatusDialog.id,
        serviceId: templateStatusDialog.serviceId || null,
      });
    } catch (error) {
      toast.error(error?.message || 'Unable to update template status');
    } finally {
      setUpdatingTemplateStatus(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Services &amp; Checklists</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin
              ? 'Manage the firm service catalog and standardized document checklist templates.'
              : 'Browse active firm services and standardized document checklist templates.'}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            {activeTab === 'services' ? (
              <Button onClick={openCreateService}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Service
              </Button>
            ) : (
              <Button onClick={openCreateTemplate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Checklist Template
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2" role="tablist" aria-label="Catalog sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'services'}
          onClick={() => switchTab('services')}
          className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${
            activeTab === 'services'
              ? 'bg-primary text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
          }`}
        >
          <Briefcase className="h-4 w-4" aria-hidden="true" />
          Service Catalog
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'checklists'}
          onClick={() => switchTab('checklists')}
          className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${
            activeTab === 'checklists'
              ? 'bg-primary text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          Checklist Templates
        </button>
      </div>

      {activeTab === 'services' ? (
        <>
          {/* Service Counts */}
          <div className={`grid gap-4 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-1 max-w-xs'}`}>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {isAdmin ? 'Total Catalog Services' : 'Active Firm Services'}
                </p>
                <p className="mt-1 text-2xl font-bold text-navy">{serviceCounts.total}</p>
              </CardContent>
            </Card>
            {isAdmin && (
              <>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active Services</p>
                    <p className="mt-1 text-2xl font-bold text-success">{serviceCounts.active}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Inactive Services</p>
                    <p className="mt-1 text-2xl font-bold text-slate-600">{serviceCounts.inactive}</p>
                  </CardContent>
                </Card>
              </>
            )}
          </div>

          {/* Services Filter Bar */}
          <Card>
            <CardContent className="p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  serviceFilters.submitSearch();
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 md:grid-cols-12">
                  <div className={`relative ${isAdmin ? 'md:col-span-4' : 'md:col-span-5'}`}>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
                    <Input
                      aria-label="Search services"
                      placeholder="Search code, name, or description..."
                      value={serviceFilters.state.searchInput}
                      onChange={(e) => serviceFilters.setSearchInput(e.target.value)}
                      className="pl-9 pr-8"
                    />
                    {serviceFilters.state.searchInput && (
                      <button
                        type="button"
                        aria-label="Clear service search"
                        onClick={serviceFilters.clearSearch}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-secondary hover:bg-slate-100 hover:text-navy"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="md:col-span-2">
                    <select
                      aria-label="Filter by category"
                      value={serviceFilters.state.filters.category}
                      onChange={(e) => serviceFilters.setFilter('category', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="ALL">All Categories</option>
                      {SERVICE_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <select
                      aria-label="Filter by frequency"
                      value={serviceFilters.state.filters.defaultFrequency}
                      onChange={(e) => serviceFilters.setFilter('defaultFrequency', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="ALL">All Frequencies</option>
                      {SERVICE_FREQUENCY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isAdmin && (
                    <div className="md:col-span-2">
                      <select
                        aria-label="Filter by status"
                        value={serviceFilters.state.filters.isActive}
                        onChange={(e) => serviceFilters.setFilter('isActive', e.target.value)}
                        className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="true">Active Only</option>
                        <option value="false">Inactive Only</option>
                      </select>
                    </div>
                  )}

                  <div className={isAdmin ? 'md:col-span-2' : 'md:col-span-3'}>
                    <select
                      aria-label="Sort services"
                      value={serviceFilters.state.sort}
                      onChange={(e) => serviceFilters.setSort(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="code:asc">Code (A-Z)</option>
                      <option value="name:asc">Name (A-Z)</option>
                      <option value="createdAt:desc">Newest First</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!serviceFilters.isFiltered}
                    onClick={serviceFilters.resetFilters}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Filters
                  </Button>
                  <Button type="submit" variant="secondary" size="sm">
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    Search
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Services Table */}
          {servicesQuery.isLoading ? (
            <LoadingState rows={5} />
          ) : servicesQuery.isError ? (
            <ErrorState
              title="Unable to load service catalog"
              message={servicesQuery.error?.message || 'An unexpected error occurred.'}
              onRetry={() => servicesQuery.refetch()}
            />
          ) : services.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No services found"
              description={
                serviceFilters.isFiltered
                  ? 'No services match the current search or filter settings.'
                  : isAdmin
                    ? 'Add your first CA firm service to build the compliance catalog.'
                    : 'No active services have been configured yet.'
              }
              action={
                serviceFilters.isFiltered ? (
                  <Button variant="outline" onClick={serviceFilters.resetFilters}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Clear Filters
                  </Button>
                ) : isAdmin ? (
                  <Button onClick={openCreateService}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New Service
                  </Button>
                ) : null
              }
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Service Name</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Frequency</TableHead>
                      <TableHead>Acknowledgement</TableHead>
                      <TableHead>Checklists</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {services.map((svc) => (
                      <TableRow key={svc.id}>
                        <TableCell className="font-mono text-xs font-semibold text-navy">{svc.code}</TableCell>
                        <TableCell>
                          <div className="font-medium text-navy">{svc.name}</div>
                          {svc.description && (
                            <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-slate-500">{svc.description}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge variant="primary">{formatServiceCategory(svc.category)}</StatusBadge>
                        </TableCell>
                        <TableCell className="text-sm text-slate-700">
                          {formatServiceFrequency(svc.defaultFrequency)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge variant={svc.requiresReceiptFile ? 'teal' : 'neutral'}>
                            {svc.requiresReceiptFile ? 'Required' : 'Not Required'}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-sm text-slate-700">{svc.checklistTemplatesCount}</TableCell>
                        <TableCell>
                          <StatusBadge variant={svc.isActive ? 'success' : 'neutral'} dot>
                            {svc.isActive ? 'Active' : 'Inactive'}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setViewingServiceId(svc.id)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              View
                            </Button>
                            <Button asChild variant="outline" size="sm">
                              <Link to={`${basePath}/services/${svc.id}/enrollments`}>
                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                Clients ({svc.activeEnrollmentsCount ?? 0})
                              </Link>
                            </Button>
                            {isAdmin && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditService(svc)}
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Edit
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setServiceStatusDialog(svc)}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                  {svc.isActive ? 'Deactivate' : 'Activate'}
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {/* Pagination */}
                <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-slate-500">
                  <span>
                    Page {servicePagination.page} of {servicePagination.totalPages} ({servicePagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={serviceFilters.state.page <= 1}
                      onClick={() => serviceFilters.setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={serviceFilters.state.page >= servicePagination.totalPages}
                      onClick={() => serviceFilters.setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <>
          {/* Checklist Template Counts */}
          <div className={`grid gap-4 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-1 max-w-xs'}`}>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {isAdmin ? 'Total Checklist Templates' : 'Active Eligible Checklists'}
                </p>
                <p className="mt-1 text-2xl font-bold text-navy">{templateCounts.total}</p>
              </CardContent>
            </Card>
            {isAdmin && (
              <>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active Templates</p>
                    <p className="mt-1 text-2xl font-bold text-success">{templateCounts.active}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Inactive Templates</p>
                    <p className="mt-1 text-2xl font-bold text-slate-600">{templateCounts.inactive}</p>
                  </CardContent>
                </Card>
              </>
            )}
          </div>

          {/* Checklist Templates Filter Bar */}
          <Card>
            <CardContent className="p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  checklistFilters.submitSearch();
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 md:grid-cols-12">
                  <div className={`relative ${isAdmin ? 'md:col-span-3' : 'md:col-span-4'}`}>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
                    <Input
                      aria-label="Search checklist templates"
                      placeholder="Search template name or description..."
                      value={checklistFilters.state.searchInput}
                      onChange={(e) => checklistFilters.setSearchInput(e.target.value)}
                      className="pl-9 pr-8"
                    />
                    {checklistFilters.state.searchInput && (
                      <button
                        type="button"
                        aria-label="Clear checklist search"
                        onClick={checklistFilters.clearSearch}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-secondary hover:bg-slate-100 hover:text-navy"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="md:col-span-3">
                    <select
                      aria-label="Filter by linked service"
                      value={checklistFilters.state.filters.serviceId}
                      onChange={(e) => checklistFilters.setFilter('serviceId', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="">All Services &amp; Generic</option>
                      <option value="GENERIC">Generic Templates Only</option>
                      {activeServiceOptions.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {svc.code} — {svc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <select
                      aria-label="Filter by default flag"
                      value={checklistFilters.state.filters.isDefaultForService}
                      onChange={(e) => checklistFilters.setFilter('isDefaultForService', e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="ALL">All Templates</option>
                      <option value="true">Service Defaults</option>
                      <option value="false">Non-Default</option>
                    </select>
                  </div>

                  {isAdmin && (
                    <div className="md:col-span-2">
                      <select
                        aria-label="Filter templates by status"
                        value={checklistFilters.state.filters.isActive}
                        onChange={(e) => checklistFilters.setFilter('isActive', e.target.value)}
                        className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="true">Active Only</option>
                        <option value="false">Inactive Only</option>
                      </select>
                    </div>
                  )}

                  <div className={isAdmin ? 'md:col-span-2' : 'md:col-span-3'}>
                    <select
                      aria-label="Sort templates"
                      value={checklistFilters.state.sort}
                      onChange={(e) => checklistFilters.setSort(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <option value="name:asc">Name (A-Z)</option>
                      <option value="updatedAt:desc">Recently Updated</option>
                      <option value="createdAt:desc">Newest First</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!checklistFilters.isFiltered}
                    onClick={checklistFilters.resetFilters}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Filters
                  </Button>
                  <Button type="submit" variant="secondary" size="sm">
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    Search
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Checklist Templates Table */}
          {checklistsQuery.isLoading ? (
            <LoadingState rows={5} />
          ) : checklistsQuery.isError ? (
            <ErrorState
              title="Unable to load checklist templates"
              message={checklistsQuery.error?.message || 'An unexpected error occurred.'}
              onRetry={() => checklistsQuery.refetch()}
            />
          ) : templates.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No checklist templates found"
              description={
                checklistFilters.isFiltered
                  ? 'No checklist templates match the current search or filter settings.'
                  : isAdmin
                    ? 'Create a checklist template to standardize document requirements across filings.'
                    : 'No active checklist templates are currently available.'
              }
              action={
                checklistFilters.isFiltered ? (
                  <Button variant="outline" onClick={checklistFilters.resetFilters}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Clear Filters
                  </Button>
                ) : isAdmin ? (
                  <Button onClick={openCreateTemplate}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New Checklist Template
                  </Button>
                ) : null
              }
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Template</TableHead>
                      <TableHead>Linked Service</TableHead>
                      <TableHead>Default</TableHead>
                      <TableHead>Items</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {templates.map((tpl) => (
                      <TableRow key={tpl.id}>
                        <TableCell>
                          <div className="font-medium text-navy">{tpl.name}</div>
                          {tpl.description && (
                            <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-slate-500">{tpl.description}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          {tpl.service ? (
                            <div className="space-y-1">
                              <Link
                                to={`${basePath}/services?search=${encodeURIComponent(tpl.service.code)}`}
                                className="font-mono text-xs font-medium text-primary hover:underline"
                              >
                                {tpl.service.code}
                              </Link>
                              <div className="text-xs text-slate-500">
                                <Link
                                  to={`${basePath}/services?search=${encodeURIComponent(tpl.service.code)}`}
                                  className="hover:text-navy hover:underline"
                                >
                                  {tpl.service.name}
                                </Link>
                                {!tpl.service.isActive && (
                                  <span className="ml-1.5 font-medium text-warning">(Service Inactive)</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <StatusBadge variant="neutral">Generic / Standalone</StatusBadge>
                          )}
                        </TableCell>
                        <TableCell>
                          {tpl.isDefaultForService ? (
                            <StatusBadge variant="primary">Default</StatusBadge>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-slate-700">{tpl.itemsCount}</TableCell>
                        <TableCell>
                          <StatusBadge variant={tpl.isActive ? 'success' : 'neutral'} dot>
                            {tpl.isActive ? 'Active' : 'Inactive'}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button asChild variant="outline" size="sm">
                              <Link to={`${basePath}/checklists/${tpl.id}`}>
                                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                                {isAdmin ? 'Manage Items' : 'View Items'}
                              </Link>
                            </Button>
                            {isAdmin && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditTemplate(tpl)}
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Edit
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setTemplateStatusDialog(tpl)}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                  {tpl.isActive ? 'Deactivate' : 'Activate'}
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {/* Pagination */}
                <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-slate-500">
                  <span>
                    Page {templatePagination.page} of {templatePagination.totalPages} ({templatePagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={checklistFilters.state.page <= 1}
                      onClick={() => checklistFilters.setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={checklistFilters.state.page >= templatePagination.totalPages}
                      onClick={() => checklistFilters.setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Service Details Inspection Dialog */}
      <Dialog open={Boolean(viewingServiceId)} onOpenChange={(open) => !open && setViewingServiceId(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Service Details</DialogTitle>
            <DialogDescription>Catalog specification and linked checklist templates.</DialogDescription>
          </DialogHeader>

          {serviceDetailsQuery.isLoading ? (
            <LoadingState rows={3} />
          ) : serviceDetailsQuery.isError ? (
            <ErrorState
              title="Unable to load service"
              message={serviceDetailsQuery.error?.message}
              onRetry={() => serviceDetailsQuery.refetch()}
            />
          ) : serviceDetailsQuery.data ? (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-navy">
                  {serviceDetailsQuery.data.code}
                </span>
                <StatusBadge variant={serviceDetailsQuery.data.isActive ? 'success' : 'neutral'} dot>
                  {serviceDetailsQuery.data.isActive ? 'Active' : 'Inactive'}
                </StatusBadge>
                <StatusBadge variant="primary">
                  {formatServiceCategory(serviceDetailsQuery.data.category)}
                </StatusBadge>
                <StatusBadge variant={serviceDetailsQuery.data.requiresReceiptFile ? 'teal' : 'neutral'}>
                  {serviceDetailsQuery.data.requiresReceiptFile ? 'Required' : 'Not Required'}
                </StatusBadge>
              </div>

              <div>
                <h4 className="font-semibold text-navy">{serviceDetailsQuery.data.name}</h4>
                <p className="mt-1 text-xs text-slate-600">
                  Default Frequency: {formatServiceFrequency(serviceDetailsQuery.data.defaultFrequency)}
                </p>
                {serviceDetailsQuery.data.description && (
                  <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">
                    {serviceDetailsQuery.data.description}
                  </p>
                )}
              </div>

              <div className="border-t border-line pt-3">
                <h5 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Linked Checklist Templates ({serviceDetailsQuery.data.checklistTemplates?.length || 0})
                </h5>
                {serviceDetailsQuery.data.checklistTemplates?.length ? (
                  <ul className="space-y-2">
                    {serviceDetailsQuery.data.checklistTemplates.map((tpl) => (
                      <li
                        key={tpl.id}
                        className="flex items-center justify-between rounded-md border border-line px-3 py-2"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-medium text-navy">
                            {tpl.isDefaultForService && (
                              <Star className="h-3.5 w-3.5 text-primary" aria-label="Default template" />
                            )}
                            <span>{tpl.name}</span>
                          </div>
                          <p className="text-xs text-slate-500">
                            {tpl.itemsCount} item{tpl.itemsCount === 1 ? '' : 's'} ·{' '}
                            {tpl.isActive ? 'Active' : 'Inactive'}
                          </p>
                        </div>
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to={`${basePath}/checklists/${tpl.id}`}
                            onClick={() => setViewingServiceId(null)}
                          >
                            Open
                          </Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500">No checklist templates linked to this service yet.</p>
                )}
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button asChild variant="outline">
              <Link
                to={`${basePath}/services/${viewingServiceId}/enrollments`}
                onClick={() => setViewingServiceId(null)}
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                View Enrolled Clients
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setViewingServiceId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Admin Forms & Confirmations */}
      {isAdmin && (
        <>
          <ServiceFormDialog
            open={serviceFormOpen}
            onOpenChange={setServiceFormOpen}
            initialService={editingService}
            onSubmitService={handleSaveService}
            submitting={submittingService}
            serverError={serviceFormError}
          />

          <ChecklistTemplateFormDialog
            open={templateFormOpen}
            onOpenChange={setTemplateFormOpen}
            initialTemplate={editingTemplate}
            activeServices={activeServiceOptions}
            onSubmitTemplate={handleSaveTemplate}
            submitting={submittingTemplate}
            serverError={templateFormError}
          />

          {/* Service Status Confirmation */}
          <Dialog
            open={Boolean(serviceStatusDialog)}
            onOpenChange={(open) => !open && setServiceStatusDialog(null)}
          >
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {serviceStatusDialog?.isActive ? 'Deactivate Service' : 'Activate Service'}
                </DialogTitle>
                <DialogDescription>
                  {serviceStatusDialog?.isActive
                    ? `Deactivating ${serviceStatusDialog.code} — ${serviceStatusDialog.name} hides it from staff and prevents new active templates or enrollments, while preserving historical records and existing linked templates.`
                    : `Reactivating ${serviceStatusDialog?.code} — ${serviceStatusDialog?.name} makes it available again in the active firm service catalog.`}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setServiceStatusDialog(null)}>
                  Cancel
                </Button>
                <Button
                  variant={serviceStatusDialog?.isActive ? 'danger' : 'primary'}
                  loading={updatingServiceStatus}
                  onClick={handleConfirmServiceStatus}
                >
                  {serviceStatusDialog?.isActive ? 'Deactivate Service' : 'Activate Service'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Checklist Template Status Confirmation */}
          <Dialog
            open={Boolean(templateStatusDialog)}
            onOpenChange={(open) => !open && setTemplateStatusDialog(null)}
          >
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {templateStatusDialog?.isActive ? 'Deactivate Checklist Template' : 'Activate Checklist Template'}
                </DialogTitle>
                <DialogDescription>
                  {templateStatusDialog?.isActive
                    ? `Deactivating "${templateStatusDialog.name}" removes it from staff access and clears its default status if set.`
                    : `Reactivating "${templateStatusDialog?.name}" restores it to active firm checklists. Its linked service must also be active.`}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setTemplateStatusDialog(null)}>
                  Cancel
                </Button>
                <Button
                  variant={templateStatusDialog?.isActive ? 'danger' : 'primary'}
                  loading={updatingTemplateStatus}
                  onClick={handleConfirmTemplateStatus}
                >
                  {templateStatusDialog?.isActive ? 'Deactivate Template' : 'Activate Template'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
