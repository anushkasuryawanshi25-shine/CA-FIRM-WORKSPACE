import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ClipboardList,
  Edit3,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  addChecklistItemRequest,
  fetchChecklistByIdRequest,
  removeChecklistItemRequest,
  reorderChecklistItemsRequest,
  updateChecklistItemRequest,
  updateChecklistRequest,
} from '@/api/checklists.api';
import { fetchServicesRequest } from '@/api/services.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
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
import { ChecklistTemplateFormDialog } from './ChecklistTemplateFormDialog';
import { ChecklistItemDialog } from './ChecklistItemDialog';

export function ChecklistDetailsPage() {
  const { id: templateId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';
  const backPath = `${isAdmin ? '/admin' : '/staff'}/services?tab=checklists`;

  const [editTemplateOpen, setEditTemplateOpen] = useState(false);
  const [templateError, setTemplateError] = useState(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemError, setItemError] = useState(null);
  const [savingItem, setSavingItem] = useState(false);

  const [removingItem, setRemovingItem] = useState(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [reordering, setReordering] = useState(false);

  const templateQuery = useQuery({
    queryKey: ['checklist-template', templateId],
    queryFn: () => fetchChecklistByIdRequest(templateId),
  });

  const activeServicesQuery = useQuery({
    queryKey: ['services-dropdown-active'],
    queryFn: () => fetchServicesRequest({ isActive: 'true', limit: 100, sortBy: 'code', sortOrder: 'asc' }),
    enabled: isAdmin && editTemplateOpen,
  });

  const template = templateQuery.data;
  const items = template?.items || [];

  const handleSaveTemplate = async (payload) => {
    setSavingTemplate(true);
    setTemplateError(null);
    try {
      await updateChecklistRequest(templateId, payload);
      toast.success(`Updated template "${payload.name}"`);
      setEditTemplateOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] });
      await queryClient.invalidateQueries({ queryKey: ['checklists'] });
    } catch (error) {
      setTemplateError(error?.message || 'Unable to update checklist template');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleToggleTemplateStatus = async () => {
    if (!template) return;
    setUpdatingStatus(true);
    try {
      const nextActive = !template.isActive;
      await updateChecklistRequest(template.id, { isActive: nextActive });
      toast.success(nextActive ? 'Checklist template activated' : 'Checklist template deactivated');
      setStatusConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] });
      await queryClient.invalidateQueries({ queryKey: ['checklists'] });
    } catch (error) {
      toast.error(error?.message || 'Unable to change checklist status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const openAddItem = () => {
    setEditingItem(null);
    setItemError(null);
    setItemDialogOpen(true);
  };

  const openEditItem = (item) => {
    setEditingItem(item);
    setItemError(null);
    setItemDialogOpen(true);
  };

  const handleSaveItem = async (payload) => {
    setSavingItem(true);
    setItemError(null);
    try {
      if (editingItem) {
        await updateChecklistItemRequest(templateId, editingItem.id, payload);
        toast.success(`Updated item "${payload.title}"`);
      } else {
        await addChecklistItemRequest(templateId, payload);
        toast.success(`Added item "${payload.title}"`);
      }
      setItemDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] });
      await queryClient.invalidateQueries({ queryKey: ['checklists'] });
    } catch (error) {
      setItemError(error?.message || 'Unable to save checklist item');
    } finally {
      setSavingItem(false);
    }
  };

  const handleConfirmRemoveItem = async () => {
    if (!removingItem) return;
    setConfirmingRemove(true);
    try {
      await removeChecklistItemRequest(templateId, removingItem.id);
      toast.success(`Removed item "${removingItem.title}"`);
      setRemovingItem(null);
      await queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] });
      await queryClient.invalidateQueries({ queryKey: ['checklists'] });
    } catch (error) {
      toast.error(error?.message || 'Unable to remove checklist item');
    } finally {
      setConfirmingRemove(false);
    }
  };

  const handleMoveItem = async (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length || reordering) return;

    const nextItems = [...items];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(targetIndex, 0, moved);

    setReordering(true);
    try {
      await reorderChecklistItemsRequest(
        templateId,
        nextItems.map((item) => item.id)
      );
      toast.success('Checklist item order updated');
      await queryClient.invalidateQueries({ queryKey: ['checklist-template', templateId] });
    } catch (error) {
      toast.error(error?.message || 'Unable to reorder checklist items');
    } finally {
      setReordering(false);
    }
  };

  if (templateQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={backPath}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Checklists
          </Link>
        </Button>
        <LoadingState rows={6} />
      </div>
    );
  }

  if (templateQuery.isError) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to={backPath}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Checklists
          </Link>
        </Button>
        <ErrorState
          title="Unable to load checklist template"
          message={templateQuery.error?.message || 'Template may be unavailable or restricted.'}
          onRetry={() => templateQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Button asChild variant="outline" size="sm" className="mb-1">
            <Link to={backPath}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Services &amp; Checklists
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-navy">{template.name}</h1>
            <StatusBadge variant={template.isActive ? 'success' : 'neutral'} dot>
              {template.isActive ? 'Active' : 'Inactive'}
            </StatusBadge>
            {template.isDefaultForService && <StatusBadge variant="primary">Default for Service</StatusBadge>}
          </div>
          <p className="text-sm text-slate-500">
            {template.service ? (
              <>
                Linked Service:{' '}
                <span className="font-mono font-medium text-navy">{template.service.code}</span> —{' '}
                {template.service.name}
                {!template.service.isActive && (
                  <span className="ml-1.5 font-medium text-warning">(Service Inactive)</span>
                )}
              </>
            ) : (
              'Generic / Standalone Checklist Template'
            )}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setTemplateError(null);
                setEditTemplateOpen(true);
              }}
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              Edit Template
            </Button>
            <Button variant="outline" onClick={() => setStatusConfirmOpen(true)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {template.isActive ? 'Deactivate' : 'Activate'}
            </Button>
            <Button onClick={openAddItem}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Item
            </Button>
          </div>
        )}
      </div>

      {/* Template Overview Card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Template Configuration</CardTitle>
          <CardDescription>
            {template.description || 'No description provided for this checklist template.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 border-t border-line pt-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Total Items</p>
            <p className="mt-0.5 font-semibold text-navy">{items.length}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Mandatory Items</p>
            <p className="mt-0.5 font-semibold text-navy">{items.filter((i) => i.isMandatory).length}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Created By</p>
            <p className="mt-0.5 font-semibold text-navy">{template.createdBy?.fullName || 'Firm Administration'}</p>
          </div>
        </CardContent>
      </Card>

      {/* Checklist Items List */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Document Requirements</CardTitle>
            <CardDescription>
              {isAdmin
                ? 'Ordered list of client documents and accepted format metadata.'
                : 'Read-only specification of expected client documents and accepted file formats.'}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No checklist items yet"
              description={
                isAdmin
                  ? 'Add document requirements to define what clients need to submit for this service.'
                  : 'No document requirements have been added to this checklist yet.'
              }
              action={
                isAdmin ? (
                  <Button onClick={openAddItem}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add First Item
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="space-y-3">
              {items.map((item, index) => {
                const formats = (item.acceptedFormats || '')
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-navy">
                        {index + 1}
                      </span>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-medium text-navy">{item.title}</h4>
                          <StatusBadge variant={item.isMandatory ? 'danger' : 'neutral'}>
                            {item.isMandatory ? 'Mandatory' : 'Optional'}
                          </StatusBadge>
                        </div>
                        {item.description && <p className="text-xs text-slate-600">{item.description}</p>}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] font-medium text-slate-500">Accepted formats:</span>
                          {formats.map((ext) => (
                            <span
                              key={ext}
                              className="rounded border border-line bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                            >
                              .{ext}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={index === 0 || reordering}
                          aria-label={`Move ${item.title} up`}
                          onClick={() => handleMoveItem(index, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={index === items.length - 1 || reordering}
                          aria-label={`Move ${item.title} down`}
                          onClick={() => handleMoveItem(index, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => openEditItem(item)}>
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setRemovingItem(item)}>
                          <Trash2 className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                          Remove
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <>
          <ChecklistTemplateFormDialog
            open={editTemplateOpen}
            onOpenChange={setEditTemplateOpen}
            initialTemplate={template}
            activeServices={activeServicesQuery.data?.services || []}
            onSubmitTemplate={handleSaveTemplate}
            submitting={savingTemplate}
            serverError={templateError}
          />

          <ChecklistItemDialog
            open={itemDialogOpen}
            onOpenChange={setItemDialogOpen}
            initialItem={editingItem}
            onSubmitItem={handleSaveItem}
            submitting={savingItem}
            serverError={itemError}
          />

          <Dialog open={statusConfirmOpen} onOpenChange={setStatusConfirmOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {template.isActive ? 'Deactivate Checklist Template' : 'Activate Checklist Template'}
                </DialogTitle>
                <DialogDescription>
                  {template.isActive
                    ? `Deactivating "${template.name}" clears its default status (if set) and removes it from staff access.`
                    : `Reactivating "${template.name}" requires any linked service to be active.`}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setStatusConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant={template.isActive ? 'danger' : 'primary'}
                  loading={updatingStatus}
                  onClick={handleToggleTemplateStatus}
                >
                  {template.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(removingItem)} onOpenChange={(open) => !open && setRemovingItem(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Remove Checklist Item</DialogTitle>
                <DialogDescription>
                  Remove "{removingItem?.title}" from this template? Historical document requests previously created
                  from this item will preserve their recorded titles and audit history.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setRemovingItem(null)}>
                  Cancel
                </Button>
                <Button variant="danger" loading={confirmingRemove} onClick={handleConfirmRemoveItem}>
                  Remove Item
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
