import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { WorkspaceDocumentSummaryCard } from '@/features/documents/WorkspaceDocumentSummaryCard';
import { DashboardHeader } from '@/components/common/DashboardHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

const ROLE_TITLES = {
  ADMIN: 'Administrator / CA Workspace',
  STAFF: 'Staff Operations Workspace',
  CLIENT: 'Client Compliance Portal',
};

const ROLE_DESCRIPTIONS = {
  ADMIN: "Oversee your firm's clients, compliance filings, documents and team operations.",
  STAFF: 'Manage your clients, filings, documents and daily tasks in one place.',
  CLIENT: 'Track your compliance filings, submit documents and manage your organization.',
};

export function WorkspaceHomePage() {
  const { user, logoutAll } = useAuth();
  const navigate = useNavigate();
  const [revokingAll, setRevokingAll] = useState(false);

  const handleLogoutAll = async () => {
    setRevokingAll(true);
    try {
      await logoutAll();
      toast.success('All active sessions have been revoked');
      navigate('/login', { replace: true });
    } catch (error) {
      toast.error(error?.message || 'Failed to revoke sessions');
    } finally {
      setRevokingAll(false);
    }
  };

  const formattedLastLogin = user?.lastLoginAt
    ? new Date(user.lastLoginAt).toLocaleString()
    : 'Current session';

  const greeting = user?.fullName
    ? `Welcome back, ${user.fullName}`
    : ROLE_TITLES[user?.role] || 'Workspace';

  return (
    <div className="space-y-4">
      <DashboardHeader
        greeting={greeting}
        description={ROLE_DESCRIPTIONS[user?.role] || ROLE_DESCRIPTIONS.STAFF}
      />

      <WorkspaceDocumentSummaryCard role={user?.role} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                Authenticated Account
              </CardTitle>
              <CardDescription>Active workspace account and recent sign-in summary</CardDescription>
            </div>
            <StatusBadge variant="success" dot>
              {user?.status}
            </StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
              <span className="text-secondary">Full Name</span>
              <span className="font-semibold text-navy">{user?.fullName}</span>
            </div>
            <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
              <span className="text-secondary">Email</span>
              <span className="font-semibold text-navy">{user?.email}</span>
            </div>
            <div className="flex justify-between gap-4 py-1.5 border-b border-line-subtle">
              <span className="text-secondary">Role</span>
              <span className="font-semibold text-navy">{user?.role}</span>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <span className="text-secondary">Last Sign-In</span>
              <span className="font-semibold text-navy tabular-nums">{formattedLastLogin}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-[18px] w-[18px] text-teal" aria-hidden="true" />
                Session &amp; Security Controls
              </CardTitle>
              <CardDescription>Active session protection, role enforcement, and document controls</CardDescription>
            </div>
            <StatusBadge variant="teal">ACTIVE</StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm leading-relaxed text-body">
            <p className="py-1.5 border-b border-line-subtle">
              Authentication uses short-lived <code className="font-mono text-[13px] font-medium text-navy">HttpOnly</code> JWT access cookies
              paired with single-use rotating refresh tokens stored as SHA-256 hashes in MySQL.
            </p>
            <p className="py-1.5 border-b border-line-subtle">
              State-changing API requests are guarded by double-submit CSRF verification and server-side RBAC.
            </p>
            <p className="py-1.5 text-secondary">
              Client profiles, staff assignments, service catalogs, checklist templates, client-service enrollments,
              filing lifecycle workflows, internal task tracking, and document collection, verification, and vault
              workflows are active.
            </p>
            <div className="flex flex-col gap-3 border-t border-line-subtle pt-3.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[13px] text-secondary">
                Sign out from all active devices and revoke all refresh sessions.
              </span>
              <Button variant="secondary" size="md" onClick={handleLogoutAll} loading={revokingAll} className="shrink-0">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Revoke All Sessions
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
