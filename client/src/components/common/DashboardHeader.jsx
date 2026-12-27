import React from 'react';

/**
 * Compact, borderless dashboard welcome header with subtle indigo vertical accent,
 * understated "WORKSPACE OVERVIEW" eyebrow, refined 600-weight greeting, and concise description.
 */
export function DashboardHeader({ greeting, description, eyebrow = 'Workspace Overview' }) {
  return (
    <section className="border-l-[3px] border-[#4F46E5] pl-4 py-0.5">
      <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#4F46E5]">
        {eyebrow}
      </p>
      <h1 className="mt-1 font-display text-[26px] sm:text-[29px] leading-[1.2] font-semibold tracking-[-0.015em] text-[#0F172A]">
        {greeting}
      </h1>
      {description && (
        <p className="mt-1.5 max-w-3xl text-[15px] sm:text-base leading-relaxed text-[#475569]">
          {description}
        </p>
      )}
    </section>
  );
}
