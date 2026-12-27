import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Briefcase, Edit3, Search, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { fetchStaffListRequest, updateStaffProfileRequest } from '@/api/staff.api';
import { invalidateUserAndStaffQueries } from '@/api/invalidation';
import { Card, CardContent } from '@/components/ui/Card';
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

const USER_STATUS_BADGE = {
  ACTIVE: 'success',
  PENDING_ACTIVATION: 'warning',
  SUSPENDED: 'danger',
  INACTIVE: 'neutral',
};

const editStaffSchema = z.object({
  employeeCode: z.string().trim().max(40).optional().default(''),
  designation: z.string().trim().min(2, 'Designation is required').max(100),
  department: z.string().trim().max(100).optional().default(''),
  maxActiveFilings: z.coerce.number().int().min(1, 'Minimum capacity is 1').max(500),
  isAvailable: z.boolean(),
  joinedAt: z.string().trim().optional().default(''),
});

export function StaffManagementPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState('ALL');
  const [editingStaff, setEditingStaff] = useState(null);
  const [savingStaff, setSavingStaff] = useState(false);

  const staffQuery = useQuery({
    queryKey: ['staff', { page, search, status: statusFilter, isAvailable: availabilityFilter }],
    queryFn: () =>
      fetchStaffListRequest({
        page,
        limit: 15,
        search,
        status: statusFilter,
        isAvailable: availabilityFilter,
      }),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(editStaffSchema),
  });

  useEffect(() => {
    if (!editingStaff) return;
    reset({
      employeeCode: editingStaff.employeeCode || '',
      designation: editingStaff.designation || '',
      department: editingStaff.department || '',
      maxActiveFilings: editingStaff.maxActiveFilings || 20,
      isAvailable: Boolean(editingStaff.isAvailable),
      joinedAt: editingStaff.joinedAt || '',
    });
  }, [editingStaff, reset]);

  const data = staffQuery.data;
  const staffList = data?.staff || [];
  const counts = data?.counts || { totalStaff: 0, activeStaff: 0, availableStaff: 0 };
  const pagination = data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleSaveProfile = async (values) => {
    if (!editingStaff) return;
    setSavingStaff(true);
    try {
      await updateStaffProfileRequest(editingStaff.id, {
        employeeCode: values.employeeCode?.trim() || null,
        designation: values.designation.trim(),
        department: values.department?.trim() || null,
        maxActiveFilings: values.maxActiveFilings,
        isAvailable: Boolean(values.isAvailable),
        joinedAt: values.joinedAt?.trim() || null,
      });
      toast.success(`Updated staff profile for ${editingStaff.user?.fullName}`);
      setEditingStaff(null);
      await invalidateUserAndStaffQueries(queryClient);
    } catch (error) {
      toast.error(error?.message || 'Unable to update staff profile');
    } finally {
      setSavingStaff(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-navy">Staff Directory &amp; Assignments</h1>
          <p className="mt-1 text-sm text-slate-500">
            Monitor staff profiles, designations, availability, and genuine active client assignments.
          </p>
        </div>

        <Button asChild variant="outline">
          <Link to="/admin/users">
            <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            Provision Staff in Users
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Matching Staff Profiles</p>
            <p className="mt-1.5 font-display text-[28px] leading-tight font-bold text-navy tabular-nums">{counts.totalStaff}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Active Accounts</p>
            <p className="mt-1.5 font-display text-[28px] leading-tight font-bold text-success tabular-nums">{counts.activeStaff}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Available for New Work</p>
            <p className="mt-1.5 font-display text-[28px] leading-tight font-bold text-teal tabular-nums">{counts.availableStaff}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleSearchSubmit} className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, email, employee code, designation, or department..."
                className="pl-9"
                aria-label="Search staff"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by staff account status"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="ALL">All Account Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PENDING_ACTIVATION">PENDING_ACTIVATION</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={availabilityFilter}
                onChange={(e) => {
                  setAvailabilityFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by staff availability"
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="ALL">All Availability</option>
                <option value="true">Available</option>
                <option value="false">Unavailable</option>
              </select>
            </div>

            <div className="md:col-span-1">
              <Button type="submit" variant="secondary" className="w-full">
                Go
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {staffQuery.isLoading ? (
        <LoadingState rows={4} />
      ) : staffQuery.isError ? (
        <ErrorState
          title="Failed to load staff directory"
          message={staffQuery.error?.message}
          onRetry={() => staffQuery.refetch()}
        />
      ) : staffList.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No staff profiles found"
          description="Provision a Staff account in User Management to establish a staff profile and assign clients."
          action={
            <Button asChild>
              <Link to="/admin/users">Open User Management</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff Member</TableHead>
                <TableHead>Profile</TableHead>
                <TableHead>Account Status</TableHead>
                <TableHead>Assigned Clients</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staffList.map((member) => (
                <TableRow key={member.id}>
                  <TableCell>
                    <p className="font-medium text-navy">{member.user?.fullName}</p>
                    <p className="text-xs text-slate-500">{member.user?.email}</p>
                    {member.employeeCode && (
                      <p className="text-xs text-slate-400 font-mono">Code: {member.employeeCode}</p>
                    )}
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-medium text-navy">{member.designation}</p>
                    <p className="text-xs text-slate-500">{member.department || 'No department set'}</p>
                    <p className="text-xs text-slate-400">
                      Capacity: {member.maxActiveFilings} filings • {member.isAvailable ? 'Available' : 'Unavailable'}
                    </p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge variant={USER_STATUS_BADGE[member.user?.status] || 'neutral'} dot>
                      {member.user?.status}
                    </StatusBadge>
                  </TableCell>
                  <TableCell>
                    <p className="text-xs font-semibold text-navy">
                      {member.assignedClientsCount} assigned client{member.assignedClientsCount === 1 ? '' : 's'}
                    </p>
                    {member.assignedClients.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {member.assignedClients.slice(0, 3).map((item) => (
                          <Link
                            key={item.assignmentId}
                            to={`/admin/clients/${item.client?.id}`}
                            className="inline-flex items-center rounded border border-line bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-primary hover:text-primary"
                          >
                            {item.client?.clientCode} ({item.assignmentRole})
                          </Link>
                        ))}
                        {member.assignedClients.length > 3 && (
                          <span className="text-[11px] text-slate-400">+{member.assignedClients.length - 3} more</span>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setEditingStaff(member)}>
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit Profile
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total staff)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      <Dialog open={Boolean(editingStaff)} onOpenChange={(open) => !open && setEditingStaff(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Staff Profile</DialogTitle>
            <DialogDescription>
              Update professional profile details for {editingStaff?.user?.fullName} ({editingStaff?.user?.email}).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit(handleSaveProfile)} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Employee Code" htmlFor="staff-emp-code" error={errors.employeeCode?.message}>
                <Input id="staff-emp-code" placeholder="EMP-101" {...register('employeeCode')} error={errors.employeeCode} />
              </FormField>
              <FormField label="Designation" htmlFor="staff-designation" required error={errors.designation?.message}>
                <Input id="staff-designation" placeholder="Audit Senior / Article" {...register('designation')} error={errors.designation} />
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Department" htmlFor="staff-department" error={errors.department?.message}>
                <Input id="staff-department" placeholder="GST & Direct Tax" {...register('department')} error={errors.department} />
              </FormField>
              <FormField label="Max Active Filings" htmlFor="staff-capacity" required error={errors.maxActiveFilings?.message}>
                <Input id="staff-capacity" type="number" min={1} max={500} {...register('maxActiveFilings')} error={errors.maxActiveFilings} />
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 items-center">
              <FormField label="Joined Date" htmlFor="staff-joined-at" error={errors.joinedAt?.message}>
                <Input id="staff-joined-at" type="date" {...register('joinedAt')} error={errors.joinedAt} />
              </FormField>

              <label className="flex items-center gap-2 pt-4 text-sm text-navy cursor-pointer">
                <input
                  type="checkbox"
                  {...register('isAvailable')}
                  className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                />
                <span>Available for new client assignments</span>
              </label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingStaff(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={savingStaff}>
                Save Profile
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
