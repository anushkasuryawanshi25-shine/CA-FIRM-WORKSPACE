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
import { ENTITY_TYPE_OPTIONS, buildClientPayload, clientFormSchema } from './clientConstants';

const EMPTY_DEFAULTS = {
  clientCode: '',
  legalName: '',
  tradeName: '',
  entityType: 'PRIVATE_LIMITED',
  pan: '',
  gstin: '',
  tan: '',
  cin: '',
  contactPerson: '',
  primaryEmail: '',
  primaryPhone: '',
  addressLine: '',
  city: '',
  state: '',
  pincode: '',
  onboardingDate: '',
  status: 'ONBOARDING',
  internalSummary: '',
};

export function ClientFormDialog({ open, onOpenChange, initialClient = null, onSubmitClient, submitting = false, serverError = null }) {
  const isEdit = Boolean(initialClient);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(clientFormSchema),
    defaultValues: EMPTY_DEFAULTS,
  });

  useEffect(() => {
    if (!open) return;
    if (initialClient) {
      reset({
        clientCode: initialClient.clientCode || '',
        legalName: initialClient.legalName || '',
        tradeName: initialClient.tradeName || '',
        entityType: initialClient.entityType || 'PRIVATE_LIMITED',
        pan: initialClient.pan || '',
        gstin: initialClient.gstin || '',
        tan: initialClient.tan || '',
        cin: initialClient.cin || '',
        contactPerson: initialClient.contactPerson || '',
        primaryEmail: initialClient.primaryEmail || '',
        primaryPhone: initialClient.primaryPhone || '',
        addressLine: initialClient.addressLine || '',
        city: initialClient.city || '',
        state: initialClient.state || '',
        pincode: initialClient.pincode || '',
        onboardingDate: initialClient.onboardingDate || '',
        status: initialClient.status === 'ACTIVE' ? 'ACTIVE' : 'ONBOARDING',
        internalSummary: initialClient.internalSummary || '',
      });
    } else {
      reset(EMPTY_DEFAULTS);
    }
  }, [open, initialClient, reset]);

  const handleFormSubmit = async (values) => {
    await onSubmitClient(buildClientPayload(values, !isEdit));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Client Profile' : 'Create Client Profile'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Update statutory, contact, and firm onboarding details for ${initialClient.legalName}.`
              : 'Register a new individual or business client entity in the firm directory.'}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/60 px-3 py-2 text-xs text-danger" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Client Code" htmlFor="client-code" required error={errors.clientCode?.message}>
              <Input id="client-code" placeholder="e.g. CA-ENT-001" {...register('clientCode')} error={errors.clientCode} />
            </FormField>

            <FormField label="Entity Type" htmlFor="client-entity-type" required error={errors.entityType?.message}>
              <select
                id="client-entity-type"
                {...register('entityType')}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Legal / Client Name" htmlFor="client-legal-name" required error={errors.legalName?.message}>
              <Input id="client-legal-name" placeholder="Apex Industrial Traders Pvt Ltd" {...register('legalName')} error={errors.legalName} />
            </FormField>

            <FormField label="Trade Name" htmlFor="client-trade-name" error={errors.tradeName?.message}>
              <Input id="client-trade-name" placeholder="Optional trading name" {...register('tradeName')} error={errors.tradeName} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="PAN" htmlFor="client-pan" error={errors.pan?.message} hint="10-character PAN (e.g. AABCA1234F)">
              <Input id="client-pan" placeholder="AABCA1234F" maxLength={10} {...register('pan')} error={errors.pan} />
            </FormField>

            <FormField label="GSTIN (Optional)" htmlFor="client-gstin" error={errors.gstin?.message} hint="Leave blank if not GST registered">
              <Input id="client-gstin" placeholder="27AABCA1234F1Z5" maxLength={15} {...register('gstin')} error={errors.gstin} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="TAN (Optional)" htmlFor="client-tan" error={errors.tan?.message}>
              <Input id="client-tan" placeholder="MUMT12345A" maxLength={10} {...register('tan')} error={errors.tan} />
            </FormField>

            <FormField label="CIN (Optional)" htmlFor="client-cin" error={errors.cin?.message}>
              <Input id="client-cin" placeholder="U12345MH2020PTC123456" maxLength={21} {...register('cin')} error={errors.cin} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Contact Person" htmlFor="client-contact-person" error={errors.contactPerson?.message}>
              <Input id="client-contact-person" placeholder="Authorized signatory / contact" {...register('contactPerson')} error={errors.contactPerson} />
            </FormField>

            <FormField label="Primary Email" htmlFor="client-primary-email" error={errors.primaryEmail?.message}>
              <Input id="client-primary-email" type="email" placeholder="accounts@client.example" {...register('primaryEmail')} error={errors.primaryEmail} />
            </FormField>

            <FormField label="Primary Phone" htmlFor="client-primary-phone" error={errors.primaryPhone?.message}>
              <Input id="client-primary-phone" placeholder="+91 9876543210" {...register('primaryPhone')} error={errors.primaryPhone} />
            </FormField>
          </div>

          <FormField label="Registered / Office Address" htmlFor="client-address" error={errors.addressLine?.message}>
            <Input id="client-address" placeholder="Street, suite, industrial estate" {...register('addressLine')} error={errors.addressLine} />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="City" htmlFor="client-city" error={errors.city?.message}>
              <Input id="client-city" placeholder="Mumbai" {...register('city')} error={errors.city} />
            </FormField>

            <FormField label="State" htmlFor="client-state" error={errors.state?.message}>
              <Input id="client-state" placeholder="Maharashtra" {...register('state')} error={errors.state} />
            </FormField>

            <FormField label="PIN Code" htmlFor="client-pincode" error={errors.pincode?.message}>
              <Input id="client-pincode" placeholder="400001" maxLength={6} {...register('pincode')} error={errors.pincode} />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Onboarding Date" htmlFor="client-onboarding-date" error={errors.onboardingDate?.message}>
              <Input id="client-onboarding-date" type="date" {...register('onboardingDate')} error={errors.onboardingDate} />
            </FormField>

            {!isEdit && (
              <FormField label="Initial Lifecycle Status" htmlFor="client-initial-status" error={errors.status?.message}>
                <select
                  id="client-initial-status"
                  {...register('status')}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <option value="ONBOARDING">ONBOARDING</option>
                  <option value="ACTIVE">ACTIVE</option>
                </select>
              </FormField>
            )}
          </div>

          <FormField
            label="Internal CA Remarks (Private to Admin & Assigned Staff)"
            htmlFor="client-internal-summary"
            error={errors.internalSummary?.message}
          >
            <textarea
              id="client-internal-summary"
              rows={3}
              placeholder="Internal notes on engagement scope, compliance cadence, or key tax obligations (never shown to client portal users)."
              {...register('internalSummary')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? 'Save Client Changes' : 'Create Client'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
