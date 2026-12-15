import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { changePasswordRequest } from '@/api/auth.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(72),
    newPassword: z
      .string()
      .min(10, 'Must be at least 10 characters')
      .max(72, 'Must not exceed 72 characters')
      .refine((v) => v.trim() === v, 'Cannot start or end with spaces')
      .refine((v) => new TextEncoder().encode(v).length <= 72, 'Must not exceed 72 UTF-8 bytes')
      .refine((v) => /[A-Z]/.test(v), 'Must include an uppercase letter')
      .refine((v) => /[a-z]/.test(v), 'Must include a lowercase letter')
      .refine((v) => /[0-9]/.test(v), 'Must include a number')
      .refine((v) => /[^A-Za-z0-9]/.test(v), 'Must include a special character'),
    confirmPassword: z.string().min(1, 'Please confirm your new password').max(72),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'New password and confirmation do not match',
  });

export function ChangePasswordPage() {
  const { clearAuthState } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  const newPwd = watch('newPassword') || '';
  const policyChecks = [
    { label: 'At least 10 characters (max 72 bytes)', met: newPwd.length >= 10 && new TextEncoder().encode(newPwd).length <= 72 },
    { label: 'Uppercase & lowercase letters', met: /[A-Z]/.test(newPwd) && /[a-z]/.test(newPwd) },
    { label: 'At least one number & special character', met: /[0-9]/.test(newPwd) && /[^A-Za-z0-9]/.test(newPwd) },
  ];

  const onSubmit = async (values) => {
    setServerError('');
    try {
      await changePasswordRequest(values);
      toast.success('Password updated. All active sessions have been signed out.');
      clearAuthState(false);
      navigate('/login', { replace: true });
    } catch (error) {
      setServerError(error?.message || 'Unable to update password.');
    }
  };

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Change Password</h1>
        <p className="mt-1 text-sm text-slate-500">
          Updating your password immediately revokes all active sessions across devices.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
              Account Security Credentials
            </CardTitle>
            <CardDescription>Choose a strong password that you do not reuse elsewhere.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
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
            <FormField
              label="Current Password"
              htmlFor="current-password"
              required
              error={errors.currentPassword?.message}
            >
              <div className="relative">
                <Input
                  id="current-password"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="pr-10"
                  error={Boolean(errors.currentPassword)}
                  disabled={isSubmitting}
                  {...register('currentPassword')}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-navy focus:outline-none focus:ring-2 focus:ring-primary"
                  aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </FormField>

            <FormField
              label="New Password"
              htmlFor="new-password"
              required
              error={errors.newPassword?.message}
            >
              <div className="relative">
                <Input
                  id="new-password"
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="pr-10"
                  error={Boolean(errors.newPassword)}
                  disabled={isSubmitting}
                  {...register('newPassword')}
                />
                <button
                  type="button"
                  onClick={() => setShowNew((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-navy focus:outline-none focus:ring-2 focus:ring-primary"
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </FormField>

            <ul className="rounded-md border border-line bg-slate-50 px-3.5 py-2.5 space-y-1.5">
              {policyChecks.map((rule) => (
                <li
                  key={rule.label}
                  className={`flex items-center gap-2 text-xs ${rule.met ? 'text-success font-medium' : 'text-slate-500'}`}
                >
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${rule.met ? 'text-success' : 'text-slate-300'}`}
                    aria-hidden="true"
                  />
                  <span>{rule.label}</span>
                </li>
              ))}
            </ul>

            <FormField
              label="Confirm New Password"
              htmlFor="confirm-password"
              required
              error={errors.confirmPassword?.message}
            >
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                error={Boolean(errors.confirmPassword)}
                disabled={isSubmitting}
                {...register('confirmPassword')}
              />
            </FormField>

            <div className="pt-2 flex justify-end">
              <Button type="submit" variant="primary" loading={isSubmitting}>
                {isSubmitting ? 'Updating Password...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
