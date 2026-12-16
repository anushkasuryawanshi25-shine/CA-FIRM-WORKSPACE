import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { SERVICE_CATEGORY_OPTIONS, SERVICE_FREQUENCY_OPTIONS, serviceFormSchema } from './serviceConstants';

const EMPTY_DEFAULTS = {
  code: '',
  name: '',
  category: 'GST',
  defaultFrequency: 'MONTHLY',
  requiresReceiptFile: true,
  isActive: true,
  description: '',
};

export function ServiceFormDialog({
  open,
  onOpenChange,
  initialService = null,
  onSubmitService,
  submitting = false,
  serverError = null,
}) {
  const isEdit = Boolean(initialService);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: EMPTY_DEFAULTS,
  });

  useEffect(() => {
    if (!open) return;
    if (initialService) {
      reset({
        code: initialService.code || '',
        name: initialService.name || '',
        category: initialService.category || 'GST',
        defaultFrequency: initialService.defaultFrequency || 'MONTHLY',
        requiresReceiptFile: Boolean(initialService.requiresReceiptFile),
        isActive: Boolean(initialService.isActive),
        description: initialService.description || '',
      });
    } else {
      reset(EMPTY_DEFAULTS);
    }
  }, [open, initialService, reset]);

  const onFormSubmit = async (values) => {
    await onSubmitService({
      code: values.code.trim().toUpperCase(),
      name: values.name.trim(),
      category: values.category,
      defaultFrequency: values.defaultFrequency,
      requiresReceiptFile: Boolean(values.requiresReceiptFile),
      isActive: Boolean(values.isActive),
      description: values.description?.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Service' : 'Add Firm Service'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Update catalog settings for ${initialService.name} (${initialService.code}).`
              : 'Define a standardized compliance or advisory service for the firm catalog.'}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Service Code" htmlFor="svc-code" required error={errors.code?.message}>
              <Input id="svc-code" placeholder="GSTR-3B" {...register('code')} error={errors.code} />
            </FormField>

            <FormField label="Category" htmlFor="svc-category" required error={errors.category?.message}>
              <select
                id="svc-category"
                {...register('category')}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {SERVICE_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <FormField label="Service Name" htmlFor="svc-name" required error={errors.name?.message}>
            <Input id="svc-name" placeholder="Monthly GST Return (GSTR-3B)" {...register('name')} error={errors.name} />
          </FormField>

          <FormField label="Default Frequency" htmlFor="svc-frequency" required error={errors.defaultFrequency?.message}>
            <select
              id="svc-frequency"
              {...register('defaultFrequency')}
              className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {SERVICE_FREQUENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Description" htmlFor="svc-description" error={errors.description?.message}>
            <textarea
              id="svc-description"
              rows={3}
              placeholder="Compliance scope, statutory overview, and delivery notes."
              {...register('description')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <div className="space-y-2 rounded-md border border-line bg-slate-50/60 p-3 text-sm">
            <label className="flex items-center gap-2 text-navy cursor-pointer">
              <input
                type="checkbox"
                {...register('requiresReceiptFile')}
                className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
              />
              <span>Requires official filing receipt / acknowledgement attachment on completion</span>
            </label>
            {!isEdit && (
              <label className="flex items-center gap-2 text-navy cursor-pointer">
                <input
                  type="checkbox"
                  {...register('isActive')}
                  className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span>Active in firm service catalog</span>
              </label>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save Service' : 'Create Service'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
