import React, { useState } from 'react';
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Activity, Briefcase, Building2, ClipboardCheck, FileCheck2, FolderArchive, FolderOpen, KeyRound, LayoutDashboard, ListTodo, LogOut, Menu, ShieldCheck, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn, getUserInitials } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthContext';
import { BrandMark } from '@/components/common/BrandMark';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

const ROLE_NAV_ITEMS = {
  ADMIN: [
    { to: '/admin', label: 'Admin Workspace', icon: LayoutDashboard, end: true },
    { to: '/admin/clients', label: 'Clients', icon: Building2, end: false },
    { to: '/admin/services', label: 'Services & Checklists', icon: ClipboardCheck, end: false },
    { to: '/admin/filings', label: 'Filings', icon: FileCheck2, end: false },
    { to: '/admin/document-requests', label: 'Document Requests', icon: FolderOpen, end: false },
    { to: '/admin/documents', label: 'Document Vault', icon: FolderArchive, end: false },
    { to: '/admin/tasks', label: 'Tasks', icon: ListTodo, end: false },
    { to: '/admin/staff', label: 'Staff Directory', icon: Briefcase, end: true },
    { to: '/admin/users', label: 'User Management', icon: Users, end: true },
    { to: '/change-password', label: 'Change Password', icon: KeyRound, end: true },
    { to: '/system/diagnostics', label: 'System Diagnostics', icon: Activity, end: true },
  ],
  STAFF: [
    { to: '/staff', label: 'Staff Workspace', icon: LayoutDashboard, end: true },
    { to: '/staff/clients', label: 'My Clients', icon: Building2, end: false },
    { to: '/staff/services', label: 'Services & Checklists', icon: ClipboardCheck, end: false },
    { to: '/staff/filings', label: 'Filings', icon: FileCheck2, end: false },
    { to: '/staff/document-requests', label: 'Document Requests', icon: FolderOpen, end: false },
    { to: '/staff/documents', label: 'Document Vault', icon: FolderArchive, end: false },
    { to: '/staff/tasks', label: 'Tasks', icon: ListTodo, end: false },
    { to: '/change-password', label: 'Change Password', icon: KeyRound, end: true },
  ],
  CLIENT: [
    { to: '/client', label: 'Client Workspace', icon: LayoutDashboard, end: true },
    { to: '/client/profile', label: 'My Organization', icon: Building2, end: false },
    { to: '/client/services', label: 'Enrolled Services', icon: Briefcase, end: false },
    { to: '/client/filings', label: 'My Filings', icon: FileCheck2, end: false },
    { to: '/client/document-requests', label: 'Document Requests', icon: FolderOpen, end: false },
    { to: '/client/documents', label: 'Document Vault', icon: FolderArchive, end: false },
    { to: '/change-password', label: 'Change Password', icon: KeyRound, end: true },
  ],
};

const ROLE_BADGE_VARIANT = {
  ADMIN: 'primary',
  STAFF: 'teal',
  CLIENT: 'neutral',
};

const WORKSPACE_HOME_META = {
  ADMIN: {
    title: 'Administrator / CA Workspace',
    icon: ShieldCheck,
    iconBox: 'bg-indigo-50 text-[#4F46E5] border-indigo-200/80',
  },
  STAFF: {
    title: 'Staff Operations Workspace',
    icon: Briefcase,
    iconBox: 'bg-teal-light/70 text-[#0F766E] border-teal/25',
  },
  CLIENT: {
    title: 'Client Compliance Portal',
    icon: Building2,
    iconBox: 'bg-indigo-50 text-[#4F46E5] border-indigo-200/80',
  },
};

