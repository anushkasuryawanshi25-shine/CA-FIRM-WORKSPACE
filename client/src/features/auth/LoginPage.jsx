import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Clock, Eye, EyeOff, FileCheck2, FolderArchive, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { APP_BRAND } from '@/config/branding';
import { BrandMark } from '@/components/common/BrandMark';
import { LoginEcosystemIllustration } from './LoginEcosystemIllustration';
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

const FEATURE_HIGHLIGHTS = [
  {
    title: 'Role-Based Access',
    description: 'Scoped Admin, Staff & Client workspaces',
    icon: Users,
    iconColor: 'text-indigo-300',
  },
  {
    title: 'Document Versioning',
    description: 'Checksummed files & version history',
    icon: FolderArchive,
    iconColor: 'text-[#5EEAD4]',
  },
  {
    title: 'Filing Workflow Management',
    description: 'Checklists, stages & due dates',
    icon: FileCheck2,
    iconColor: 'text-[#5EEAD4]',
  },
  {
    title: 'Security & Audit Integrity',
    description: 'HttpOnly sessions, CSRF & audit logs',
    icon: ShieldCheck,
    iconColor: 'text-indigo-300',
  },
];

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
    <div className="min-h-screen bg-canvas lg:grid lg:h-screen lg:grid-cols-[55fr_45fr] lg:overflow-hidden">
      {/* Branded Left Panel — ~55% desktop width, single-screen fit with fallback scroll */}
      <section className="surface-dark-panel relative overflow-hidden bg-[#111827] bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#172033] text-[#E2E8F0] flex flex-col justify-between border-b border-[#334155] px-6 py-6 sm:px-10 lg:h-full lg:min-h-0 lg:border-b-0 lg:border-r lg:px-10 xl:px-14 lg:py-6">
        {/* Subtle atmospheric grid & ambient radial glows */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-indigo-600/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full bg-teal-600/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 shrink-0">
          <BrandMark tone="dark" size="lg" />
        </div>

        <div className="relative z-10 mt-4 lg:mt-3 min-h-0 lg:flex-1 lg:overflow-y-auto flex flex-col justify-center">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5EEAD4]">
              {APP_BRAND.formalTitle}
            </p>
            <h1 className="mt-1.5 font-display text-2xl sm:text-[28px] xl:text-[30px] font-bold tracking-tight text-white leading-[1.18]">
              Simplify compliance.
              <br />
              Connect your practice.
            </h1>
            <p className="mt-2 text-[14.5px] xl:text-[15px] text-[#CBD5E1] leading-snug">
              Manage clients, documents, compliance filings and professional workflows in one secure, connected workspace.
            </p>
          </div>

          <LoginEcosystemIllustration />

          <div className="hidden sm:grid grid-cols-2 gap-2.5 border-t border-[#334155] pt-3.5">
            {FEATURE_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-2.5 rounded-lg border border-[#334155]/70 bg-[#1E293B]/55 px-3 py-2"
                >
                  <div className={`mt-0.5 shrink-0 ${item.iconColor}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-white leading-snug">{item.title}</p>
                    <p className="mt-0.5 text-xs text-[#CBD5E1] leading-snug">{item.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 mt-3 pt-2.5 border-t border-[#334155] hidden shrink-0 lg:flex items-center justify-between text-xs text-[#94A3B8]">
          <span>Firm-provisioned accounts only</span>
          <span>HttpOnly session protection</span>
        </div>
      </section>

      {/* Focused Login Form Right Panel — ~45% desktop width, independently scrollable */}
      <main className="flex min-h-0 lg:h-full lg:overflow-y-auto overflow-x-hidden px-4 py-8 sm:px-8 lg:px-8 lg:py-8">
        <div className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-6 sm:p-8 shadow-card">
          <div className="mb-6">
            <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-navy">
              Sign in to workspace
            </h2>
            <p className="mt-1.5 text-[15px] text-secondary leading-relaxed">
              Enter the credentials provisioned by your CA firm administrator.
            </p>
          </div>

          {showSessionExpiredNotice && (
            <div
              className="mb-5 flex items-start gap-2.5 rounded-md border border-amber-300 bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning"
              role="status"
            >
              <Clock className="h-4 w-4 shrink-0 text-warning mt-0.5" aria-hidden="true" />
              <span>Your session expired or was signed out. Please sign in again to continue.</span>
            </div>
          )}

          {serverError && (
            <div
              className="mb-5 flex items-start gap-2.5 rounded-md border border-red-300 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger"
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
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-secondary hover:text-navy focus:outline-none focus:ring-2 focus:ring-primary"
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
                className="text-sm font-medium text-primary hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Forgot password?
              </Link>
            </div>
          </form>

          <p className="mt-6 border-t border-line-subtle pt-4 text-[13px] text-secondary leading-relaxed">
            Need account access or a password reset? Contact your firm administrator for provisioned credentials.
          </p>
        </div>
      </main>
    </div>
  );
}
