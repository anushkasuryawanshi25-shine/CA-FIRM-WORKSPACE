import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs sm:text-[12.5px] font-semibold leading-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        neutral: 'bg-slate-100 text-[#334155] border border-line',
        primary: 'bg-indigo-50 text-[#4338CA] border border-indigo-200',
        teal: 'bg-teal-light/80 text-teal border border-teal/30',
        success: 'bg-success-soft text-[#047857] border border-emerald-200',
        warning: 'bg-warning-soft text-[#B45309] border border-amber-300',
        danger: 'bg-danger-soft text-[#DC2626] border border-red-200',
        info: 'bg-[#EFF6FF] text-[#2563EB] border border-blue-200',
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
