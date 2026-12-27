import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderArchive, Plus, RotateCcw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  createStandaloneDocumentRequest,
  documentKeys,
  fetchDocumentsRequest,
  uploadStandaloneDocumentVersionRequest,
} from '@/api/documents.api';
import { fetchClientsRequest } from '@/api/clients.api';
import { invalidateDocumentLifecycleQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { useCatalogFilters, useCancelStaleQuery } from '@/features/services/useCatalogFilters';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { DocumentsTableSection } from './DocumentsTableSection';
import { StandaloneDocumentUploadDialog } from './StandaloneDocumentUploadDialog';
import { StandaloneVersionUploadDialog } from './StandaloneVersionUploadDialog';
import {
  DOCUMENT_CATEGORY_OPTIONS,
  DOCUMENT_REVIEW_FILTER_OPTIONS,
  DOCUMENT_SORT_OPTIONS,
  DOCUMENT_SOURCE_OPTIONS,
} from './documentConstants';

const INITIAL_FILTERS = {
  scope: 'ALL',
  sourceType: 'ALL',
  category: 'ALL',
  reviewStatus: 'ALL',
  clientId: '',
  duplicateOnly: 'ALL',
};

export function DocumentsDirectoryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const role = user?.role || 'STAFF';
  const isAdmin = role === 'ADMIN';
  const isStaff = role === 'STAFF';
  const actorScope = `${role}:${user?.id || 'anon'}`;
  const basePath = isAdmin ? '/admin/documents' : '/staff/documents';
  const searchInputRef = useRef(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [versionTargetDoc, setVersionTargetDoc] = useState(null);
  const [versionProgress, setVersionProgress] = useState(0);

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
    if (filters.state.filters.scope && filters.state.filters.scope !== 'ALL') p.scope = filters.state.filters.scope;
    if (filters.state.filters.sourceType && filters.state.filters.sourceType !== 'ALL') {
      p.sourceType = filters.state.filters.sourceType;
    }
    if (filters.state.filters.category && filters.state.filters.category !== 'ALL') {
      p.category = filters.state.filters.category;
    }
    if (filters.state.filters.reviewStatus && filters.state.filters.reviewStatus !== 'ALL') {
      p.reviewStatus = filters.state.filters.reviewStatus;
    }
    if (filters.state.filters.clientId) p.clientId = filters.state.filters.clientId;
    if (filters.state.filters.duplicateOnly !== 'ALL') p.duplicateOnly = filters.state.filters.duplicateOnly;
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

  const clientsQuery = useQuery({
    queryKey: ['doc-vault-filter-clients', actorScope],
    queryFn: () => fetchClientsRequest({ limit: 100 }),
  });

  const createStandaloneMutation = useMutation({
    mutationFn: (formData) =>
      createStandaloneDocumentRequest(formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success('Standalone document uploaded to vault');
      setCreateOpen(false);
      setUploadProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        documentId: res?.document?.id,
        clientId: res?.document?.clientId,
        filingId: res?.document?.filingId,
      });
    },
    onError: () => setUploadProgress(0),
  });

  const versionMutation = useMutation({
    mutationFn: ({ docId, formData }) =>
      uploadStandaloneDocumentVersionRequest(docId, formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setVersionProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Uploaded v${res?.version?.versionNumber || ''} to document`);
      setVersionTargetDoc(null);
      setVersionProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        documentId: res?.document?.id,
        clientId: res?.document?.clientId,
        filingId: res?.document?.filingId,
      });
    },
    onError: () => setVersionProgress(0),
  });

  const counts = docsQuery.data?.counts || {
    total: 0,
    totalVersions: 0,
    pendingReview: 0,
    accepted: 0,
    correctionRequired: 0,
    standalone: 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] sm:leading-tight font-bold tracking-tight text-navy flex items-center gap-2.5">
            <FolderArchive className="h-6 w-6 text-primary" aria-hidden="true" />
            {isAdmin ? 'Firm Document Vault' : 'Document Vault & Review Queue'}
          </h1>
          <p className="mt-1.5 text-[15px] leading-relaxed text-secondary">
            {isAdmin
              ? 'Monitor all firm-wide uploaded documents, review workloads, versions, and authorized downloads.'
              : 'Browse authorized client documents, filter pending verification queues, and manage standalone vault files.'}
          </p>
        </div>

        {isStaff && (
          <Button
            type="button"
            onClick={() => {
              createStandaloneMutation.reset();
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Upload Standalone Document
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Logical Documents</p>
            <p className="mt-1.5 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
              {counts.total}
            </p>
            <p className="mt-1 text-[13px] text-secondary tabular-nums">
              {counts.totalVersions} total stored versions
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Pending Verification</p>
            <p className="mt-1.5 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-teal tabular-nums">
              {counts.pendingReview}
            </p>
            <p className="mt-1 text-[13px] text-secondary">Submitted, Resubmitted &amp; Under Review</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Correction Required</p>
            <p className="mt-1.5 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-danger tabular-nums">
              {counts.correctionRequired}
            </p>
            <p className="mt-1 text-[13px] text-secondary">Awaiting client or offline resubmission</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Standalone Vault</p>
            <p className="mt-1.5 font-display text-[28px] sm:text-[30px] leading-tight font-bold text-navy tabular-nums">
              {counts.standalone}
            </p>
            <p className="mt-1 text-[13px] text-secondary tabular-nums">{counts.accepted} request items accepted</p>
          </CardContent>
        </Card>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          filters.submitSearch();
        }}
        className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary" aria-hidden="true" />
            <Input
              ref={searchInputRef}
              type="text"
              aria-label="Search documents"
              placeholder="Search document title, original filename, client, or filing..."
              value={filters.state.searchInput}
              onChange={(e) => filters.setSearchInput(e.target.value)}
              className="pl-9 pr-8"
            />
            {filters.state.searchInput && (
              <button
                type="button"
                onClick={() => filters.setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary hover:text-navy"
                aria-label="Clear search text"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" size="sm">
              Search
            </Button>

            {isStaff && (
              <select
                aria-label="Document scope filter"
                value={filters.state.filters.scope}
                onChange={(e) => filters.setFilter('scope', e.target.value)}
                className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
              >
                <option value="ALL">All Accessible Documents</option>
                <option value="MY_REVIEWS">My Pending Review Queue</option>
                <option value="FILING_SPECIFIC">Filing-Linked Only</option>
                <option value="CLIENT_GENERAL">Client-General Only</option>
              </select>
            )}

            <select
              aria-label="Filter by source type"
              value={filters.state.filters.sourceType}
              onChange={(e) => filters.setFilter('sourceType', e.target.value)}
              className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
            >
              {DOCUMENT_SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by verification status"
              value={filters.state.filters.reviewStatus}
              onChange={(e) => filters.setFilter('reviewStatus', e.target.value)}
              className="h-9 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-navy"
            >
              {DOCUMENT_REVIEW_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
          <select
            aria-label="Filter by category"
            value={filters.state.filters.category}
            onChange={(e) => filters.setFilter('category', e.target.value)}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            {DOCUMENT_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            value={filters.state.filters.clientId}
            onChange={(e) => filters.setFilter('clientId', e.target.value)}
            className="h-8 max-w-[230px] rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
          >
            <option value="">All Accessible Clients</option>
            {(clientsQuery.data?.clients || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName} ({c.clientCode})
              </option>
            ))}
          </select>

          <select
            aria-label="Sort documents"
            value={filters.state.sort}
            onChange={(e) => filters.setSort(e.target.value)}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-navy"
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
        </div>
      </form>

      <DocumentsTableSection
        documents={docsQuery.data?.documents || []}
        pagination={docsQuery.data?.pagination}
        isLoading={docsQuery.isLoading}
        isError={docsQuery.isError}
        error={docsQuery.error}
        onRetry={() => docsQuery.refetch()}
        onPageChange={filters.setPage}
        role={role}
        basePath={basePath}
        onUploadStandaloneVersion={(doc) => {
          versionMutation.reset();
          setVersionTargetDoc(doc);
        }}
      />

      {isStaff && (
        <>
          <StandaloneDocumentUploadDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            actorStaffProfileId={user?.staffProfile?.id}
            onUpload={(fd) => createStandaloneMutation.mutateAsync(fd)}
            isSubmitting={createStandaloneMutation.isPending}
            uploadProgress={uploadProgress}
            serverError={createStandaloneMutation.error}
          />
          <StandaloneVersionUploadDialog
            open={Boolean(versionTargetDoc)}
            onOpenChange={(open) => !open && setVersionTargetDoc(null)}
            document={versionTargetDoc}
            onUploadVersion={(docId, fd) => versionMutation.mutateAsync({ docId, formData: fd })}
            onRefreshLatest={() => docsQuery.refetch()}
            isSubmitting={versionMutation.isPending}
            uploadProgress={versionProgress}
            serverError={versionMutation.error}
          />
        </>
      )}
    </div>
  );
}
