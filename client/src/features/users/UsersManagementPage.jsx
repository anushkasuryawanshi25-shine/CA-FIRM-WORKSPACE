import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Check,
  Copy,
  Edit3,
  Inbox,
  MailCheck,
  RefreshCw,
  Search,
  ShieldOff,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  clearDevOutboxRequest,
  createUserRequest,
  fetchDevOutboxRequest,
  fetchUserDetailsRequest,
  fetchUsersRequest,
  resendActivationRequest,
  updateUserRequest,
  updateUserStatusRequest,
} from '@/api/users.api';
import { invalidateUserAndStaffQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';

const ROLE_BADGE = {
  ADMIN: 'primary',
  STAFF: 'teal',
  CLIENT: 'neutral',
};

const STATUS_BADGE = {
  ACTIVE: 'success',
  PENDING_ACTIVATION: 'warning',
  SUSPENDED: 'danger',
  INACTIVE: 'neutral',
};

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Valid email is required').max(191),
  phone: z.string().trim().max(30).optional(),
  designation: z.string().trim().min(2, 'Designation is required').max(100),
  department: z.string().trim().max(100).optional(),
  employeeCode: z.string().trim().max(40).optional(),
});

const createClientSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Valid email is required').max(191),
  phone: z.string().trim().max(30).optional(),
});

const editUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z.string().trim().max(30).optional(),
  designation: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  employeeCode: z.string().trim().max(40).optional(),
  isAvailable: z.boolean().optional(),
});

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function UsersManagementPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [createRole, setCreateRole] = useState(null); // 'STAFF' | 'CLIENT' | null
  const [editingUser, setEditingUser] = useState(null);
  const [statusConfirmTarget, setStatusConfirmTarget] = useState(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [resendingId, setResendingId] = useState(null);
  const [devBanner, setDevBanner] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [showDevOutbox, setShowDevOutbox] = useState(false);

  const usersQuery = useQuery({
    queryKey: ['users', { page, search, role: roleFilter, status: statusFilter }],
    queryFn: () =>
      fetchUsersRequest({
        page,
        limit: 15,
        search,
        role: roleFilter,
        status: statusFilter,
      }),
  });

  const devOutboxQuery = useQuery({
    queryKey: ['dev', 'outbox'],
    queryFn: fetchDevOutboxRequest,
    enabled: Boolean(import.meta.env.DEV && showDevOutbox),
    retry: false,
  });

  const refreshAll = async () => {
    await invalidateUserAndStaffQueries(queryClient);
  };

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      toast.success('Link copied to clipboard');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error('Unable to copy automatically — select and copy manually');
    }
  };

  const handleResendActivation = async (target) => {
    setResendingId(target.id);
    try {
      const data = await resendActivationRequest(target.id);
      toast.success(`Activation invitation reissued for ${target.email}`);
      if (data?.invitation?.devActivationUrl) {
        setDevBanner({
          email: target.email,
          url: data.invitation.devActivationUrl,
          expiresAt: data.invitation.expiresAt,
        });
      }
      await refreshAll();
    } catch (error) {
      toast.error(error?.message || 'Failed to reissue activation link');
    } finally {
      setResendingId(null);
    }
  };

  const handleOpenEdit = async (row) => {
    try {
      const fresh = await fetchUserDetailsRequest(row.id);
      setEditingUser(fresh);
    } catch (error) {
      toast.error(error?.message || 'Failed to load user details');
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusConfirmTarget) return;
    setStatusSubmitting(true);
    const nextStatus =
      statusConfirmTarget.status === 'ACTIVE'
        ? 'SUSPENDED'
        : statusConfirmTarget.hasPassword === false
          ? 'PENDING_ACTIVATION'
          : 'ACTIVE';
    try {
      await updateUserStatusRequest(statusConfirmTarget.id, { status: nextStatus });
      toast.success(
        nextStatus === 'ACTIVE'
          ? `${statusConfirmTarget.fullName} has been re-enabled`
          : nextStatus === 'PENDING_ACTIVATION'
            ? `${statusConfirmTarget.fullName} restored to Pending Activation (activation required before sign-in)`
            : `${statusConfirmTarget.fullName} has been disabled and all active sessions revoked`
      );
      setStatusConfirmTarget(null);
      await refreshAll();
    } catch (error) {
      toast.error(error?.message || 'Failed to update account status');
    } finally {
      setStatusSubmitting(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const users = usersQuery.data?.users || [];
  const meta = usersQuery.data?.meta || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">User Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            Provision Staff and Client accounts, manage activation invitations, and control account access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {import.meta.env.DEV && (
            <Button
              variant="outline"
              size="md"
              onClick={() => setShowDevOutbox((prev) => !prev)}
            >
              <Inbox className="h-4 w-4 text-slate-500" aria-hidden="true" />
              {showDevOutbox ? 'Hide Dev Outbox' : 'Dev Outbox'}
            </Button>
          )}
          <Button variant="outline" size="md" onClick={() => setCreateRole('CLIENT')}>
            <UserPlus className="h-4 w-4 text-teal" aria-hidden="true" />
            Create Client User
          </Button>
          <Button variant="primary" size="md" onClick={() => setCreateRole('STAFF')}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Create Staff Account
          </Button>
        </div>
      </div>

      {devBanner && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-navy space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-primary">
              Development Activation Link Generated for {devBanner.email} (No Email Sent — SMTP Not Configured)
            </p>
            <Button variant="ghost" size="sm" onClick={() => setDevBanner(null)}>
              Dismiss
            </Button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded border border-indigo-200 bg-white px-3 py-1.5 font-mono text-[11px] text-navy">
              {devBanner.url}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleCopy(devBanner.url, 'banner')}
            >
              {copiedId === 'banner' ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              Copy Link
            </Button>
          </div>
        </div>
      )}

      {import.meta.env.DEV && showDevOutbox && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Inbox className="h-4 w-4 text-primary" aria-hidden="true" />
                Development Delivery Outbox
              </CardTitle>
              <CardDescription>
                Development-only in-memory capture of activation and password-recovery links when no SMTP provider is configured.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => devOutboxQuery.refetch()} loading={devOutboxQuery.isFetching}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await clearDevOutboxRequest();
                  await devOutboxQuery.refetch();
                  toast.success('Dev outbox cleared');
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {devOutboxQuery.isLoading ? (
              <LoadingState rows={2} className="border-0 p-0" />
            ) : devOutboxQuery.isError ? (
              <p className="text-xs text-slate-500">
                Dev outbox is disabled (SMTP configured or non-development mode).
              </p>
            ) : (devOutboxQuery.data?.messages || []).length === 0 ? (
              <p className="text-xs text-slate-500">No development messages captured yet in this server run.</p>
            ) : (
              <div className="space-y-2">
                {devOutboxQuery.data.messages.map((msg) => (
                  <div key={msg.id} className="rounded-md border border-line bg-slate-50 p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge variant={msg.type === 'ACTIVATION' ? 'primary' : 'warning'}>
                          {msg.type}
                        </StatusBadge>
                        <span className="font-medium text-navy">{msg.recipientEmail}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums">{formatDate(msg.createdAt)}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <code className="flex-1 overflow-x-auto rounded border border-line bg-white px-2.5 py-1 font-mono text-[11px] text-navy">
                        {msg.actionUrl}
                      </code>
                      <Button variant="outline" size="sm" onClick={() => handleCopy(msg.actionUrl, msg.id)}>
                        {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                        Copy
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Filters & Search */}
      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by full name or email..."
                className="pl-9"
                aria-label="Search users"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => {
                  setPage(1);
                  setRoleFilter(e.target.value);
                }}
                aria-label="Filter by role"
                className="h-9 rounded-md border border-line bg-surface px-3 text-xs font-medium text-navy focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="ALL">All Roles</option>
                <option value="ADMIN">Admin</option>
                <option value="STAFF">Staff</option>
                <option value="CLIENT">Client</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setPage(1);
                  setStatusFilter(e.target.value);
                }}
                aria-label="Filter by status"
                className="h-9 rounded-md border border-line bg-surface px-3 text-xs font-medium text-navy focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="PENDING_ACTIVATION">Pending Activation</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="INACTIVE">Inactive</option>
              </select>

              <Button type="submit" variant="outline" size="md">
                Search
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={refreshAll}
                loading={usersQuery.isFetching}
                aria-label="Refresh users"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Users Table */}
      {usersQuery.isLoading ? (
        <LoadingState rows={5} />
      ) : usersQuery.isError ? (
        <ErrorState
          title="Unable to Load Users"
          message={usersQuery.error?.message || 'Failed to retrieve user accounts'}
          onRetry={refreshAll}
        />
      ) : users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No matching user accounts"
          description="Adjust your search or filters, or provision a new Staff or Client account."
          action={
            <Button variant="primary" size="sm" onClick={() => setCreateRole('STAFF')}>
              <UserPlus className="h-3.5 w-3.5" />
              Create Staff Account
            </Button>
          }
        />
      ) : (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Firm Accounts ({meta.total})</CardTitle>
              <CardDescription>Live directory from MySQL users &amp; staff_profiles</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table className="border-0 rounded-none">
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Login</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((row) => {
                  const isSelf = row.id === currentUser?.id;
                  const isProtectedAdmin = row.role === 'ADMIN';
                  const isPending = row.status === 'PENDING_ACTIVATION';
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="space-y-0.5">
                          <p className="font-medium text-navy">
                            {row.fullName}
                            {isSelf && <span className="ml-1.5 text-[11px] text-primary">(You)</span>}
                          </p>
                          <p className="text-xs text-slate-500">{row.email}</p>
                          {row.staffProfile && (
                            <p className="text-[11px] text-slate-400">
                              {row.staffProfile.designation}
                              {row.staffProfile.department ? ` · ${row.staffProfile.department}` : ''}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge variant={ROLE_BADGE[row.role] || 'neutral'}>{row.role}</StatusBadge>
                      </TableCell>
                      <TableCell>
                        <StatusBadge variant={STATUS_BADGE[row.status] || 'neutral'} dot>
                          {row.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDate(row.lastLoginAt)}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDate(row.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEdit(row)}
                            title={isProtectedAdmin ? 'View protected Admin details' : 'View / Edit user'}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isProtectedAdmin ? 'View' : 'Edit'}</span>
                          </Button>

                          {!isProtectedAdmin && isPending && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleResendActivation(row)}
                              loading={resendingId === row.id}
                            >
                              <MailCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                              <span>Resend</span>
                            </Button>
                          )}

                          {!isProtectedAdmin && !isSelf && !isPending && (
                            <Button
                              variant={row.status === 'ACTIVE' ? 'outline' : 'primary'}
                              size="sm"
                              onClick={() => setStatusConfirmTarget(row)}
                            >
                              {row.status === 'ACTIVE' ? (
                                <>
                                  <ShieldOff className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                                  <span>Disable</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{row.hasPassword === false ? 'Restore Pending' : 'Enable'}</span>
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-slate-500">
                <span>
                  Page {meta.page} of {meta.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={meta.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={meta.page >= meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create Staff / Client Dialog */}
      <ProvisionUserDialog
        role={createRole}
        onClose={() => setCreateRole(null)}
        onSuccess={async (result) => {
          setCreateRole(null);
          if (result?.invitation?.devActivationUrl) {
            setDevBanner({
              email: result.user.email,
              url: result.invitation.devActivationUrl,
              expiresAt: result.invitation.expiresAt,
            });
          }
          await refreshAll();
        }}
      />

      {/* View / Edit User Dialog */}
      <EditUserDialog
        user={editingUser}
        onClose={() => setEditingUser(null)}
        onSuccess={async () => {
          setEditingUser(null);
          await refreshAll();
        }}
      />

      {/* Enable / Disable Confirmation Dialog */}
      <Dialog open={Boolean(statusConfirmTarget)} onOpenChange={(open) => !open && setStatusConfirmTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {statusConfirmTarget?.status === 'ACTIVE'
                ? 'Disable User Account'
                : statusConfirmTarget?.hasPassword === false
                  ? 'Restore Account to Pending Activation'
                  : 'Re-enable User Account'}
            </DialogTitle>
            <DialogDescription>
              {statusConfirmTarget?.status === 'ACTIVE'
                ? `Disabling ${statusConfirmTarget?.fullName} (${statusConfirmTarget?.email}) will immediately revoke all active sessions and block sign-in.`
                : statusConfirmTarget?.hasPassword === false
                  ? `${statusConfirmTarget?.fullName} (${statusConfirmTarget?.email}) has never set a password. Restoring to PENDING_ACTIVATION allows resending an activation invite before sign-in.`
                  : `Re-enabling ${statusConfirmTarget?.fullName} (${statusConfirmTarget?.email}) will restore login access. Previously revoked sessions remain permanently invalid.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusConfirmTarget(null)} disabled={statusSubmitting}>
              Cancel
            </Button>
            <Button
              variant={statusConfirmTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
              onClick={handleConfirmStatusChange}
              loading={statusSubmitting}
            >
              {statusConfirmTarget?.status === 'ACTIVE'
                ? 'Confirm Disable'
                : statusConfirmTarget?.hasPassword === false
                  ? 'Confirm Restore Pending'
                  : 'Confirm Enable'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProvisionUserDialog({ role, onClose, onSuccess }) {
  const isStaff = role === 'STAFF';
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(isStaff ? createStaffSchema : createClientSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      designation: '',
      department: '',
      employeeCode: '',
    },
  });

  const handleClose = () => {
    setServerError('');
    reset();
    onClose();
  };

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const payload = {
        role,
        fullName: values.fullName,
        email: values.email,
        phone: values.phone || undefined,
        ...(isStaff
          ? {
              designation: values.designation,
              department: values.department || undefined,
              employeeCode: values.employeeCode || undefined,
            }
          : {}),
      };
      const result = await createUserRequest(payload);
      toast.success(`${role} account provisioned (${result.user.email})`);
      reset();
      await onSuccess(result);
    } catch (error) {
      setServerError(error?.message || 'Unable to provision user account');
    }
  };

  return (
    <Dialog open={Boolean(role)} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isStaff ? 'Create Staff Account' : 'Create Client User Account'}</DialogTitle>
          <DialogDescription>
            {isStaff
              ? 'Creates a Staff user and StaffProfile in PENDING_ACTIVATION status with a single-use activation link.'
              : 'Creates a Client portal user in PENDING_ACTIVATION status. Client organization linking is handled separately.'}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/70 px-3 py-2 text-xs text-red-900" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
          <FormField label="Full Name" htmlFor="prov-fullname" required error={errors.fullName?.message}>
            <Input id="prov-fullname" placeholder="e.g. Rohan Mehta" disabled={isSubmitting} {...register('fullName')} />
          </FormField>

          <FormField label="Email Address" htmlFor="prov-email" required error={errors.email?.message}>
            <Input
              id="prov-email"
              type="email"
              placeholder="user@firm-domain.com"
              disabled={isSubmitting}
              {...register('email')}
            />
          </FormField>

          <FormField label="Phone" htmlFor="prov-phone" error={errors.phone?.message}>
            <Input id="prov-phone" placeholder="Optional contact number" disabled={isSubmitting} {...register('phone')} />
          </FormField>

          {isStaff && (
            <>
              <FormField label="Designation" htmlFor="prov-designation" required error={errors.designation?.message}>
                <Input
                  id="prov-designation"
                  placeholder="e.g. Audit Executive / Article Assistant"
                  disabled={isSubmitting}
                  {...register('designation')}
                />
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Department" htmlFor="prov-dept" error={errors.department?.message}>
                  <Input id="prov-dept" placeholder="e.g. GST & Indirect Tax" disabled={isSubmitting} {...register('department')} />
                </FormField>
                <FormField label="Employee Code" htmlFor="prov-empcode" error={errors.employeeCode?.message}>
                  <Input id="prov-empcode" placeholder="Optional e.g. EMP-014" disabled={isSubmitting} {...register('employeeCode')} />
                </FormField>
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting}>
              {isSubmitting ? 'Creating...' : `Create ${isStaff ? 'Staff' : 'Client'} Account`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ user, onClose, onSuccess }) {
  const isProtectedAdmin = user?.role === 'ADMIN';
  const isStaff = user?.role === 'STAFF';
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(editUserSchema),
    values: user
      ? {
          fullName: user.fullName || '',
          phone: user.phone || '',
          designation: user.staffProfile?.designation || '',
          department: user.staffProfile?.department || '',
          employeeCode: user.staffProfile?.employeeCode || '',
          isAvailable: user.staffProfile?.isAvailable ?? true,
        }
      : undefined,
  });

  const onSubmit = async (values) => {
    if (!user || isProtectedAdmin) return;
    setServerError('');
    try {
      const payload = {
        fullName: values.fullName,
        phone: values.phone || '',
        ...(isStaff
          ? {
              designation: values.designation,
              department: values.department || '',
              employeeCode: values.employeeCode || '',
              isAvailable: Boolean(values.isAvailable),
            }
          : {}),
      };
      await updateUserRequest(user.id, payload);
      toast.success('Account details updated');
      await onSuccess();
    } catch (error) {
      setServerError(error?.message || 'Unable to update user details');
    }
  };

  return (
    <Dialog open={Boolean(user)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isProtectedAdmin ? 'Protected Admin Account' : 'User Account Details'}</DialogTitle>
          <DialogDescription>
            {user?.email} · Role: {user?.role} · Status: {user?.status}
          </DialogDescription>
        </DialogHeader>

        {user && (
          <div className="mb-4 rounded-md border border-line bg-slate-50 px-3 py-2 text-[11px] text-slate-600 space-y-1">
            <div className="flex justify-between">
              <span>Created</span>
              <span className="tabular-nums font-medium text-navy">{formatDate(user.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Last Login</span>
              <span className="tabular-nums font-medium text-navy">{formatDate(user.lastLoginAt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Active Sessions</span>
              <span className="tabular-nums font-medium text-navy">{user.activeSessionsCount ?? 0}</span>
            </div>
          </div>
        )}

        {serverError && (
          <div className="mb-3 rounded-md border border-red-200 bg-danger-soft/70 px-3 py-2 text-xs text-red-900" role="alert">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
          <FormField label="Full Name" htmlFor="edit-fullname" required error={errors.fullName?.message}>
            <Input id="edit-fullname" disabled={isProtectedAdmin || isSubmitting} {...register('fullName')} />
          </FormField>

          <FormField label="Phone" htmlFor="edit-phone" error={errors.phone?.message}>
            <Input id="edit-phone" disabled={isProtectedAdmin || isSubmitting} {...register('phone')} />
          </FormField>

          {isStaff && (
            <>
              <FormField label="Designation" htmlFor="edit-designation" required error={errors.designation?.message}>
                <Input id="edit-designation" disabled={isSubmitting} {...register('designation')} />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Department" htmlFor="edit-dept" error={errors.department?.message}>
                  <Input id="edit-dept" disabled={isSubmitting} {...register('department')} />
                </FormField>
                <FormField label="Employee Code" htmlFor="edit-empcode" error={errors.employeeCode?.message}>
                  <Input id="edit-empcode" disabled={isSubmitting} {...register('employeeCode')} />
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-navy pt-1">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                  disabled={isSubmitting}
                  {...register('isAvailable')}
                />
                <span>Available for new assignments</span>
              </label>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Close
            </Button>
            {!isProtectedAdmin && (
              <Button type="submit" variant="primary" loading={isSubmitting}>
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
