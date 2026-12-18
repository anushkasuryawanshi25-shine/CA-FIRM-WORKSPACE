import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, Briefcase, Building2, ClipboardCheck, FileCheck2, FolderArchive, FolderOpen, KeyRound, ListTodo, LogOut, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { WorkspaceDocumentSummaryCard } from '@/features/documents/WorkspaceDocumentSummaryCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

const ROLE_TITLES = {
  ADMIN: 'Administrator / CA Workspace',
  STAFF: 'Staff Operations Workspace',
  CLIENT: 'Client Compliance Portal',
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">
            {ROLE_TITLES[user?.role] || 'Workspace'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-navy">{user?.fullName}</span> ({user?.email}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="outline" size="md">
            <Link to="/change-password">
              <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Change Password
            </Link>
          </Button>
          {user?.role === 'ADMIN' && (
            <>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/clients">
                  <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                  Clients
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/services">
                  <ClipboardCheck className="h-4 w-4 text-teal" aria-hidden="true" />
                  Services &amp; Checklists
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/filings">
                  <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
                  Filings
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/document-requests">
                  <FolderOpen className="h-4 w-4 text-teal" aria-hidden="true" />
                  Document Requests
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/documents">
                  <FolderArchive className="h-4 w-4 text-primary" aria-hidden="true" />
                  Document Vault
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/tasks">
                  <ListTodo className="h-4 w-4 text-teal" aria-hidden="true" />
                  Tasks
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/staff">
                  <Briefcase className="h-4 w-4 text-teal" aria-hidden="true" />
                  Staff Directory
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/admin/users">
                  <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                  Manage Users
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/system/diagnostics">
                  <Activity className="h-4 w-4 text-teal" aria-hidden="true" />
                  System Diagnostics
                </Link>
              </Button>
            </>
          )}
          {user?.role === 'STAFF' && (
            <>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/clients">
                  <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                  My Assigned Clients
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/services">
                  <ClipboardCheck className="h-4 w-4 text-teal" aria-hidden="true" />
                  Services &amp; Checklists
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/filings">
                  <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
                  Filings
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/document-requests">
                  <FolderOpen className="h-4 w-4 text-teal" aria-hidden="true" />
                  Document Requests
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/documents">
                  <FolderArchive className="h-4 w-4 text-primary" aria-hidden="true" />
                  Document Vault
                </Link>
              </Button>
              <Button asChild variant="outline" size="md">
                <Link to="/staff/tasks">
                  <ListTodo className="h-4 w-4 text-teal" aria-hidden="true" />
                  Tasks
                </Link>
              </Button>
            </>
          )}
          <Button variant="secondary" size="md" onClick={handleLogoutAll} loading={revokingAll}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Revoke All Sessions
          </Button>
        </div>
      </div>

      <WorkspaceDocumentSummaryCard role={user?.role} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                Authenticated Account
              </CardTitle>
              <CardDescription>Verified live via /api/v1/auth/me</CardDescription>
            </div>
            <StatusBadge variant="success" dot>
              {user?.status}
            </StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-line">
              <span className="text-slate-500">Full Name</span>
              <span className="font-medium text-navy">{user?.fullName}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-line">
              <span className="text-slate-500">Email</span>
              <span className="font-medium text-navy">{user?.email}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-line">
              <span className="text-slate-500">Role</span>
              <span className="font-medium text-navy">{user?.role}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Last Sign-In</span>
              <span className="font-medium text-navy tabular-nums">{formattedLastLogin}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal" aria-hidden="true" />
                Session &amp; Security Controls
              </CardTitle>
              <CardDescription>Phase 2A active protection summary</CardDescription>
            </div>
            <StatusBadge variant="teal">ACTIVE</StatusBadge>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600">
            <p className="py-1 border-b border-line">
              Authentication uses short-lived <code className="font-mono text-navy">HttpOnly</code> JWT access cookies
              paired with single-use rotating refresh tokens stored as SHA-256 hashes in MySQL.
            </p>
            <p className="py-1 border-b border-line">
              State-changing API requests are guarded by double-submit CSRF verification and server-side RBAC.
            </p>
            <p className="py-1 text-slate-500">
              Client profiles, staff assignments, service catalogs, checklist templates, client-service enrollments,
              filing lifecycle workflows, and internal task tracking are active. Document collection and verification
              workflows will be added in subsequent phases.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
