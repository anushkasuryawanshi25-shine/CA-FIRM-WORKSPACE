import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { resetPasswordRequest, validateResetTokenRequest } from '@/api/auth.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { ErrorState, LoadingState } from '@/components/common/FeedbackStates';

const resetSchema = z
  .object({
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

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { clearAuthState } = useAuth();
  const token = (searchParams.get('token') || '').trim();

  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState('');
  const [tokenInfo, setTokenInfo] = useState(null);
  const [completed, setCompleted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const pwd = watch('newPassword') || '';
  const policyChecks = [
    {
      label: 'At least 10 characters (max 72 UTF-8 bytes)',
      met: pwd.length >= 10 && new TextEncoder().encode(pwd).length <= 72,
    },
    { label: 'Uppercase & lowercase letters', met: /[A-Z]/.test(pwd) && /[a-z]/.test(pwd) },
    { label: 'At least one number & special character', met: /[0-9]/.test(pwd) && /[^A-Za-z0-9]/.test(pwd) },
  ];

  const verifyToken = useCallback(async () => {
    if (!token || token.length < 16) {
      setTokenInfo({
        valid: false,
        status: 'INVALID',
        message: 'Password reset token is missing or invalid.',
      });
      setChecking(false);
      return;
    }

    setChecking(true);
    setCheckError('');
    try {
      const data = await validateResetTokenRequest(token);
      setTokenInfo(data);
    } catch (error) {
      setCheckError(error?.message || 'Unable to verify password reset link.');
    } finally {
      setChecking(false);
    }
  }, [token]);

  useEffect(() => {
    verifyToken();
  }, [verifyToken]);

  const onSubmit = async (values) => {
    setSubmitError('');
    try {
      await resetPasswordRequest({
        token,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });
      clearAuthState(false);
      setCompleted(true);
      toast.success('Password reset successfully. Please sign in.');
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1500);
    } catch (error) {
      setSubmitError(error?.message || 'Unable to reset password.');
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
        {checking ? (
          <LoadingState rows={3} className="border-0 p-0" />
        ) : checkError ? (
          <ErrorState title="Verification Error" message={checkError} onRetry={verifyToken} />
        ) : completed ? (
          <div className="text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-xl font-bold text-navy">Password Updated</h1>
            <p className="text-sm text-slate-600">
              Your password has been reset and all previous active sessions have been signed out.
            </p>
            <Button asChild variant="primary" size="lg" className="w-full">
              <Link to="/login">Continue to Sign In</Link>
            </Button>
          </div>
        ) : !tokenInfo?.valid ? (
          <div className="text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <StatusBadge variant="danger">{tokenInfo?.status || 'INVALID'}</StatusBadge>
              <h1 className="mt-3 font-display text-xl font-bold text-navy">Reset Link Unavailable</h1>
            </div>
            <p className="text-sm text-slate-600">
              {tokenInfo?.message || 'This password reset link is invalid or has expired.'}
            </p>
            <div className="flex flex-col gap-2">
              <Button asChild variant="primary" size="md" className="w-full">
                <Link to="/forgot-password">Request New Reset Link</Link>
              </Button>
              <Button asChild variant="outline" size="md" className="w-full">
                <Link to="/login">Return to Sign In</Link>
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-5">
              <h1 className="font-display text-xl font-bold tracking-tight text-navy">Set New Password</h1>
              <p className="mt-1.5 text-sm text-slate-500">
                Resetting password for{' '}
                <span className="font-medium text-navy">{tokenInfo.account?.fullName}</span> (
                <span className="font-mono text-xs">{tokenInfo.account?.maskedEmail}</span>).
              </p>
            </div>

            {submitError && (
              <div
                className="mb-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-danger-soft/70 px-3.5 py-2.5 text-xs text-red-900"
                role="alert"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-danger mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <FormField label="New Password" htmlFor="reset-password" required error={errors.newPassword?.message}>
                <div className="relative">
                  <Input
                    id="reset-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="pr-10"
                    error={Boolean(errors.newPassword)}
                    disabled={isSubmitting}
                    {...register('newPassword')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-navy focus:outline-none focus:ring-2 focus:ring-primary"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
                htmlFor="reset-confirm-password"
                required
                error={errors.confirmPassword?.message}
              >
                <Input
                  id="reset-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  error={Boolean(errors.confirmPassword)}
                  disabled={isSubmitting}
                  {...register('confirmPassword')}
                />
              </FormField>

              <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting}>
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {isSubmitting ? 'Resetting Password...' : 'Reset Password'}
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
