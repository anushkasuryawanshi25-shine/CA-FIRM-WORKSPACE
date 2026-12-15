import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { forgotPasswordRequest } from '@/api/auth.api';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid work email address').max(191),
});

export function ForgotPasswordPage() {
  const [submittedMessage, setSubmittedMessage] = useState('');
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const data = await forgotPasswordRequest({ email: values.email });
      setSubmittedMessage(
        data?.message ||
          'If an eligible active account matches that email address, password recovery instructions have been prepared.'
      );
    } catch (error) {
      setServerError(error?.message || 'Unable to process recovery request. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white shadow-sm">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <p className="font-display text-base font-bold text-navy tracking-tight">CA Practice Hub</p>
          <p className="text-xs text-slate-500">Password Recovery</p>
        </div>
      </div>

      <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 sm:p-8 shadow-card">
        <div className="mb-6">
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Forgot password</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Enter your registered email address to request a single-use password reset link.
          </p>
        </div>

        {submittedMessage ? (
          <div className="space-y-4">
            <div
              className="flex items-start gap-2.5 rounded-md border border-green-200 bg-success-soft/70 px-3.5 py-3 text-xs text-green-950"
              role="status"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">{submittedMessage}</p>
                {import.meta.env.DEV && (
                  <p className="text-[11px] text-slate-600">
                    Development note: When no SMTP provider is configured, an Administrator can inspect generated
                    recovery links in the secured Development Outbox inside User Management.
                  </p>
                )}
              </div>
            </div>

            <Button asChild variant="outline" size="md" className="w-full">
              <Link to="/login">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Sign In
              </Link>
            </Button>
          </div>
        ) : (
          <>
            {serverError && (
              <div
                className="mb-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-danger-soft/70 px-3.5 py-2.5 text-xs text-red-900"
                role="alert"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-danger mt-0.5" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <FormField label="Registered Email" htmlFor="forgot-email" required error={errors.email?.message}>
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@firm-domain.com"
                  error={Boolean(errors.email)}
                  disabled={isSubmitting}
                  {...register('email')}
                />
              </FormField>

              <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                {isSubmitting ? 'Submitting Request...' : 'Request Reset Link'}
              </Button>
            </form>

            <div className="mt-6 border-t border-line pt-4">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary-hover"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Return to Sign In
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
