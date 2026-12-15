import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide whitespace-nowrap',
  {
    variants: {
      variant: {
        neutral: 'bg-slate-100 text-slate-700 border border-slate-200',
        primary: 'bg-indigo-50 text-primary border border-indigo-200',
        teal: 'bg-teal-light/60 text-teal border border-teal/20',
        success: 'bg-success-soft text-success border border-green-200',
        warning: 'bg-warning-soft text-warning border border-amber-200',
        danger: 'bg-danger-soft text-danger border border-red-200',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  }
);

export function StatusBadge({ variant, dot = false, className, children }) {
  return (
    <span className={cn(badgeVariants({ variant }), className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}
