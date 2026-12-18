import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ClipboardList, Plus, Trash2 } from 'lucide-react';
import { fetchClientsRequest } from '@/api/clients.api';
import { fetchClientFilingsRequest } from '@/api/filings.api';
import { fetchChecklistByIdRequest, fetchChecklistsRequest } from '@/api/checklists.api';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { FormField, Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/Badge';
import {
  ALLOWED_DOCUMENT_FORMATS,
  DEFAULT_ACCEPTED_FORMATS,
  MAX_REQUEST_FILE_SIZE_MB,
  parseAcceptedFormatsList,
  STAFF_CREATABLE_FILING_STATUSES,
  toggleFormatInList,
} from './documentRequestConstants';

function createEmptyItem() {
  return {
    localKey: `item-${Math.random().toString(36).slice(2, 10)}`,
    checklistItemId: null,
    title: '',
    description: '',
    isMandatory: true,
    acceptedFormats: DEFAULT_ACCEPTED_FORMATS,
    maxFileSizeMb: MAX_REQUEST_FILE_SIZE_MB,
    dueDate: '',
  };
}

function getTemplateItemsCount(tpl) {
  if (typeof tpl?.itemsCount === 'number') return tpl.itemsCount;
  if (typeof tpl?._count?.items === 'number') return tpl._count.items;
  if (Array.isArray(tpl?.items)) return tpl.items.length;
  return 0;
}

function normalizeSnapshotAcceptedFormats(rawValue) {
  const cleaned = String(rawValue || DEFAULT_ACCEPTED_FORMATS)
    .split(',')
    .map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  return cleaned.length > 0 ? [...new Set(cleaned)].join(',') : DEFAULT_ACCEPTED_FORMATS;
}

async function fetchAllEligibleChecklists(params, { signal } = {}) {
  const firstPage = await fetchChecklistsRequest({ ...params, page: 1, limit: 100 }, { signal });
  const firstTemplates = Array.isArray(firstPage?.templates) ? firstPage.templates : [];
  const totalPages = Number(firstPage?.pagination?.totalPages || 1);

  if (totalPages <= 1) {
    return { templates: firstTemplates };
  }

  const seenIds = new Set(firstTemplates.map((t) => t.id));
  const combined = [...firstTemplates];

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchChecklistsRequest({ ...params, page, limit: 100 }, { signal });
    const nextTemplates = Array.isArray(nextPage?.templates) ? nextPage.templates : [];
    for (const tpl of nextTemplates) {
      if (!seenIds.has(tpl.id)) {
        seenIds.add(tpl.id);
        combined.push(tpl);
      }
    }
  }

  return { templates: combined };
}

