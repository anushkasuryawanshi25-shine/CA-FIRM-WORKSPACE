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
import {
  ALLOWED_DOCUMENT_FORMATS,
  DEFAULT_ACCEPTED_FORMATS,
  checklistItemFormSchema,
  validateAcceptedFormatsString,
} from './serviceConstants';

export function ChecklistItemDialog({
  open,
  onOpenChange,
  initialItem = null,
  onSubmitItem,
  submitting = false,
  serverError = null,
}) {
  const isEdit = Boolean(initialItem);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(checklistItemFormSchema),
    defaultValues: {
      title: '',
      description: '',
      acceptedFormats: DEFAULT_ACCEPTED_FORMATS,
      isMandatory: true,
    },
  });

  const currentFormatsStr = watch('acceptedFormats') || '';
  const selectedTokens = new Set(
    currentFormatsStr
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  useEffect(() => {
    if (!open) return;
    if (initialItem) {
      reset({
        title: initialItem.title || '',
        description: initialItem.description || '',
        acceptedFormats: initialItem.acceptedFormats || DEFAULT_ACCEPTED_FORMATS,
        isMandatory: Boolean(initialItem.isMandatory),
      });
    } else {
      reset({
        title: '',
        description: '',
        acceptedFormats: DEFAULT_ACCEPTED_FORMATS,
        isMandatory: true,
      });
    }
  }, [open, initialItem, reset]);

  const toggleFormatChip = (ext) => {
    const next = new Set(selectedTokens);
    if (next.has(ext)) {
      if (next.size <= 1) return;
      next.delete(ext);
    } else {
      next.add(ext);
    }
    setValue('acceptedFormats', [...next].join(','), { shouldValidate: true });
  };

  const onFormSubmit = async (values) => {
    const normalized = validateAcceptedFormatsString(values.acceptedFormats);
    await onSubmitItem({
      title: values.title.trim(),
      description: values.description?.trim() || null,
      acceptedFormats: normalized.ok ? normalized.value : values.acceptedFormats,
      isMandatory: Boolean(values.isMandatory),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Checklist Item' : 'Add Checklist Item'}</DialogTitle>
          <DialogDescription>
            Configure requirement title, mandatory status, and allowed file extension metadata.
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
          <FormField label="Requirement Title" htmlFor="chk-item-title" required error={errors.title?.message}>
            <Input
              id="chk-item-title"
              placeholder="Sales Register & Credit Notes (Monthly)"
              {...register('title')}
              error={errors.title}
            />
          </FormField>

          <FormField label="Instructions / Notes" htmlFor="chk-item-desc" error={errors.description?.message}>
            <textarea
              id="chk-item-desc"
              rows={2}
              placeholder="Specify period coverage or reconciliations required."
              {...register('description')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <FormField
            label="Accepted Document Formats"
            htmlFor="chk-item-formats"
            required
            error={errors.acceptedFormats?.message}
            hint="Configuration metadata using firm-whitelisted extensions only."
          >
            <Input id="chk-item-formats" {...register('acceptedFormats')} error={errors.acceptedFormats} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ALLOWED_DOCUMENT_FORMATS.map((ext) => {
                const active = selectedTokens.has(ext);
                return (
                  <button
                    key={ext}
                    type="button"
                    onClick={() => toggleFormatChip(ext)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-mono uppercase transition-colors ${
                      active
                        ? 'border-primary bg-indigo-50 text-primary font-semibold'
                        : 'border-line bg-slate-50 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    .{ext}
                  </button>
                );
              })}
            </div>
          </FormField>

          <label className="flex items-center gap-2 text-sm text-navy cursor-pointer">
            <input
              type="checkbox"
              {...register('isMandatory')}
              className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
            />
            <span>Mandatory requirement before filing preparation</span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save Item' : 'Add Item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
