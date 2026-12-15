import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Activity, Menu, ShieldCheck, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  {
    to: '/',
    label: 'System Readiness',
    icon: Activity,
  },
];

export function WorkspaceShell() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-navy/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-60 flex flex-col border-r border-slate-800 bg-navy text-slate-200 transition-transform duration-150 ease-out lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <p className="font-display text-sm font-bold text-white tracking-tight">CA Practice Hub</p>
              <p className="text-[11px] text-slate-400">Compliance Operations</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary Navigation">
          <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Foundation
          </p>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors duration-150',
                    isActive
                      ? 'bg-primary text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 px-4 py-3 text-[11px] text-slate-400">
          <p className="font-medium text-slate-300">Phase 1 Foundation</p>
          <p>Auth &amp; business modules open in Phase 2+</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md border border-line p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="truncate font-display text-sm font-semibold text-navy">
              Digital Document &amp; Filing Tracking System
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
            <span className="hidden sm:inline">Environment:</span>
            <span className="rounded-full border border-line bg-slate-50 px-2.5 py-0.5 font-medium text-navy">
              {import.meta.env.MODE}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
