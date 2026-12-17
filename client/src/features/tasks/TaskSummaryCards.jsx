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
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${card.accent}`}>
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{card.helper}</p>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
