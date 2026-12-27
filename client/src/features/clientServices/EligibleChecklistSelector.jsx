import React, { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Search, Star, X } from 'lucide-react';
import { fetchChecklistsRequest } from '@/api/checklists.api';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { SEARCH_DEBOUNCE_MS, useCancelStaleQuery } from '../services/useCatalogFilters';

const PAGE_LIMIT = 20;

export function EligibleChecklistSelector({
  serviceId,
  selectedTemplateId,
  initialTemplate = null,
  onChangeTemplateId,
  autoSelectDefault = false,
  disabled = false,
}) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [autoAppliedServiceId, setAutoAppliedServiceId] = useState(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setSearchInput('');
    setDebouncedSearch('');
    setAutoAppliedServiceId(null);
  }, [serviceId]);

  const templatesQueryKey = ['eligible-checklists-selector', { serviceId, search: debouncedSearch }];
  useCancelStaleQuery(templatesQueryKey, Boolean(serviceId));

  const templatesQuery = useInfiniteQuery({
    queryKey: templatesQueryKey,
    queryFn: ({ pageParam = 1, signal }) =>
      fetchChecklistsRequest(
        {
          page: pageParam,
          limit: PAGE_LIMIT,
          isActive: 'true',
          eligibleForServiceId: serviceId,
          search: debouncedSearch || undefined,
        },
        { signal }
      ),
    getNextPageParam: (lastPage) => {
      const p = lastPage?.pagination;
      return p && p.page < p.totalPages ? p.page + 1 : undefined;
    },
    initialPageParam: 1,
    enabled: Boolean(serviceId),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey?.[1]?.serviceId === serviceId ? previousData : undefined,
  });

  const pages = templatesQuery.data?.pages || [];
  const loadedTemplates = pages.flatMap((p) => p.templates || []);
  const totalTemplates = pages[0]?.pagination?.total ?? loadedTemplates.length;

  useEffect(() => {
    if (!autoSelectDefault || !serviceId || debouncedSearch !== '' || autoAppliedServiceId === serviceId) {
      return;
    }
    if (templatesQuery.isSuccess) {
      const defaultTpl = loadedTemplates.find((t) => t.serviceId === serviceId && t.isDefaultForService);
      if (defaultTpl) {
        onChangeTemplateId(defaultTpl.id);
      } else {
        onChangeTemplateId('');
      }
      setAutoAppliedServiceId(serviceId);
    }
  }, [
    autoSelectDefault,
    serviceId,
    debouncedSearch,
    autoAppliedServiceId,
    templatesQuery.isSuccess,
    loadedTemplates,
    onChangeTemplateId,
  ]);

  if (!serviceId) {
    return (
      <p className="rounded-md border border-dashed border-line bg-slate-50/70 px-3 py-2 text-xs text-slate-500">
        Select an active firm service first to load eligible checklist templates.
      </p>
    );
  }

  const storedInactive =
    initialTemplate && initialTemplate.id === selectedTemplateId && !initialTemplate.isActive;

  return (
    <div className="space-y-2 rounded-md border border-line bg-slate-50/50 p-3">
      {storedInactive && (
        <div
          className="rounded-md border border-amber-200 bg-warning-soft/70 px-2.5 py-2 text-xs text-warning"
          role="alert"
        >
          Current template <strong>{initialTemplate.name}</strong> is inactive. Select an active eligible template
          or choose &ldquo;No checklist template&rdquo; before saving or reactivating.
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
        <Input
          ref={searchInputRef}
          aria-label="Search eligible checklist templates"
          placeholder="Search eligible service or generic templates..."
          value={searchInput}
          disabled={disabled}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setDebouncedSearch(searchInput.trim());
            }
          }}
          className="h-8 pl-8 pr-7 text-xs"
        />
        {searchInput && !disabled && (
          <button
            type="button"
            aria-label="Clear checklist selector search"
            onClick={() => {
              setSearchInput('');
              setDebouncedSearch('');
              searchInputRef.current?.focus();
            }}
            className="absolute right-1.5 top-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="max-h-44 space-y-1 overflow-y-auto pr-1" role="radiogroup" aria-label="Checklist template selection">
        <label
          className={`flex items-center justify-between rounded border px-2.5 py-1.5 text-xs ${
            selectedTemplateId === ''
              ? 'border-primary bg-indigo-50/70 text-navy font-medium'
              : 'border-line bg-surface text-slate-600 hover:border-slate-300'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          <span className="flex items-center gap-2">
            <input
              type="radio"
              name="eligible-checklist-template"
              value=""
              disabled={disabled}
              checked={selectedTemplateId === ''}
              onChange={() => onChangeTemplateId('')}
              className="text-primary focus:ring-primary"
            />
            <span>No checklist template (optional / unattached)</span>
          </span>
        </label>

        {templatesQuery.isPending && pages.length === 0 ? (
          <p className="px-2 py-2 text-xs text-slate-500">Loading eligible checklist templates...</p>
        ) : templatesQuery.isError ? (
          <p className="px-2 py-2 text-xs text-danger">Unable to load eligible checklist templates.</p>
        ) : loadedTemplates.length === 0 ? (
          <p className="px-2 py-2 text-xs text-slate-500">No active eligible templates match your search.</p>
        ) : (
          loadedTemplates.map((tpl) => {
            const isSelected = selectedTemplateId === tpl.id;
            return (
              <label
                key={tpl.id}
                className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-xs ${
                  isSelected
                    ? 'border-primary bg-indigo-50/70 text-navy font-medium'
                    : 'border-line bg-surface text-slate-700 hover:border-slate-300'
                } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="radio"
                    name="eligible-checklist-template"
                    value={tpl.id}
                    disabled={disabled}
                    checked={isSelected}
                    onChange={() => onChangeTemplateId(tpl.id)}
                    className="shrink-0 text-primary focus:ring-primary"
                  />
                  <span className="truncate">{tpl.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {tpl.isDefaultForService && (
                    <StatusBadge variant="primary">
                      <Star className="h-3 w-3" aria-hidden="true" />
                      Default
                    </StatusBadge>
                  )}
                  {!tpl.serviceId && <StatusBadge variant="neutral">Generic</StatusBadge>}
                  <span className="text-[11px] text-slate-500">{tpl.itemsCount} items</span>
                </span>
              </label>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>
          Showing {loadedTemplates.length} of {totalTemplates} eligible template{totalTemplates === 1 ? '' : 's'}
        </span>
        {templatesQuery.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={templatesQuery.isFetchingNextPage || disabled}
            onClick={() => templatesQuery.fetchNextPage()}
          >
            {templatesQuery.isFetchingNextPage ? 'Loading...' : 'Load more'}
          </Button>
        )}
      </div>
    </div>
  );
}