const NESTED_ROUTE_SECTIONS = [
  { path: '/admin/clients/:id', title: 'Client Profile' },
  { path: '/admin/clients', title: 'Clients' },
  { path: '/admin/services/:serviceId/enrollments', title: 'Service Enrollments' },
  { path: '/admin/services', title: 'Services & Checklists' },
  { path: '/admin/checklists/:id', title: 'Checklist Template' },
  { path: '/admin/filings/:filingId', title: 'Filing Workspace' },
  { path: '/admin/filings', title: 'Filings' },
  { path: '/admin/document-requests/:requestId', title: 'Request Workspace' },
  { path: '/admin/document-requests', title: 'Document Requests' },
  { path: '/admin/documents/:documentId', title: 'Document Record' },
  { path: '/admin/documents', title: 'Document Vault' },
  { path: '/admin/tasks/:taskId', title: 'Task Details' },
  { path: '/admin/tasks', title: 'Tasks' },
  { path: '/admin/staff', title: 'Staff Directory' },
  { path: '/admin/users', title: 'User Management' },
  { path: '/system/diagnostics', title: 'System Diagnostics' },

  { path: '/staff/clients/:id', title: 'Client Profile' },
  { path: '/staff/clients', title: 'My Clients' },
  { path: '/staff/services/:serviceId/enrollments', title: 'Service Enrollments' },
  { path: '/staff/services', title: 'Services & Checklists' },
  { path: '/staff/checklists/:id', title: 'Checklist Template' },
  { path: '/staff/filings/:filingId', title: 'Filing Workspace' },
  { path: '/staff/filings', title: 'Filings' },
  { path: '/staff/document-requests/:requestId', title: 'Request Workspace' },
  { path: '/staff/document-requests', title: 'Document Requests' },
  { path: '/staff/documents/:documentId', title: 'Document Record' },
  { path: '/staff/documents', title: 'Document Vault' },
  { path: '/staff/tasks/:taskId', title: 'Task Details' },
  { path: '/staff/tasks', title: 'Tasks' },

  { path: '/client/profile', title: 'My Organization' },
  { path: '/client/services', title: 'Enrolled Services' },
  { path: '/client/filings/:filingId', title: 'Filing Status' },
  { path: '/client/filings', title: 'My Filings' },
  { path: '/client/document-requests/:requestId', title: 'Request Details' },
  { path: '/client/document-requests', title: 'Document Requests' },
  { path: '/client/documents/:documentId', title: 'Document Record' },
  { path: '/client/documents', title: 'Document Vault' },

  { path: '/change-password', title: 'Account Security' },
];

function resolveNestedSectionTitle(pathname) {
  const matched = NESTED_ROUTE_SECTIONS.find((route) =>
    matchPath({ path: route.path, end: true }, pathname)
  );
  return matched?.title || null;
}

export function WorkspaceShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = ROLE_NAV_ITEMS[user?.role] || [];
  const badgeVariant = ROLE_BADGE_VARIANT[user?.role] || 'neutral';
  const workspaceMeta = WORKSPACE_HOME_META[user?.role] || {
    title: 'Workspace',
    icon: LayoutDashboard,
    iconBox: 'bg-indigo-50 text-[#4F46E5] border-indigo-200/80',
  };
  const WorkspaceIcon = workspaceMeta.icon;
  const workspaceTitle = workspaceMeta.title;
  const nestedSection = resolveNestedSectionTitle(location.pathname);
  const initials = getUserInitials(user?.fullName);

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
    <div className="flex h-screen overflow-hidden bg-canvas">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-navy/45 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'surface-dark-panel fixed inset-y-0 left-0 z-40 flex h-full w-[276px] shrink-0 flex-col border-r border-[#334155] bg-[#111827] text-[#E2E8F0] transition-transform duration-150 ease-out lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#334155] px-4">
          <BrandMark tone="dark" size="sm" />
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="shrink-0 rounded-md p-1.5 text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
          <p className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end !== false}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'group flex items-center gap-3 rounded-md px-3 py-2.5 text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    isActive
                      ? 'bg-[#4F46E5] font-semibold text-white shadow-sm'
                      : 'font-medium text-[#E2E8F0] hover:bg-[#1E293B] hover:text-white'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={cn(
                        'h-[18px] w-[18px] shrink-0 transition-colors',
                        isActive ? 'text-white' : 'text-[#CBD5E1] group-hover:text-white'
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-[#334155] px-4 py-3.5 text-xs">
          <p className="text-sm font-semibold text-white truncate">{user?.fullName}</p>
          <p className="text-xs text-[#CBD5E1] truncate">{user?.email}</p>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-line bg-surface px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md border border-line p-1.5 text-body hover:bg-slate-50 lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <span
              className={cn(
                'hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                workspaceMeta.iconBox
              )}
              aria-hidden="true"
            >
              <WorkspaceIcon className="h-4 w-4" />
            </span>

            {nestedSection ? (
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden truncate text-[15px] font-medium text-[#475569] md:inline">
                  {workspaceTitle}
                </span>
                <span className="hidden text-[#CBD5E1] md:inline" aria-hidden="true">
                  /
                </span>
                <span className="truncate font-display text-[17px] sm:text-[18px] font-semibold tracking-tight text-[#0F172A]">
                  {nestedSection}
                </span>
              </div>
            ) : (
              <span className="truncate font-display text-[18px] sm:text-[19px] font-semibold tracking-[-0.01em] text-[#0F172A]">
                {workspaceTitle}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {user && (
              <div data-testid="topbar-user-profile" className="flex items-center gap-2.5">
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-xs font-semibold text-white ring-2 ring-indigo-100"
                  aria-hidden="true"
                >
                  {initials}
                </div>
                <span className="hidden max-w-[175px] truncate text-sm font-semibold text-[#0F172A] sm:inline">
                  {user.fullName}
                </span>
                <StatusBadge variant={badgeVariant}>{user.role}</StatusBadge>
              </div>
            )}
            <div className="hidden h-5 w-px bg-[#E2E8F0] sm:block" aria-hidden="true" />
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              loading={signingOut}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:px-6 sm:py-5">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
