import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { APP_BRAND } from '@/config/branding';

const SIZE_STYLES = {
  sm: {
    gap: 'gap-2.5',
    iconBox: 'h-8 w-8 rounded-md',
    icon: 'h-4 w-4',
    title: 'text-[15px]',
    tagline: 'text-xs',
  },
  md: {
    gap: 'gap-3',
    iconBox: 'h-10 w-10 rounded-lg shadow-sm',
    icon: 'h-5 w-5',
    title: 'text-lg',
    tagline: 'text-[13px]',
  },
  lg: {
    gap: 'gap-3',
    iconBox: 'h-11 w-11 rounded-lg shadow-sm',
    icon: 'h-6 w-6',
    title: 'text-xl',
    tagline: 'text-sm',
  },
};

const TONE_STYLES = {
  light: {
    title: 'text-[#0F172A]',
    tagline: 'text-[#475569]',
  },
  dark: {
    title: 'text-white',
    tagline: 'text-[#CBD5E1]',
  },
};

/**
 * Shared product brand identity lockup combining the shield mark,
 * bold application name ("CA Nexus"), and muted tagline ("One Platform. Connected Practice").
 * Supports explicit "light" and "dark" surface tones.
 */
export function BrandMark({
  tone = 'light',
  variant,
  size = 'sm',
  showTagline = true,
  className,
}) {
  const styles = SIZE_STYLES[size] || SIZE_STYLES.sm;
  const resolvedTone = variant || tone;
  const colors = TONE_STYLES[resolvedTone] || TONE_STYLES.light;

  return (
    <div className={cn('flex min-w-0 items-center', styles.gap, className)}>
      <div
        className={cn(
          'flex shrink-0 items-center justify-center bg-[#4F46E5] text-white',
          styles.iconBox
        )}
      >
        <ShieldCheck className={styles.icon} aria-hidden="true" />
      </div>
      <div className="min-w-0 leading-tight">
        <p
          className={cn(
            'font-display font-bold tracking-tight whitespace-nowrap',
            styles.title,
            colors.title
          )}
        >
          {APP_BRAND.name}
        </p>
        {showTagline && (
          <p
            className={cn(
              'whitespace-nowrap leading-snug',
              styles.tagline,
              colors.tagline
            )}
          >
            {APP_BRAND.tagline}
          </p>
        )}
      </div>
    </div>
  );
}
