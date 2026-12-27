import React from 'react';
import { cn } from '@/lib/utils';
import { Card, CardContent } from '@/components/ui/Card';

const INTERNAL_CARD_DEFS = [
  { key: 'total', label: 'Total Filings', tone: 'text-navy' },
  { key: 'active', label: 'Active Pipeline', tone: 'text-primary' },
  { key: 'awaitingDocuments', label: 'Awaiting Docs', tone: 'text-warning' },
  { key: 'underReview', label: 'Under CA Review', tone: 'text-teal' },
  { key: 'overdue', label: 'Overdue', tone: 'text-danger' },
  { key: 'dueWithinSevenDays', label: 'Due ≤ 7 Days', tone: 'text-warning' },
  { key: 'completed', label: 'Completed', tone: 'text-success' },
];

const CLIENT_CARD_DEFS = [
  { key: 'total', label: 'Total Filings', tone: 'text-navy' },
  { key: 'active', label: 'In Progress', tone: 'text-primary' },
  { key: 'overdue', label: 'Overdue', tone: 'text-danger' },
  { key: 'dueWithinSevenDays', label: 'Due ≤ 7 Days', tone: 'text-warning' },
  { key: 'completed', label: 'Completed', tone: 'text-success' },
];

export function FilingSummaryCards({ counts, countsScope, role = 'ADMIN' }) {
  const safeCounts = counts || {
    total: 0,
    active: 0,
    awaitingDocuments: 0,
    underReview: 0,
    overdue: 0,
    dueWithinSevenDays: 0,
    completed: 0,
  };

  const defs = role === 'CLIENT' ? CLIENT_CARD_DEFS : INTERNAL_CARD_DEFS;
  const scopeText =
    countsScope === 'AUTHORIZED_CLIENT_SCOPE'
      ? 'Summary totals reflect all filings for this client.'
      : role === 'ADMIN'
        ? 'Summary totals reflect all firm-wide filings across active and historical records.'
        : role === 'STAFF'
          ? 'Summary totals reflect filings across your actively assigned clients.'
          : 'Summary totals reflect all filings belonging to your linked organization.';

  return (
    <div className="space-y-1.5">
      <div
        className={cn(
          'grid gap-3',
          role === 'CLIENT' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'
        )}
      >
        {defs.map((card) => (
          <Card key={card.key}>
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-secondary">{card.label}</p>
              <p className={cn('mt-1.5 font-display text-2xl sm:text-[28px] leading-tight font-bold tabular-nums', card.tone)}>
                {Number(safeCounts[card.key] ?? 0)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-[13px] text-secondary">{scopeText}</p>
    </div>
  );
}
