import React, { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderArchive, RotateCcw, Search, X } from 'lucide-react';
import { documentKeys, fetchDocumentsRequest } from '@/api/documents.api';
import { useAuth } from '@/features/auth/AuthContext';
import { useCatalogFilters, useCancelStaleQuery } from '@/features/services/useCatalogFilters';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { DocumentsTableSection } from './DocumentsTableSection';
import { DOCUMENT_REVIEW_FILTER_OPTIONS, DOCUMENT_SORT_OPTIONS } from './documentConstants';

const INITIAL_FILTERS = {
  sourceType: 'ALL',
  reviewStatus: 'ALL',
};

export function ClientPortalDocumentsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const actorScope = `CLIENT:${user?.id || 'anon'}`;

  const filters = useCatalogFilters({
    defaultSort: 'updatedAt:desc',
    initialFilters: INITIAL_FILTERS,
  });

  const queryParams = useMemo(() => {
    const p = {
      page: filters.state.page,
      limit: 15,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    };
    if (filters.state.appliedSearch) p.search = filters.state.appliedSearch;
    if (filters.state.filters.sourceType !== 'ALL') p.sourceType = filters.state.filters.sourceType;
    if (filters.state.filters.reviewStatus !== 'ALL') p.reviewStatus = filters.state.filters.reviewStatus;
    return p;
  }, [filters.state, filters.sortBy, filters.sortOrder]);

  const queryKey = documentKeys.list(actorScope, queryParams);
  useCancelStaleQuery(queryClient, queryKey);

  const docsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchDocumentsRequest(queryParams, { signal }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
    placeholderData: (prev) => prev,
  });

  const counts = docsQuery.data?.counts || {
    total: 0,
    totalVersions: 0,
    accepted: 0,
    correctionRequired: 0,
    pendingReview: 0,
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-navy flex items-center gap-2">
          <FolderArchive className="h-6 w-6 text-primary" aria-hidden="true" />
          My Document Vault
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          View and download all documents submitted or stored for your linked organizations.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Documents</p>
            <p className="mt-1 font-display text-2xl font-bold text-navy tabular-nums">{counts.total}</p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{counts.totalVersions} versions stored</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Accepted</p>
            <p className="mt-1 font-display text-2xl font-bold text-emerald-600 tabular-nums">{counts.accepted}</p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{counts.pendingReview} under firm review</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Correction Needed</p>
            <p className="mt-1 font-display text-2xl font-bold text-danger tabular-nums">{counts.correctionRequired}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Re-upload via Document Requests</p>
          </CardContent>
        </Card>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          filters.submitSearch();
        }}
        className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3.5"
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            type="text"
            aria-label="Search my documents"
            placeholder="Search by document title or filename..."
            value={filters.state.searchInput}
            onChange={(e) => filters.setSearchInput(e.target.value)}
            className="pl-9 pr-8"
          />
          {filters.state.searchInput && (
            <button
              type="button"
              onClick={() => filters.setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy"
              aria-label="Clear search text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Button type="submit" variant="outline" size="sm">
          Search
        </Button>

        <select
          aria-label="Filter by verification status"
          value={filters.state.filters.reviewStatus}
          onChange={(e) => filters.setFilter('reviewStatus', e.target.value)}
          className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
        >
          {DOCUMENT_REVIEW_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort documents"
          value={filters.state.sort}
          onChange={(e) => filters.setSort(e.target.value)}
          className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
        >
          {DOCUMENT_SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <Button type="button" variant="ghost" size="sm" onClick={() => filters.clearAll()}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Clear Filters
        </Button>
      </form>

      <DocumentsTableSection
        documents={docsQuery.data?.documents || []}
        pagination={docsQuery.data?.pagination}
        isLoading={docsQuery.isLoading}
        isError={docsQuery.isError}
        error={docsQuery.error}
        onRetry={() => docsQuery.refetch()}
        onPageChange={filters.setPage}
        role="CLIENT"
        basePath="/client/documents"
      />
    </div>
  );
}