export function DocumentRequestFormDialog({
  open,
  onOpenChange,
  onSubmit,
  isSubmitting = false,
  serverError = null,
  fixedClient = null,
  fixedFiling = null,
}) {
  const { user } = useAuth();
  const actorStaffProfileId = user?.staffProfile?.id || null;

  const isFixedFiling = Boolean(fixedFiling?.id);
  const initialMode = isFixedFiling ? 'FILING_SPECIFIC' : 'CLIENT_GENERAL';

  const [requestMode, setRequestMode] = useState(initialMode);
  const [selectedClientId, setSelectedClientId] = useState(fixedClient?.id || fixedFiling?.clientId || '');
  const [selectedFilingId, setSelectedFilingId] = useState(fixedFiling?.id || '');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [loadedTemplateId, setLoadedTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [items, setItems] = useState([createEmptyItem()]);
  const [validationError, setValidationError] = useState(null);
  const [loadingChecklist, setLoadingChecklist] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRequestMode(isFixedFiling ? 'FILING_SPECIFIC' : 'CLIENT_GENERAL');
    setSelectedClientId(fixedClient?.id || fixedFiling?.clientId || '');
    setSelectedFilingId(fixedFiling?.id || '');
    setSelectedTemplateId(fixedFiling?.checklistTemplateId || '');
    setLoadedTemplateId('');
    setTitle('');
    setInstructions('');
    setDueDate('');
    setItems([createEmptyItem()]);
    setValidationError(null);
  }, [open, fixedClient?.id, fixedFiling?.id, fixedFiling?.clientId, fixedFiling?.checklistTemplateId, isFixedFiling]);

  const clientsQuery = useQuery({
    queryKey: ['doc-request-create-clients'],
    queryFn: ({ signal }) => fetchClientsRequest({ limit: 100 }, { signal }),
    enabled: open && !fixedClient?.id && !fixedFiling?.id,
  });

  const activeClients = useMemo(
    () => (clientsQuery.data?.clients || []).filter((c) => c.status !== 'INACTIVE'),
    [clientsQuery.data]
  );

  const clientFilingsQuery = useQuery({
    queryKey: ['doc-request-create-client-filings', selectedClientId],
    queryFn: ({ signal }) => fetchClientFilingsRequest(selectedClientId, { limit: 100 }, { signal }),
    enabled: open && requestMode === 'FILING_SPECIFIC' && Boolean(selectedClientId) && !isFixedFiling,
  });

  const eligibleFilings = useMemo(() => {
    if (isFixedFiling && fixedFiling) return [fixedFiling];
    const list = clientFilingsQuery.data?.filings || [];
    return list.filter(
      (f) =>
        STAFF_CREATABLE_FILING_STATUSES.has(f.status) &&
        Boolean(f.assignedStaffId) &&
        (!actorStaffProfileId || f.assignedStaffId === actorStaffProfileId)
    );
  }, [isFixedFiling, fixedFiling, clientFilingsQuery.data, actorStaffProfileId]);

  const activeFiling = useMemo(() => {
    if (isFixedFiling && fixedFiling) return fixedFiling;
    return eligibleFilings.find((f) => f.id === selectedFilingId) || null;
  }, [isFixedFiling, fixedFiling, eligibleFilings, selectedFilingId]);

  const activeFilingServiceId = activeFiling?.serviceId || activeFiling?.service?.id || '';

  useEffect(() => {
    if (!open || requestMode !== 'FILING_SPECIFIC') return;
    setSelectedTemplateId(activeFiling?.checklistTemplateId || '');
    setLoadedTemplateId('');
  }, [open, requestMode, activeFiling?.id, activeFiling?.checklistTemplateId]);

  const checklistsQuery = useQuery({
    queryKey: [
      'doc-request-eligible-checklists',
      requestMode,
      requestMode === 'FILING_SPECIFIC' ? activeFilingServiceId || 'none' : 'GENERIC',
    ],
    queryFn: ({ signal }) => {
      if (requestMode === 'CLIENT_GENERAL') {
        return fetchAllEligibleChecklists({ isActive: 'true', serviceId: 'GENERIC' }, { signal });
      }
      if (!activeFilingServiceId) {
        return Promise.resolve({ templates: [] });
      }
      return fetchAllEligibleChecklists(
        { isActive: 'true', eligibleForServiceId: activeFilingServiceId },
        { signal }
      );
    },
    enabled:
      open &&
      (requestMode === 'CLIENT_GENERAL' ||
        (requestMode === 'FILING_SPECIFIC' && Boolean(activeFilingServiceId))),
  });

  const rawTemplates = useMemo(
    () => (Array.isArray(checklistsQuery.data?.templates) ? checklistsQuery.data.templates : []),
    [checklistsQuery.data]
  );

  const availableTemplates = useMemo(
    () => rawTemplates.filter((tpl) => getTemplateItemsCount(tpl) > 0),
    [rawTemplates]
  );

  const emptyTemplates = useMemo(
    () => rawTemplates.filter((tpl) => getTemplateItemsCount(tpl) === 0),
    [rawTemplates]
  );

  useEffect(() => {
    if (!checklistsQuery.isSuccess || !selectedTemplateId) return;
    if (!availableTemplates.some((tpl) => tpl.id === selectedTemplateId)) {
      setSelectedTemplateId('');
    }
  }, [checklistsQuery.isSuccess, availableTemplates, selectedTemplateId]);

  const handleLoadTemplateItems = async (templateIdToLoad) => {
    if (!templateIdToLoad) {
      setValidationError('Select an eligible checklist template first');
      return;
    }
    setLoadingChecklist(true);
    setValidationError(null);
    try {
      const tpl = await fetchChecklistByIdRequest(templateIdToLoad);
      const tplItems = Array.isArray(tpl?.items)
        ? [...tpl.items].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        : [];
      if (tplItems.length === 0) {
        setValidationError('Selected checklist template has no items. Add requirements manually.');
        return;
      }
      setLoadedTemplateId(tpl.id || templateIdToLoad);
      setItems(
        tplItems.map((ci) => ({
          localKey: `tpl-${ci.id}-${Math.random().toString(36).slice(2, 6)}`,
          checklistItemId: ci.id,
          title: ci.title,
          description: ci.description || '',
          isMandatory: Boolean(ci.isMandatory),
          acceptedFormats: normalizeSnapshotAcceptedFormats(ci.acceptedFormats),
          maxFileSizeMb: MAX_REQUEST_FILE_SIZE_MB,
          dueDate: dueDate || '',
        }))
      );
      if (!title.trim()) {
        setTitle(`${tpl.name} — Documents Required`);
      }
    } catch (err) {
      setValidationError(err?.message || 'Unable to load checklist items');
    } finally {
      setLoadingChecklist(false);
    }
  };

  const handleMoveItem = (index, direction) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleUpdateItem = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveItem = (index) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setValidationError(null);

    if (requestMode === 'CLIENT_GENERAL' && !selectedClientId) {
      setValidationError('Please select a client');
      return;
    }
    if (requestMode === 'FILING_SPECIFIC' && !selectedFilingId) {
      setValidationError('Please select an eligible filing assigned to you');
      return;
    }
    if (title.trim().length < 3) {
      setValidationError('Request title must be at least 3 characters');
      return;
    }
    if (items.length < 1 || items.length > 50) {
      setValidationError('Between 1 and 50 requirement items are required');
      return;
    }

    const seenTitles = new Set();
    let mandatoryCount = 0;

    for (let idx = 0; idx < items.length; idx += 1) {
      const item = items[idx];
      const cleanTitle = item.title.trim().replace(/\s+/g, ' ');
      if (cleanTitle.length < 2) {
        setValidationError(`Requirement #${idx + 1} title must be at least 2 characters`);
        return;
      }
      const key = cleanTitle.toLowerCase();
      if (seenTitles.has(key)) {
        setValidationError(`Duplicate requirement title "${cleanTitle}" is not allowed`);
        return;
      }
      seenTitles.add(key);
      if (item.isMandatory) mandatoryCount += 1;

      const sizeNum = Number(item.maxFileSizeMb);
      if (!Number.isInteger(sizeNum) || sizeNum < 1 || sizeNum > MAX_REQUEST_FILE_SIZE_MB) {
        setValidationError(`Requirement #${idx + 1} max size must be between 1 and ${MAX_REQUEST_FILE_SIZE_MB} MB`);
        return;
      }
      if (dueDate && item.dueDate && item.dueDate > dueDate) {
        setValidationError(`Requirement #${idx + 1} due date cannot exceed overall request due date`);
        return;
      }
    }

    if (mandatoryCount < 1) {
      setValidationError('At least one mandatory requirement item is required');
      return;
    }

    const hasChecklistItems = items.some((i) => Boolean(i.checklistItemId));
    const effectiveTemplateId = hasChecklistItems ? loadedTemplateId : '';

    const payload = {
      ...(requestMode === 'FILING_SPECIFIC'
        ? { filingId: selectedFilingId }
        : { clientId: selectedClientId }),
      ...(effectiveTemplateId ? { checklistTemplateId: effectiveTemplateId } : {}),
      title: title.trim(),
      instructions: instructions.trim() ? instructions.trim() : null,
      dueDate: dueDate || null,
      items: items.map((item) => ({
        ...(effectiveTemplateId && item.checklistItemId
          ? { checklistItemId: item.checklistItemId }
          : {}),
        title: item.title.trim(),
        description: item.description.trim() ? item.description.trim() : null,
        isMandatory: Boolean(item.isMandatory),
        acceptedFormats: item.acceptedFormats || DEFAULT_ACCEPTED_FORMATS,
        maxFileSizeMb: Number(item.maxFileSizeMb) || MAX_REQUEST_FILE_SIZE_MB,
        dueDate: item.dueDate || null,
      })),
    };

    await onSubmit(payload);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New Document Request</DialogTitle>
          <DialogDescription>
            Create a client-general or filing-specific document request with ordered requirements and format snapshots.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {(validationError || serverError) && (
            <div className="rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger">
              {validationError || serverError?.message || 'Unable to create document request'}
              {Array.isArray(serverError?.details) && serverError.details.length > 0 && (
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  {serverError.details.map((d, i) => (
                    <li key={i}>{d.title ? `${d.title} (in "${d.existingRequestTitle}")` : d.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {!isFixedFiling && (
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setRequestMode('CLIENT_GENERAL');
                  setSelectedFilingId('');
                  setSelectedTemplateId('');
                  setLoadedTemplateId('');
                  setItems([createEmptyItem()]);
                }}
                className={`rounded-md border p-2.5 text-left text-xs transition ${
                  requestMode === 'CLIENT_GENERAL'
                    ? 'border-primary bg-indigo-50/70 text-navy'
                    : 'border-line bg-surface text-slate-600 hover:bg-slate-50'
                }`}
              >
                <p className="font-semibold">General Client Request</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  KYC, onboarding, or standalone client collection
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRequestMode('FILING_SPECIFIC');
                  setSelectedTemplateId('');
                  setLoadedTemplateId('');
                  setItems([createEmptyItem()]);
                }}
                className={`rounded-md border p-2.5 text-left text-xs transition ${
                  requestMode === 'FILING_SPECIFIC'
                    ? 'border-primary bg-indigo-50/70 text-navy'
                    : 'border-line bg-surface text-slate-600 hover:bg-slate-50'
                }`}
              >
                <p className="font-semibold">Filing-Specific Request</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Linked to an eligible compliance filing assigned to you
                </p>
              </button>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {!fixedClient && !fixedFiling && (
              <FormField label="Client" htmlFor="dr-client" required>
                <select
                  id="dr-client"
                  value={selectedClientId}
                  onChange={(e) => {
                    setSelectedClientId(e.target.value);
                    setSelectedFilingId('');
                    setSelectedTemplateId('');
                    setLoadedTemplateId('');
                  }}
                  className="h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy"
                >
                  <option value="">Select assigned client...</option>
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legalName} ({c.clientCode})
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            {requestMode === 'FILING_SPECIFIC' && !isFixedFiling && (
              <FormField
                label="Eligible Filing"
                htmlFor="dr-filing"
                required
                hint="Only operational filings assigned to you are selectable."
              >
                <select
                  id="dr-filing"
                  value={selectedFilingId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedFilingId(nextId);
                    const found = eligibleFilings.find((f) => f.id === nextId);
                    setSelectedTemplateId(found?.checklistTemplateId || '');
                    setLoadedTemplateId('');
                    setValidationError(null);
                    setItems((prev) => (prev.some((i) => i.checklistItemId) ? [createEmptyItem()] : prev));
                  }}
                  disabled={!selectedClientId}
                  className="h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-navy disabled:bg-slate-100"
                >
                  <option value="">
                    {!selectedClientId
                      ? 'Select a client first...'
                      : eligibleFilings.length === 0
                        ? 'No eligible assigned filings available'
                        : 'Select assigned filing...'}
                  </option>
                  {eligibleFilings.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.service?.code} • {f.periodLabel} ({f.status.replace(/_/g, ' ')})
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </div>

          {isFixedFiling && fixedFiling && (
            <div className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs text-slate-700">
              Linked Filing:{' '}
              <strong className="text-navy">
                {fixedFiling.service?.name} — {fixedFiling.periodLabel}
              </strong>{' '}
              ({fixedFiling.client?.legalName})
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Request Title" htmlFor="dr-title" required className="sm:col-span-2">
              <Input
                id="dr-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., GSTR-3B Monthly Supporting Records"
                maxLength={200}
              />
            </FormField>

            <FormField label="Overall Due Date" htmlFor="dr-due-date">
              <Input
                id="dr-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </FormField>
          </div>

          <FormField label="Client Instructions" htmlFor="dr-instructions">
            <textarea
              id="dr-instructions"
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              maxLength={4000}
              placeholder="Clear instructions visible to the client for this request..."
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </FormField>

          <div className="rounded-md border border-line bg-slate-50/80 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-navy">
                <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>
                  {requestMode === 'CLIENT_GENERAL'
                    ? 'Load from Generic Checklist Template (Optional)'
                    : 'Load from Eligible Checklist Template (Optional)'}
                </span>
              </div>
              {requestMode === 'FILING_SPECIFIC' && activeFiling && !activeFiling.checklistTemplateId && (
                <StatusBadge variant="neutral">Filing has no pre-linked checklist</StatusBadge>
              )}
              {requestMode === 'FILING_SPECIFIC' &&
                activeFiling?.checklistTemplateId &&
                checklistsQuery.isSuccess &&
                (availableTemplates.some((tpl) => tpl.id === activeFiling.checklistTemplateId) ? (
                  <StatusBadge variant="teal">Linked to filing checklist</StatusBadge>
                ) : (
                  <StatusBadge variant="warning">Filing linked checklist unavailable</StatusBadge>
                ))}
            </div>

            {checklistsQuery.isError && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-danger/30 bg-red-50 px-3 py-2 text-xs text-danger">
                <span>
                  {checklistsQuery.error?.message || 'Unable to load eligible checklist templates.'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => checklistsQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select checklist template"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                disabled={
                  (requestMode === 'FILING_SPECIFIC' && !activeFiling) ||
                  checklistsQuery.isLoading ||
                  checklistsQuery.isError
                }
                className="h-8 flex-1 min-w-[200px] rounded-md border border-line bg-surface px-2.5 text-xs text-navy disabled:bg-slate-100"
              >
                <option value="">
                  {requestMode === 'FILING_SPECIFIC' && !activeFiling
                    ? 'Select an assigned filing first...'
                    : checklistsQuery.isLoading
                      ? 'Loading eligible checklist templates...'
                      : checklistsQuery.isError
                        ? 'Unable to load checklist templates'
                        : availableTemplates.length === 0
                          ? emptyTemplates.length > 0
                            ? 'No non-empty eligible templates available (add requirements manually)'
                            : 'No eligible active templates found (create requirements manually)'
                          : 'Select an eligible template to load items...'}
                </option>
                {availableTemplates.map((tpl) => {
                  const itemCount = getTemplateItemsCount(tpl);
                  return (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}{' '}
                      {tpl.serviceId
                        ? `(${tpl.service?.code || 'Service'}${tpl.isDefaultForService ? ' • Default' : ''})`
                        : '(Generic)'}{' '}
                      — {itemCount} {itemCount === 1 ? 'item' : 'items'}
                    </option>
                  );
                })}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={loadingChecklist}
                disabled={!selectedTemplateId || checklistsQuery.isLoading || checklistsQuery.isError}
                onClick={() => handleLoadTemplateItems(selectedTemplateId)}
              >
                Load Checklist Items
              </Button>
            </div>

            {checklistsQuery.isSuccess && emptyTemplates.length > 0 && (
              <p className="text-[11px] text-slate-500">
                Excluded empty active template{emptyTemplates.length === 1 ? '' : 's'} with 0 items:{' '}
                <span className="font-medium text-slate-700">
                  {emptyTemplates.map((t) => t.name).join(', ')}
                </span>{' '}
                (add checklist items in Services &amp; Checklists before loading).
              </p>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-navy">
                  Document Requirements ({items.length}/50)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Customize titles, mandatory flags, allowed file formats, max MB, and optional item deadlines.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={items.length >= 50}
                onClick={() => setItems((prev) => [...prev, createEmptyItem()])}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Requirement
              </Button>
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => {
                const selectedFormats = parseAcceptedFormatsList(item.acceptedFormats);
                return (
                  <div
                    key={item.localKey}
                    className="rounded-md border border-line bg-surface p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-navy tabular-nums">
                          {idx + 1}
                        </span>
                        {item.checklistItemId && (
                          <StatusBadge variant="teal">Checklist Snapshot</StatusBadge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === 0}
                          onClick={() => handleMoveItem(idx, -1)}
                          aria-label={`Move requirement ${idx + 1} up`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === items.length - 1}
                          onClick={() => handleMoveItem(idx, 1)}
                          aria-label={`Move requirement ${idx + 1} down`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={items.length <= 1}
                          onClick={() => handleRemoveItem(idx)}
                          aria-label={`Remove requirement ${idx + 1}`}
                          className="text-danger hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-4">
                      <FormField label="Requirement Title" required className="sm:col-span-2">
                        <Input
                          value={item.title}
                          onChange={(e) => handleUpdateItem(idx, 'title', e.target.value)}
                          placeholder="e.g., Sales Register Excel Export"
                          maxLength={200}
                        />
                      </FormField>
                      <FormField label="Max Size (MB)">
                        <Input
                          type="number"
                          min={1}
                          max={MAX_REQUEST_FILE_SIZE_MB}
                          value={item.maxFileSizeMb}
                          onChange={(e) => handleUpdateItem(idx, 'maxFileSizeMb', e.target.value)}
                        />
                      </FormField>
                      <FormField label="Item Due Date">
                        <Input
                          type="date"
                          value={item.dueDate}
                          max={dueDate || undefined}
                          onChange={(e) => handleUpdateItem(idx, 'dueDate', e.target.value)}
                        />
                      </FormField>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-3 sm:items-center">
                      <div className="sm:col-span-2">
                        <Input
                          value={item.description}
                          onChange={(e) => handleUpdateItem(idx, 'description', e.target.value)}
                          placeholder="Optional guidance or format notes for this document..."
                          maxLength={2000}
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-navy cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(item.isMandatory)}
                          onChange={(e) => handleUpdateItem(idx, 'isMandatory', e.target.checked)}
                          className="h-4 w-4 rounded border-line text-primary"
                        />
                        Mandatory Requirement
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] font-medium text-slate-500 mr-1">Formats:</span>
                      {ALLOWED_DOCUMENT_FORMATS.map((ext) => {
                        const checked = selectedFormats.includes(ext);
                        return (
                          <button
                            key={ext}
                            type="button"
                            onClick={() =>
                              handleUpdateItem(
                                idx,
                                'acceptedFormats',
                                toggleFormatInList(item.acceptedFormats, ext)
                              )
                            }
                            className={`rounded px-2 py-0.5 text-[11px] font-mono uppercase border transition ${
                              checked
                                ? 'border-primary bg-indigo-50 text-primary font-semibold'
                                : 'border-line bg-slate-50 text-slate-500 hover:text-navy'
                            }`}
                          >
                            {ext}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Create Document Request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
