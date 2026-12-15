import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Clock, Eye, EyeOff, FileCheck2, Lock, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { getSafeRedirectPath } from '@/lib/redirects';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid work email address').max(191),
  password: z
    .string()
    .min(1, 'Password is required')
    .max(72, 'Password must not exceed 72 characters')
    .refine((val) => new TextEncoder().encode(val).length <= 72, {
      message: 'Password must not exceed 72 bytes',
    }),
});

export function LoginPage() {
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');

  const showSessionExpiredNotice = sessionExpired || searchParams.get('reason') === 'session_expired';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const user = await login(values);
      toast.success(`Signed in as ${user.fullName}`);
      const targetPath = getSafeRedirectPath(location.state?.from, user.role);
      navigate(targetPath, { replace: true });
    } catch (error) {
      setServerError(error?.message || 'Unable to sign in. Please verify your credentials.');
    }
  };

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-12">
      {/* Branded Left Panel */}
      <section className="bg-navy text-slate-100 lg:col-span-5 flex flex-col justify-between px-6 py-8 sm:px-10 lg:px-12 lg:py-12 border-b border-slate-800 lg:border-b-0 lg:border-r">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-base font-bold text-white tracking-tight">CA Practice Hub</p>
              <p className="text-xs text-slate-400">Digital Document &amp; Filing Tracking</p>
            </div>
          </div>

          <div className="mt-10 lg:mt-16 max-w-md">
            <p className="text-xs font-semibold uppercase tracking-widest text-teal">
              Practice Operations Platform
            </p>
            <h1 className="mt-3 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-snug">
              Centralized compliance control for Chartered Accountancy firms.
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Manage client document collection, filing preparation stages, partner reviews, statutory deadlines,
              and audit evidence in one accountable workspace.
            </p>
          </div>

          <ul className="mt-8 space-y-4 max-w-md border-t border-slate-800 pt-8 hidden sm:block">
            <li className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-800 text-teal">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Role-Scoped Access</p>
                <p className="text-xs text-slate-400">
                  Dedicated workspaces for Firm Admins, Assigned Staff, and Client Representatives.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-800 text-teal">
                <FileCheck2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Verified Filing Governance</p>
                <p className="text-xs text-slate-400">
                  Server-enforced workflow transitions, document versioning, and acknowledgement tracking.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-800 text-teal">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Session &amp; Audit Integrity</p>
                <p className="text-xs text-slate-400">
                  HttpOnly cookie authentication, rotating refresh tokens, CSRF checks, and audit logging.
                </p>
              </div>
            </li>
          </ul>
        </div>

        <div className="mt-8 pt-6 border-t border-slate-800 hidden lg:flex items-center justify-between text-xs text-slate-400">
          <span>Firm-provisioned accounts only</span>
          <span>Encrypted session transport</span>
        </div>
      </section>

      {/* Focused Login Form Right Panel */}
      <main className="lg:col-span-7 flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 sm:p-8 shadow-card">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-navy">Sign in to workspace</h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Enter the credentials provisioned by your CA firm administrator.
            </p>
          </div>

          {showSessionExpiredNotice && (
            <div
              className="mb-5 flex items-start gap-2.5 rounded-md border border-amber-200 bg-warning-soft/70 px-3.5 py-2.5 text-xs text-amber-900"
              role="status"
            >
              <Clock className="h-4 w-4 shrink-0 text-warning mt-0.5" aria-hidden="true" />
              <span>Your session expired or was signed out. Please sign in again to continue.</span>
            </div>
          )}

          {serverError && (
            <div
              className="mb-5 flex items-start gap-2.5 rounded-md border border-red-200 bg-danger-soft/70 px-3.5 py-2.5 text-xs text-red-900"
              role="alert"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-danger mt-0.5" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <FormField
              label="Work Email"
              htmlFor="login-email"
              required
              error={errors.email?.message}
            >
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="name@firm-domain.com"
                error={Boolean(errors.email)}
                disabled={isSubmitting}
                {...register('email')}
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="login-password"
              required
              error={errors.password?.message}
            >
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="pr-10"
                  error={Boolean(errors.password)}
                  disabled={isSubmitting}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-navy focus:outline-none focus:ring-2 focus:ring-primary"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </FormField>

            <Button type="submit" variant="primary" size="lg" className="w-full mt-2" loading={isSubmitting}>
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>

            <div className="flex items-center justify-end pt-1">
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-primary hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Forgot password?
              </Link>
            </div>
          </form>

          <p className="mt-6 border-t border-line pt-4 text-xs text-slate-500 leading-relaxed">
            Need account access or a password reset? Contact your firm administrator for provisioned credentials.
          </p>
        </div>
      </main>
    </div>
  );
}
