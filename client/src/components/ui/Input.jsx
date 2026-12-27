import React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef(({ className, type = 'text', error, ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-10 w-full rounded-md border bg-surface px-3.5 py-2 text-[15px] text-navy placeholder:text-[#64748B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-secondary',
        error ? 'border-danger focus-visible:ring-danger' : 'border-line',
        className
      )}
      {...props}
    />
  );
});

Input.displayName = 'Input';

export function Label({ className, required, children, ...props }) {
  return (
    <label className={cn('mb-1.5 block text-sm font-semibold text-navy', className)} {...props}>
      {children}
      {required && <span className="ml-0.5 text-danger">*</span>}
    </label>
  );
}

export function FormField({ label, htmlFor, required, error, hint, children, className }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <Label htmlFor={htmlFor} required={required}>
          {label}
        </Label>
      )}
      {children}
      {error ? (
        <p className="text-[13px] font-medium text-danger">{error}</p>
      ) : hint ? (
        <p className="text-[13px] leading-relaxed text-secondary">{hint}</p>
      ) : null}
    </div>
  );
}
