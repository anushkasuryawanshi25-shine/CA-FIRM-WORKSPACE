import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Briefcase, Building2, FileCheck2, FolderArchive, FolderOpen, KeyRound, LayoutDashboard, LogOut, Menu, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthContext';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export function ClientShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      toast.success('Signed out successfully');
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="font-display text-sm font-bold text-navy tracking-tight">CA Practice Hub</span>
            </div>

            <nav className="hidden sm:flex items-center gap-1" aria-label="Client Navigation">
              <NavLink
                to="/client"
                end
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                Portal Overview
              </NavLink>
              <NavLink
                to="/client/profile"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                My Organization
              </NavLink>
              <NavLink
                to="/client/services"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                Enrolled Services
              </NavLink>
              <NavLink
                to="/client/filings"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                My Filings
              </NavLink>
              <NavLink
                to="/client/document-requests"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Document Requests
              </NavLink>
              <NavLink
                to="/client/documents"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
                Document Vault
              </NavLink>
              <NavLink
                to="/change-password"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                  )
                }
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Change Password
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <StatusBadge variant="neutral">{user?.role}</StatusBadge>
            <Button variant="outline" size="sm" onClick={handleLogout} loading={signingOut}>
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label="Toggle client portal menu"
              aria-expanded={mobileNavOpen}
              className="sm:hidden rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-navy"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav className="sm:hidden border-t border-line bg-surface px-4 py-2 space-y-1" aria-label="Client Mobile Navigation">
            <NavLink to="/client" end onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              Portal Overview
            </NavLink>
            <NavLink to="/client/profile" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              My Organization
            </NavLink>
            <NavLink to="/client/services" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              Enrolled Services
            </NavLink>
            <NavLink to="/client/filings" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              My Filings
            </NavLink>
            <NavLink to="/client/document-requests" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              Document Requests
            </NavLink>
            <NavLink to="/client/documents" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              Document Vault
            </NavLink>
            <NavLink to="/change-password" onClick={() => setMobileNavOpen(false)} className="block rounded-md px-3 py-1.5 text-xs font-medium text-navy hover:bg-slate-100">
              Change Password
            </NavLink>
          </nav>
        )}
      </header>

      <main className="flex-1 px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
