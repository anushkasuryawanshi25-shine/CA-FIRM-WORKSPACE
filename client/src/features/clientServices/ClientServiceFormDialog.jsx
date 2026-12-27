import React, { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Search, X } from 'lucide-react';
import { fetchServicesRequest } from '@/api/services.api';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery } from '../services/useCatalogFilters';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { formatServiceCategory, formatServiceFrequency } from '../services/serviceConstants';
import { EligibleChecklistSelector } from './EligibleChecklistSelector';
import {
  RECURRENCE_FREQUENCY_OPTIONS,
  enrollmentFormSchema,
  getTodayUtcInputValue,
  toUtcDateInputValue,
} from './enrollmentConstants';

const SERVICE_PAGE_LIMIT = 20;

export function ClientServiceFormDialog({
  open,
  onOpenChange,
  clientName = '',
  initialEnrollment = null,
  onSubmitEnrollment,
  submitting = false,
  serverError = null,
}) {
  const isEdit = Boolean(initialEnrollment);
  const [serviceSearchInput, setServiceSearchInput] = useState('');
  const [debouncedServiceSearch, setDebouncedServiceSearch] = useState('');
  const [selectedServiceSnapshot, setSelectedServiceSnapshot] = useState(null);
  const serviceSearchRef = useRef(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(enrollmentFormSchema),
    defaultValues: {
      serviceId: '',
      checklistTemplateId: '',
      startDate: getTodayUtcInputValue(),
      endDate: '',
      notes: '',
      enableRecurrence: true,
      frequency: 'MONTHLY',
      generationDayOfMonth: 1,
      internalDueDayOffset: 10,
      statutoryDueDayOffset: 20,
      recurrenceActive: true,
    },
  });

  const watchedServiceId = watch('serviceId');
  const watchedChecklistId = watch('checklistTemplateId');
  const watchedEnableRecurrence = watch('enableRecurrence');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedServiceSearch(serviceSearchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [serviceSearchInput]);

  const activeServicesQueryKey = ['enrollment-active-services-selector', { search: debouncedServiceSearch }];
  useCancelStaleQuery(activeServicesQueryKey, open && !isEdit);

  const activeServicesQuery = useInfiniteQuery({
    queryKey: activeServicesQueryKey,
    queryFn: ({ pageParam = 1, signal }) =>
      fetchServicesRequest(
        {
          page: pageParam,
          limit: SERVICE_PAGE_LIMIT,
          isActive: 'true',
          search: debouncedServiceSearch || undefined,
          sortBy: 'code',
          sortOrder: 'asc',
        },
        { signal }
      ),
    getNextPageParam: (lastPage) => {
      const p = lastPage?.pagination;
      return p && p.page < p.totalPages ? p.page + 1 : undefined;
    },
    initialPageParam: 1,
    enabled: open && !isEdit,
    placeholderData: (previousData) => previousData,
  });

  const servicePages = activeServicesQuery.data?.pages || [];
  const loadedServices = servicePages.flatMap((p) => p.services || []);
  const totalServices = servicePages[0]?.pagination?.total ?? loadedServices.length;

  useEffect(() => {
    if (!open) return;
    setServiceSearchInput('');
    setDebouncedServiceSearch('');

    if (initialEnrollment) {
      const rule = initialEnrollment.recurrenceRule;
      const fallbackFreq =
        initialEnrollment.service?.defaultFrequency && initialEnrollment.service.defaultFrequency !== 'ONE_TIME'
          ? initialEnrollment.service.defaultFrequency
          : 'MONTHLY';
      setSelectedServiceSnapshot(initialEnrollment.service || null);
      reset({
        serviceId: initialEnrollment.serviceId,
        checklistTemplateId: initialEnrollment.checklistTemplateId || '',
        startDate: toUtcDateInputValue(initialEnrollment.startDate) || getTodayUtcInputValue(),
        endDate: toUtcDateInputValue(initialEnrollment.endDate),
        notes: initialEnrollment.notes || '',
        enableRecurrence: Boolean(rule),
        frequency: rule?.frequency || fallbackFreq,
        generationDayOfMonth: rule?.generationDayOfMonth ?? 1,
        internalDueDayOffset: rule?.internalDueDayOffset ?? 10,
        statutoryDueDayOffset: rule?.statutoryDueDayOffset ?? 20,
        recurrenceActive: rule ? Boolean(rule.isActive) : initialEnrollment.status === 'ACTIVE',
      });
    } else {
      setSelectedServiceSnapshot(null);
      reset({
        serviceId: '',
        checklistTemplateId: '',
        startDate: getTodayUtcInputValue(),
        endDate: '',
        notes: '',
        enableRecurrence: true,
        frequency: 'MONTHLY',
        generationDayOfMonth: 1,
        internalDueDayOffset: 10,
        statutoryDueDayOffset: 20,
        recurrenceActive: true,
      });
    }
  }, [open, initialEnrollment, reset]);

  const handleSelectService = (svc) => {
    setSelectedServiceSnapshot(svc);
    setValue('serviceId', svc.id, { shouldValidate: true });
    if (svc.defaultFrequency === 'ONE_TIME') {
      setValue('enableRecurrence', false);
    } else {
      setValue('enableRecurrence', true);
      setValue('frequency', svc.defaultFrequency);
      setValue('recurrenceActive', true);
    }
  };

  const onFormSubmit = async (values) => {
    const recurrencePayload = values.enableRecurrence
      ? {
          frequency: values.frequency,
          generationDayOfMonth: Number(values.generationDayOfMonth),
          internalDueDayOffset: Number(values.internalDueDayOffset),
          statutoryDueDayOffset: Number(values.statutoryDueDayOffset),
          isActive: initialEnrollment?.status === 'PAUSED' ? false : Boolean(values.recurrenceActive),
        }
      : null;

    if (isEdit) {
      await onSubmitEnrollment({
        checklistTemplateId: values.checklistTemplateId ? values.checklistTemplateId : null,
        startDate: values.startDate,
        endDate: values.endDate ? values.endDate : null,
        notes: values.notes?.trim() || null,
        recurrence: recurrencePayload,
      });
    } else {
      await onSubmitEnrollment({
        serviceId: values.serviceId,
        checklistTemplateId: values.checklistTemplateId ? values.checklistTemplateId : null,
        startDate: values.startDate,
        endDate: values.endDate ? values.endDate : null,
        notes: values.notes?.trim() || null,
        recurrence: recurrencePayload,
      });
    }
  };

  const isPausedEdit = isEdit && initialEnrollment?.status === 'PAUSED';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Service Enrollment' : 'Enroll Client in Service'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Update checklist, effective dates, or recurrence schedule for ${initialEnrollment.service?.code} — ${initialEnrollment.service?.name}.`
              : `Enroll ${clientName || 'this client'} into an active service from the firm catalog.`}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
          {/* Service Catalog Selector (Create) / Locked Summary (Edit) */}
          <FormField
            label="Firm Service"
            htmlFor="enroll-service-search"
            required
            error={errors.serviceId?.message}
          >
            {isEdit ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-slate-50 px-3 py-2 text-sm">
                <div>
                  <span className="font-mono text-xs font-semibold text-navy">{selectedServiceSnapshot?.code}</span>
                  <span className="ml-2 font-medium text-navy">{selectedServiceSnapshot?.name}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge variant="primary">
                    {formatServiceCategory(selectedServiceSnapshot?.category)}
                  </StatusBadge>
                  <StatusBadge variant={selectedServiceSnapshot?.isActive ? 'success' : 'neutral'}>
                    {selectedServiceSnapshot?.isActive ? 'Service Active' : 'Service Inactive'}
                  </StatusBadge>
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-md border border-line bg-slate-50/50 p-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
                    aria-hidden="true"
                  />
                  <Input
                    ref={serviceSearchRef}
                    id="enroll-service-search"
                    aria-label="Search active firm services"
                    placeholder="Search service catalog by code or name..."
                    value={serviceSearchInput}
                    onChange={(e) => setServiceSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setDebouncedServiceSearch(serviceSearchInput.trim());
                      }
                    }}
                    className="h-8 pl-8 pr-7 text-xs"
                  />
                  {serviceSearchInput && (
                    <button
                      type="button"
                      aria-label="Clear service selector search"
                      onClick={() => {
                        setServiceSearchInput('');
                        setDebouncedServiceSearch('');
                        serviceSearchRef.current?.focus();
                      }}
                      className="absolute right-1.5 top-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="max-h-40 space-y-1 overflow-y-auto pr-1" role="radiogroup" aria-label="Active services">
                  {activeServicesQuery.isPending && servicePages.length === 0 ? (
                    <p className="px-2 py-2 text-xs text-slate-500">Loading active firm services...</p>
                  ) : activeServicesQuery.isError ? (
                    <p className="px-2 py-2 text-xs text-danger">Unable to search active services.</p>
                  ) : loadedServices.length === 0 ? (
                    <p className="px-2 py-2 text-xs text-slate-500">No active services match your search.</p>
                  ) : (
                    loadedServices.map((svc) => {
                      const isSelected = watchedServiceId === svc.id;
                      return (
                        <label
                          key={svc.id}
                          className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-xs cursor-pointer ${
                            isSelected
                              ? 'border-primary bg-indigo-50/70 text-navy font-medium'
                              : 'border-line bg-surface text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="radio"
                              name="enroll-service-choice"
                              value={svc.id}
                              checked={isSelected}
                              onChange={() => handleSelectService(svc)}
                              className="shrink-0 text-primary focus:ring-primary"
                            />
                            <span className="font-mono text-[11px] font-semibold text-navy">{svc.code}</span>
                            <span className="truncate">{svc.name}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <StatusBadge variant="primary">{formatServiceCategory(svc.category)}</StatusBadge>
                            <span className="text-[11px] text-slate-500">
                              {formatServiceFrequency(svc.defaultFrequency)}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    Showing {loadedServices.length} of {totalServices} active service{totalServices === 1 ? '' : 's'}
                  </span>
                  {activeServicesQuery.hasNextPage && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={activeServicesQuery.isFetchingNextPage}
                      onClick={() => activeServicesQuery.fetchNextPage()}
                    >
                      {activeServicesQuery.isFetchingNextPage ? 'Loading...' : 'Load more'}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </FormField>

          {/* Eligible Checklist Selector */}
          <FormField
            label="Document Checklist Template"
            hint="Defaults to the service's active default checklist. You can choose an eligible alternative or leave unattached."
          >
            <EligibleChecklistSelector
              serviceId={watchedServiceId}
              selectedTemplateId={watchedChecklistId}
              initialTemplate={initialEnrollment?.checklistTemplate || null}
              autoSelectDefault={!isEdit}
              onChangeTemplateId={(val) => setValue('checklistTemplateId', val, { shouldValidate: true })}
            />
          </FormField>

          {/* Effective Dates */}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Start Date" htmlFor="enroll-start-date" required error={errors.startDate?.message}>
              <Input id="enroll-start-date" type="date" {...register('startDate')} error={errors.startDate} />
            </FormField>
            <FormField
              label="End Date (Optional)"
              htmlFor="enroll-end-date"
              error={errors.endDate?.message}
              hint="Leave blank for ongoing engagements."
            >
              <Input id="enroll-end-date" type="date" {...register('endDate')} error={errors.endDate} />
            </FormField>
          </div>

          {/* Recurrence Configuration */}
          <div className="space-y-3 rounded-md border border-line bg-slate-50/50 p-3">
            <div className="flex items-start justify-between gap-3">
              <label className="flex items-center gap-2 text-sm font-medium text-navy cursor-pointer">
                <input
                  type="checkbox"
                  {...register('enableRecurrence')}
                  className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span>Enable Recurring Schedule Configuration</span>
              </label>
              {selectedServiceSnapshot?.defaultFrequency === 'ONE_TIME' && !watchedEnableRecurrence && (
                <StatusBadge variant="neutral">One-Time Service</StatusBadge>
              )}
            </div>

            {watchedEnableRecurrence ? (
              <div className="space-y-3 border-t border-line pt-3">
                <div className="grid gap-3 sm:grid-cols-4">
                  <FormField label="Frequency" htmlFor="enroll-freq" error={errors.frequency?.message}>
                    <select
                      id="enroll-freq"
                      {...register('frequency')}
                      className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {RECURRENCE_FREQUENCY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    label="Trigger Day (1–28)"
                    htmlFor="enroll-gen-day"
                    error={errors.generationDayOfMonth?.message}
                  >
                    <Input
                      id="enroll-gen-day"
                      type="number"
                      min={1}
                      max={28}
                      {...register('generationDayOfMonth')}
                      error={errors.generationDayOfMonth}
                    />
                  </FormField>

                  <FormField
                    label="Internal Offset (Days)"
                    htmlFor="enroll-int-offset"
                    error={errors.internalDueDayOffset?.message}
                  >
                    <Input
                      id="enroll-int-offset"
                      type="number"
                      min={1}
                      max={60}
                      {...register('internalDueDayOffset')}
                      error={errors.internalDueDayOffset}
                    />
                  </FormField>

                  <FormField
                    label="Statutory Offset (Days)"
                    htmlFor="enroll-stat-offset"
                    error={errors.statutoryDueDayOffset?.message}
                  >
                    <Input
                      id="enroll-stat-offset"
                      type="number"
                      min={1}
                      max={90}
                      {...register('statutoryDueDayOffset')}
                      error={errors.statutoryDueDayOffset}
                    />
                  </FormField>
                </div>

                <label
                  className={`flex items-center gap-2 text-xs ${
                    isPausedEdit ? 'text-slate-400 cursor-not-allowed' : 'text-navy cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isPausedEdit}
                    {...register('recurrenceActive')}
                    className="h-4 w-4 rounded border-line text-primary focus:ring-primary disabled:opacity-50"
                  />
                  <span>
                    {isPausedEdit
                      ? 'Recurrence schedule stays paused until this enrollment is resumed.'
                      : 'Recurrence rule active (saved as firm scheduling configuration for future filing automation)'}
                  </span>
                </label>

                <p className="text-[11px] text-slate-500">
                  Configured day offsets represent internal firm scheduling settings rather than verified government portal deadlines.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No recurrence rule will be attached. Appropriate for one-time mandates or ad-hoc filings.
              </p>
            )}
          </div>

          <FormField label="Engagement Notes (Internal Only)" htmlFor="enroll-notes" error={errors.notes?.message}>
            <textarea
              id="enroll-notes"
              rows={2}
              placeholder="Internal CA practice scope or billing/filing notes (hidden from Client Portal)."
              {...register('notes')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save Enrollment' : 'Create Enrollment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
