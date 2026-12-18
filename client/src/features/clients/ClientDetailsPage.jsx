import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Edit3,
  History,
  Link2,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  assignStaffToClientRequest,
  fetchClientDetailsRequest,
  fetchEligiblePortalUsersRequest,
  linkClientPortalUserRequest,
  removeClientAssignmentRequest,
  unlinkClientPortalUserRequest,
  updateClientAssignmentRequest,
  updateClientPortalUserRequest,
  updateClientRequest,
  updateClientStatusRequest,
} from '@/api/clients.api';
import { fetchStaffListRequest } from '@/api/staff.api';
import { invalidateClientQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { ClientEnrolledServicesSection } from '@/features/clientServices/ClientEnrolledServicesSection';
import { ClientFilingsSection } from '@/features/filings/ClientFilingsSection';
import { ClientTasksSection } from '@/features/tasks/ClientTasksSection';
import { ClientDocumentRequestsSection } from '@/features/documentRequests/ClientDocumentRequestsSection';
import { ClientDocumentsSection } from '@/features/documents/ClientDocumentsSection';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/FeedbackStates';
import { ClientFormDialog } from './ClientFormDialog';
import {
  ASSIGNMENT_ROLE_BADGE,
  ASSIGNMENT_ROLE_OPTIONS,
  CLIENT_STATUS_BADGE,
  CLIENT_STATUS_OPTIONS,
  formatEntityType,
} from './clientConstants';

const USER_STATUS_BADGE = {
  ACTIVE: 'success',
  PENDING_ACTIVATION: 'warning',
  SUSPENDED: 'danger',
  INACTIVE: 'neutral',
};

export function ClientDetailsPage() {
  const { id: clientId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';
  const backPath = isAdmin ? '/admin/clients' : '/staff/clients';

  const [editOpen, setEditOpen] = useState(false);
  const [editError, setEditError] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState('ACTIVE');
  const [statusReason, setStatusReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedStaffProfileId, setSelectedStaffProfileId] = useState('');
  const [selectedAssignmentRole, setSelectedAssignmentRole] = useState('PRIMARY');
  const [submittingAssign, setSubmittingAssign] = useState(false);

  const [editAssignmentTarget, setEditAssignmentTarget] = useState(null);
  const [editAssignmentRole, setEditAssignmentRole] = useState('PRIMARY');
  const [reassignStaffId, setReassignStaffId] = useState('');
  const [updatingAssignment, setUpdatingAssignment] = useState(false);

  const [confirmRemoveAssignment, setConfirmRemoveAssignment] = useState(null);
  const [removingAssignment, setRemovingAssignment] = useState(false);

  const [linkUserModalOpen, setLinkUserModalOpen] = useState(false);
  const [selectedPortalUserId, setSelectedPortalUserId] = useState('');
  const [portalDesignation, setPortalDesignation] = useState('');
  const [portalPrimaryContact, setPortalPrimaryContact] = useState(false);
  const [submittingLink, setSubmittingLink] = useState(false);

  const [confirmUnlinkUser, setConfirmUnlinkUser] = useState(null);
  const [unlinkingUser, setUnlinkingUser] = useState(false);

  const clientQuery = useQuery({
    queryKey: ['client', clientId],
    queryFn: () => fetchClientDetailsRequest(clientId),
  });

  const assignableStaffQuery = useQuery({
    queryKey: ['staff', { assignableOnly: true, limit: 100 }],
    queryFn: () => fetchStaffListRequest({ assignableOnly: true, limit: 100 }),
    enabled: isAdmin && (assignModalOpen || Boolean(editAssignmentTarget)),
  });

  const eligibleUsersQuery = useQuery({
    queryKey: ['client-eligible-users', clientId],
    queryFn: () => fetchEligiblePortalUsersRequest(clientId),
    enabled: isAdmin && linkUserModalOpen,
  });

  const client = clientQuery.data;

  const refreshClientQueries = async () => {
    await invalidateClientQueries(queryClient, { clientId });
  };

  const handleSaveClientEdit = async (payload) => {
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateClientRequest(clientId, payload);
      toast.success('Client details updated');
      setEditOpen(false);
      await refreshClientQueries();
    } catch (error) {
      setEditError(error?.message || 'Unable to update client details');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenStatusModal = () => {
    if (!client) return;
    setNextStatus(client.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
    setStatusReason('');
    setStatusModalOpen(true);
  };

  const handleConfirmStatus = async () => {
    setUpdatingStatus(true);
    try {
      await updateClientStatusRequest(clientId, {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
      });
      toast.success(`Client status updated to ${nextStatus}`);
      setStatusModalOpen(false);
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to change client status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAssignStaff = async (e) => {
    e.preventDefault();
    if (!selectedStaffProfileId) {
      toast.error('Please select a staff member');
      return;
    }
    setSubmittingAssign(true);
    try {
      await assignStaffToClientRequest(clientId, {
        staffProfileId: selectedStaffProfileId,
        assignmentRole: selectedAssignmentRole,
      });
      toast.success('Staff member assigned to client');
      setAssignModalOpen(false);
      setSelectedStaffProfileId('');
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to assign staff member');
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handleOpenEditAssignment = (assignment) => {
    setEditAssignmentTarget(assignment);
    setEditAssignmentRole(assignment.assignmentRole);
    setReassignStaffId('');
  };

  const handleSaveAssignmentUpdate = async (e) => {
    e.preventDefault();
    if (!editAssignmentTarget) return;
    setUpdatingAssignment(true);
    try {
      const payload = {
        assignmentRole: editAssignmentRole,
        ...(reassignStaffId ? { reassignToStaffProfileId: reassignStaffId } : {}),
      };
      await updateClientAssignmentRequest(clientId, editAssignmentTarget.id, payload);
      toast.success(reassignStaffId ? 'Client assignment reassigned' : 'Assignment role updated');
      setEditAssignmentTarget(null);
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to update assignment');
    } finally {
      setUpdatingAssignment(false);
    }
  };

  const handleConfirmRemoveAssignment = async () => {
    if (!confirmRemoveAssignment) return;
    setRemovingAssignment(true);
    try {
      await removeClientAssignmentRequest(clientId, confirmRemoveAssignment.id);
      toast.success('Staff assignment removed');
      setConfirmRemoveAssignment(null);
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to remove assignment');
    } finally {
      setRemovingAssignment(false);
    }
  };

  const handleLinkPortalUser = async (e) => {
    e.preventDefault();
    if (!selectedPortalUserId) {
      toast.error('Select an eligible CLIENT portal user');
      return;
    }
    setSubmittingLink(true);
    try {
      await linkClientPortalUserRequest(clientId, {
        userId: selectedPortalUserId,
        designation: portalDesignation.trim() || undefined,
        isPrimaryContact: portalPrimaryContact,
      });
      toast.success('Client portal account linked');
      setLinkUserModalOpen(false);
      setSelectedPortalUserId('');
      setPortalDesignation('');
      setPortalPrimaryContact(false);
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to link portal account');
    } finally {
      setSubmittingLink(false);
    }
  };

  const handleTogglePrimaryContact = async (mapping) => {
    try {
      await updateClientPortalUserRequest(clientId, mapping.id, {
        isPrimaryContact: !mapping.isPrimaryContact,
      });
      toast.success(mapping.isPrimaryContact ? 'Removed primary contact flag' : 'Set as primary contact');
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to update portal contact');
    }
  };

  const handleConfirmUnlinkUser = async () => {
    if (!confirmUnlinkUser) return;
    setUnlinkingUser(true);
    try {
      await unlinkClientPortalUserRequest(clientId, confirmUnlinkUser.id);
      toast.success('Portal account unlinked and access revoked immediately');
      setConfirmUnlinkUser(null);
      await refreshClientQueries();
    } catch (error) {
      toast.error(error?.message || 'Unable to unlink portal account');
    } finally {
      setUnlinkingUser(false);
    }
  };

  if (clientQuery.isLoading) {
    return <LoadingState rows={6} />;
  }

  if (clientQuery.isError || !client) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={backPath}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Clients
          </Link>
        </Button>
        <ErrorState
          title="Unable to load client profile"
          message={clientQuery.error?.message || 'Client profile could not be loaded or access is restricted.'}
          onRetry={() => clientQuery.refetch()}
        />
      </div>
    );
  }

  const activeAssignments = (client.assignments || []).filter((a) => a.isActive);
  const inactiveAssignments = (client.assignments || []).filter((a) => !a.isActive);
  const assignedStaffProfileIds = new Set(activeAssignments.map((a) => a.staffProfileId));
  const assignableStaffOptions = (assignableStaffQuery.data?.staff || []).filter(
    (s) => !assignedStaffProfileIds.has(s.id)
  );
  const eligibleUsers = eligibleUsersQuery.data || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <Button asChild variant="outline" size="sm" className="mb-2">
            <Link to={backPath}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to {isAdmin ? 'Client Directory' : 'My Clients'}
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-navy">{client.legalName}</h1>
            <StatusBadge variant={CLIENT_STATUS_BADGE[client.status] || 'neutral'} dot>
              {client.status}
            </StatusBadge>
            {client.myAssignmentRole && (
              <StatusBadge variant={ASSIGNMENT_ROLE_BADGE[client.myAssignmentRole] || 'neutral'}>
                Assigned: {client.myAssignmentRole}
              </StatusBadge>
            )}
          </div>
          <p className="text-sm text-slate-500">
            <span className="font-mono font-medium text-navy">{client.clientCode}</span> • {formatEntityType(client.entityType)}
            {client.tradeName ? ` • Trade Name: ${client.tradeName}` : ''}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              Edit Profile
            </Button>
            <Button variant="secondary" onClick={handleOpenStatusModal}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Change Status
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                Client Overview &amp; Tax Identifiers
              </CardTitle>
              <CardDescription>Statutory registrations and entity metadata</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {[
              ['Client Code', client.clientCode],
              ['Legal Name', client.legalName],
              ['Trade Name', client.tradeName || '—'],
              ['Entity Type', formatEntityType(client.entityType)],
              ['PAN', client.pan || '—'],
              ['GSTIN', client.gstin || 'Not GST Registered'],
              ['TAN', client.tan || '—'],
              ['CIN', client.cin || '—'],
              ['Onboarding Date', client.onboardingDate || '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-1 border-b border-line last:border-b-0">
                <span className="text-slate-500">{label}</span>
                <span className="font-medium text-navy text-right">{value}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-teal" aria-hidden="true" />
                Contact, Address &amp; Engagement Notes
              </CardTitle>
              <CardDescription>Primary contact details and internal firm summary</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {[
              ['Contact Person', client.contactPerson || '—'],
              ['Primary Email', client.primaryEmail || '—'],
              ['Primary Phone', client.primaryPhone || '—'],
              ['Address', client.addressLine || '—'],
              ['City / State', [client.city, client.state].filter(Boolean).join(', ') || '—'],
              ['PIN Code', client.pincode || '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-1 border-b border-line">
                <span className="text-slate-500">{label}</span>
                <span className="font-medium text-navy text-right">{value}</span>
              </div>
            ))}
            <div className="pt-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Internal CA Remarks
              </p>
              <p className="mt-1 rounded-md border border-line bg-slate-50 px-3 py-2 text-xs text-slate-700 whitespace-pre-wrap">
                {client.internalSummary || 'No internal remarks recorded.'}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Staff Assignments Section */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              Assigned Staff Team ({activeAssignments.length})
            </CardTitle>
            <CardDescription>
              Staff members authorized to view and service this client.
            </CardDescription>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              disabled={client.status === 'INACTIVE'}
              onClick={() => setAssignModalOpen(true)}
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Assign Staff
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {client.status === 'INACTIVE' && isAdmin && (
            <div className="rounded-md border border-amber-200 bg-warning-soft/50 px-3 py-2 text-xs text-amber-900">
              This client is INACTIVE. Reactivate the client to add or modify staff assignments.
            </div>
          )}

          {activeAssignments.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No active staff assigned"
              description="Assign one or more active staff members to authorize client access."
            />
          ) : (
            <div className="divide-y divide-line rounded-md border border-line">
              {activeAssignments.map((assignment) => (
                <div key={assignment.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-sm text-navy">{assignment.staff?.fullName}</p>
                      <StatusBadge variant={ASSIGNMENT_ROLE_BADGE[assignment.assignmentRole] || 'neutral'}>
                        {assignment.assignmentRole}
                      </StatusBadge>
                      {assignment.staff?.status !== 'ACTIVE' && (
                        <StatusBadge variant="danger">{assignment.staff?.status}</StatusBadge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {assignment.staff?.designation}
                      {assignment.staff?.department ? ` • ${assignment.staff.department}` : ''} • {assignment.staff?.email}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Assigned {new Date(assignment.assignedAt).toLocaleDateString()}
                      {assignment.assignedBy ? ` by ${assignment.assignedBy.fullName}` : ''}
                    </p>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => handleOpenEditAssignment(assignment)}>
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Role / Reassign
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-danger hover:bg-danger-soft/50"
                        onClick={() => setConfirmRemoveAssignment(assignment)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {isAdmin && inactiveAssignments.length > 0 && (
            <p className="text-xs text-slate-400">
              {inactiveAssignments.length} historical removed assignment(s) retained for audit trace.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Linked Portal Users Section */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-teal" aria-hidden="true" />
              Linked Client Portal Accounts ({(client.clientUsers || []).length})
            </CardTitle>
            <CardDescription>
              CLIENT user accounts explicitly authorized to view this client profile.
            </CardDescription>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              variant="outline"
              disabled={client.status === 'INACTIVE'}
              onClick={() => setLinkUserModalOpen(true)}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              Link Portal Account
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!client.clientUsers || client.clientUsers.length === 0 ? (
            <EmptyState
              icon={Link2}
              title="No client portal accounts linked"
              description="Link an existing CLIENT-role user account created in User Management to grant portal visibility."
            />
          ) : (
            <div className="divide-y divide-line rounded-md border border-line">
              {client.clientUsers.map((mapping) => (
                <div key={mapping.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-sm text-navy">{mapping.user?.fullName}</p>
                      <StatusBadge variant={USER_STATUS_BADGE[mapping.user?.status] || 'neutral'} dot>
                        {mapping.user?.status}
                      </StatusBadge>
                      {mapping.isPrimaryContact && <StatusBadge variant="primary">Primary Contact</StatusBadge>}
                      {!mapping.isActive && <StatusBadge variant="neutral">Revoked</StatusBadge>}
                    </div>
                    <p className="text-xs text-slate-500">
                      {mapping.user?.email}
                      {mapping.designation ? ` • ${mapping.designation}` : ''}
                    </p>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => handleTogglePrimaryContact(mapping)}>
                        {mapping.isPrimaryContact ? 'Unmark Primary' : 'Make Primary'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-danger hover:bg-danger-soft/50"
                        onClick={() => setConfirmUnlinkUser(mapping)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Unlink
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Enrolled Services & Recurrence Section (Phase 3B Batch 2) */}
      <ClientEnrolledServicesSection
        client={client}
        isAdmin={isAdmin}
        basePath={isAdmin ? '/admin' : '/staff'}
      />

      {/* Client Compliance Filings Section (Phase 3B Batch 3) */}
      <ClientFilingsSection
        client={client}
        basePath={isAdmin ? '/admin' : '/staff'}
      />

      {/* Internal Client Tasks Section (Phase 3B Batch 4/5) */}
      <ClientTasksSection
        client={client}
        role={isAdmin ? 'ADMIN' : 'STAFF'}
      />

      {/* Document Requests & Requirements Section (Phase 4A) */}
      <ClientDocumentRequestsSection
        client={client}
        role={isAdmin ? 'ADMIN' : 'STAFF'}
      />

      {/* Client Document Vault Section (Phase 4BCD) */}
      <ClientDocumentsSection
        client={client}
        role={isAdmin ? 'ADMIN' : 'STAFF'}
      />

      {/* Admin-only Recent Activity Audit History */}
      {isAdmin && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Client Activity &amp; Audit History
              </CardTitle>
              <CardDescription>Immutable audit events recorded for this client entity</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {!client.auditLogs || client.auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">No audit history entries recorded yet.</p>
            ) : (
              <div className="divide-y divide-line rounded-md border border-line">
                {client.auditLogs.map((log) => (
                  <div key={log.id} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                    <div>
                      <span className="font-mono font-semibold text-navy">{log.action}</span>
                      <span className="text-slate-500">
                        {' '}• by {log.actor?.fullName || log.actorRole || 'System'}
                      </span>
                    </div>
                    <span className="text-slate-400 tabular-nums">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Admin Dialogs */}
      {isAdmin && (
        <>
          <ClientFormDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            initialClient={client}
            onSubmitClient={handleSaveClientEdit}
            submitting={savingEdit}
            serverError={editError}
          />

          <Dialog open={statusModalOpen} onOpenChange={setStatusModalOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Update Client Status</DialogTitle>
                <DialogDescription>Transition lifecycle status for {client.legalName}.</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <FormField label="New Status" htmlFor="detail-status-select" required>
                  <select
                    id="detail-status-select"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {CLIENT_STATUS_OPTIONS.filter((st) => st !== client.status).map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Reason (Optional)" htmlFor="detail-status-reason">
                  <Input
                    id="detail-status-reason"
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder="Reason for audit log"
                  />
                </FormField>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setStatusModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant={nextStatus === 'INACTIVE' ? 'danger' : 'primary'}
                  onClick={handleConfirmStatus}
                  loading={updatingStatus}
                >
                  Confirm Status Change
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Assign Staff Member</DialogTitle>
                <DialogDescription>
                  Select an ACTIVE staff member and assignment responsibility for {client.legalName}.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAssignStaff} className="space-y-4">
                <FormField label="Eligible Active Staff" htmlFor="assign-staff-select" required>
                  <select
                    id="assign-staff-select"
                    value={selectedStaffProfileId}
                    onChange={(e) => setSelectedStaffProfileId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="">Select a staff member...</option>
                    {assignableStaffOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.user?.fullName} — {s.designation} ({s.assignedClientsCount} clients)
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField label="Assignment Role" htmlFor="assign-role-select" required>
                  <select
                    id="assign-role-select"
                    value={selectedAssignmentRole}
                    onChange={(e) => setSelectedAssignmentRole(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {ASSIGNMENT_ROLE_OPTIONS.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </FormField>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setAssignModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={submittingAssign} disabled={!selectedStaffProfileId}>
                    Assign Staff
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(editAssignmentTarget)} onOpenChange={(open) => !open && setEditAssignmentTarget(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Update or Reassign Staff</DialogTitle>
                <DialogDescription>
                  Update role for {editAssignmentTarget?.staff?.fullName}, or reassign atomically to another active staff member.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSaveAssignmentUpdate} className="space-y-4">
                <FormField label="Assignment Role" htmlFor="edit-assign-role" required>
                  <select
                    id="edit-assign-role"
                    value={editAssignmentRole}
                    onChange={(e) => setEditAssignmentRole(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {ASSIGNMENT_ROLE_OPTIONS.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField
                  label="Reassign to Another Staff Member (Optional)"
                  htmlFor="reassign-staff-select"
                  hint="Leave blank to keep the current staff member and update role only."
                >
                  <select
                    id="reassign-staff-select"
                    value={reassignStaffId}
                    onChange={(e) => setReassignStaffId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="">Keep {editAssignmentTarget?.staff?.fullName}</option>
                    {assignableStaffOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.user?.fullName} — {s.designation}
                      </option>
                    ))}
                  </select>
                </FormField>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEditAssignmentTarget(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={updatingAssignment}>
                    {reassignStaffId ? 'Reassign Staff' : 'Save Assignment'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(confirmRemoveAssignment)} onOpenChange={(open) => !open && setConfirmRemoveAssignment(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Remove Staff Assignment</DialogTitle>
                <DialogDescription>
                  Remove {confirmRemoveAssignment?.staff?.fullName} from {client.legalName}? This immediately revokes their access to this client.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setConfirmRemoveAssignment(null)}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleConfirmRemoveAssignment} loading={removingAssignment}>
                  Remove Assignment
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={linkUserModalOpen} onOpenChange={setLinkUserModalOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Link Client Portal Account</DialogTitle>
                <DialogDescription>
                  Associate an existing CLIENT-role user account with {client.legalName}.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleLinkPortalUser} className="space-y-4">
                <FormField
                  label="Eligible CLIENT Portal User"
                  htmlFor="link-portal-user-select"
                  required
                  hint="Create new CLIENT user accounts in User Management first if none appear here."
                >
                  <select
                    id="link-portal-user-select"
                    value={selectedPortalUserId}
                    onChange={(e) => setSelectedPortalUserId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="">Select a CLIENT user...</option>
                    {eligibleUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.email}) — {u.status}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField label="Representative Designation (Optional)" htmlFor="portal-designation">
                  <Input
                    id="portal-designation"
                    value={portalDesignation}
                    onChange={(e) => setPortalDesignation(e.target.value)}
                    placeholder="Director / Authorized Signatory / Accountant"
                  />
                </FormField>

                <label className="flex items-center gap-2 text-sm text-navy cursor-pointer">
                  <input
                    type="checkbox"
                    checked={portalPrimaryContact}
                    onChange={(e) => setPortalPrimaryContact(e.target.checked)}
                    className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                  />
                  <span>Set as primary portal contact</span>
                </label>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setLinkUserModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={submittingLink} disabled={!selectedPortalUserId}>
                    Link Portal Account
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(confirmUnlinkUser)} onOpenChange={(open) => !open && setConfirmUnlinkUser(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Unlink Portal Account</DialogTitle>
                <DialogDescription>
                  Unlink {confirmUnlinkUser?.user?.fullName} ({confirmUnlinkUser?.user?.email}) from {client.legalName}? Access to this client profile will be revoked immediately.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setConfirmUnlinkUser(null)}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={handleConfirmUnlinkUser} loading={unlinkingUser}>
                  Confirm Unlink
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
