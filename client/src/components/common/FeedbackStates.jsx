import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';

export function Skeleton({ className }) {
  return <div className={cn('animate-pulse rounded-md bg-slate-200/80', className)} aria-hidden="true" />;
}

export function LoadingState({ rows = 4, className }) {
  return (
    <div
      className={cn('rounded-xl border border-line bg-surface p-5 space-y-3 shadow-card', className)}
      role="status"
      aria-label="Loading"
    >
      <Skeleton className="h-5 w-44" />
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="grid grid-cols-4 gap-4">
            <Skeleton className="h-4 col-span-1" />
            <Skeleton className="h-4 col-span-2" />
            <Skeleton className="h-4 col-span-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface px-6 py-12 text-center',
        className
      )}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-secondary">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h4 className="font-display text-base font-semibold text-navy">{title}</h4>
      {description && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', message, onRetry, className }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-red-300 bg-danger-soft/70 px-6 py-10 text-center',
        className
      )}
      role="alert"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h4 className="font-display text-base font-semibold text-navy">{title}</h4>
      {message && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-body">{message}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}
