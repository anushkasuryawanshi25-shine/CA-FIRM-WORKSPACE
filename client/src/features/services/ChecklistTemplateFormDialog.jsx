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
import { checklistTemplateFormSchema } from './serviceConstants';

export function ChecklistTemplateFormDialog({
  open,
  onOpenChange,
  initialTemplate = null,
  activeServices = [],
  onSubmitTemplate,
  submitting = false,
  serverError = null,
}) {
  const isEdit = Boolean(initialTemplate);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(checklistTemplateFormSchema),
    defaultValues: {
      name: '',
      serviceId: '',
      isDefaultForService: false,
      isActive: true,
      description: '',
    },
  });

  const watchedServiceId = watch('serviceId');
  const watchedIsActive = watch('isActive');

  useEffect(() => {
    if (!open) return;
    if (initialTemplate) {
      reset({
        name: initialTemplate.name || '',
        serviceId: initialTemplate.serviceId || '',
        isDefaultForService: Boolean(initialTemplate.isDefaultForService),
        isActive: Boolean(initialTemplate.isActive),
        description: initialTemplate.description || '',
      });
    } else {
      reset({
        name: '',
        serviceId: '',
        isDefaultForService: false,
        isActive: true,
        description: '',
      });
    }
  }, [open, initialTemplate, reset]);

  useEffect(() => {
    if (!watchedServiceId || !watchedIsActive) {
      setValue('isDefaultForService', false);
    }
  }, [watchedServiceId, watchedIsActive, setValue]);

  const onFormSubmit = async (values) => {
    const cleanServiceId = values.serviceId?.trim() || null;
    await onSubmitTemplate({
      name: values.name.trim(),
      serviceId: cleanServiceId,
      isDefaultForService: Boolean(cleanServiceId && values.isActive && values.isDefaultForService),
      ...(isEdit ? {} : { isActive: Boolean(values.isActive) }),
      description: values.description?.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Checklist Template' : 'Create Checklist Template'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Update template settings or service linkage for ${initialTemplate.name}.`
              : 'Create a reusable generic template or link it directly to an active firm service.'}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
          <FormField label="Template Name" htmlFor="tpl-name" required error={errors.name?.message}>
            <Input id="tpl-name" placeholder="Standard GSTR-3B Monthly Checklist" {...register('name')} error={errors.name} />
          </FormField>

          <FormField
            label="Linked Service (Optional)"
            htmlFor="tpl-service"
            error={errors.serviceId?.message}
            hint="Leave as Generic Template if reusable across multiple services."
          >
            <select
              id="tpl-service"
              {...register('serviceId')}
              className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">Generic / Standalone Template</option>
              {activeServices.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.code} — {svc.name}
                </option>
              ))}
              {initialTemplate?.service &&
                !initialTemplate.service.isActive &&
                !activeServices.some((s) => s.id === initialTemplate.service.id) && (
                  <option value={initialTemplate.service.id} disabled>
                    {initialTemplate.service.code} — {initialTemplate.service.name} (Inactive)
                  </option>
                )}
            </select>
          </FormField>

          <FormField label="Description" htmlFor="tpl-description" error={errors.description?.message}>
            <textarea
              id="tpl-description"
              rows={3}
              placeholder="Guidance on client documents expected for this checklist."
              {...register('description')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <div className="space-y-2 rounded-md border border-line bg-slate-50/60 p-3 text-sm">
            <label
              className={`flex items-center gap-2 ${
                watchedServiceId && watchedIsActive ? 'text-navy cursor-pointer' : 'text-slate-400 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!watchedServiceId || !watchedIsActive}
                {...register('isDefaultForService')}
                className="h-4 w-4 rounded border-line text-primary focus:ring-primary disabled:opacity-50"
              />
              <span>Set as default checklist for the linked service (replaces any previous default)</span>
            </label>
            {!isEdit && (
              <label className="flex items-center gap-2 text-navy cursor-pointer">
                <input
                  type="checkbox"
                  {...register('isActive')}
                  className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span>Active template</span>
              </label>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save Template' : 'Create Template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
