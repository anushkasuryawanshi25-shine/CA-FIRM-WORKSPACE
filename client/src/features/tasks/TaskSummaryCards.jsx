import React from 'react';
import { AlertOctagon, CheckCircle2, Clock3, ListTodo } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';

export function TaskSummaryCards({ counts = {}, scopeLabel = 'Across accessible scope' }) {
  const cards = [
    {
      label: 'Total Tasks',
      value: counts.total ?? 0,
      helper: scopeLabel,
      icon: ListTodo,
      accent: 'text-navy',
    },
    {
      label: 'Open Tasks',
      value: counts.open ?? 0,
      helper: `${counts.todo ?? 0} To Do • ${counts.inProgress ?? 0} In Progress`,
      icon: Clock3,
      accent: 'text-primary',
    },
    {
      label: 'Blocked / Overdue',
      value: `${counts.blocked ?? 0} / ${counts.overdue ?? 0}`,
      helper: 'Blocked • Overdue open tasks',
      icon: AlertOctagon,
      accent: (counts.blocked ?? 0) > 0 || (counts.overdue ?? 0) > 0 ? 'text-danger' : 'text-navy',
    },
    {
      label: 'Done & Completion',
      value: `${counts.done ?? 0} (${counts.completionPercentage ?? 0}%)`,
      helper: `${counts.cancelled ?? 0} cancelled excluded`,
      icon: CheckCircle2,
      accent: 'text-teal',
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.label}>
            <CardContent className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary">{card.label}</p>
                <p className={`mt-1.5 font-display text-[26px] sm:text-[28px] leading-tight font-bold tabular-nums ${card.accent}`}>
                  {card.value}
                </p>
                <p className="mt-1 text-[13px] leading-snug text-secondary">{card.helper}</p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-body">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
