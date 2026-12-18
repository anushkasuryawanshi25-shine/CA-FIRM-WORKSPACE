import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderArchive, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  createStandaloneDocumentRequest,
  documentKeys,
  fetchFilingDocumentsRequest,
  uploadStandaloneDocumentVersionRequest,
} from '@/api/documents.api';
import { invalidateDocumentLifecycleQueries } from '@/api/invalidation';
import { useAuth } from '@/features/auth/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { STAFF_CREATABLE_FILING_STATUSES } from '@/features/documentRequests/documentRequestConstants';
import { DocumentsTableSection } from './DocumentsTableSection';
import { StandaloneDocumentUploadDialog } from './StandaloneDocumentUploadDialog';
import { StandaloneVersionUploadDialog } from './StandaloneVersionUploadDialog';

export function FilingDocumentsSection({ filing, role = 'ADMIN', actorScope }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [versionTargetDoc, setVersionTargetDoc] = useState(null);
  const [versionProgress, setVersionProgress] = useState(0);

  const isStaff = role === 'STAFF';
  const isAdmin = role === 'ADMIN';
  const isClient = role === 'CLIENT';
  const basePath = isClient ? '/client/documents' : isAdmin ? '/admin/documents' : '/staff/documents';

  const canStaffUploadFilingStandalone = Boolean(
    isStaff &&
      filing?.client?.status !== 'INACTIVE' &&
      STAFF_CREATABLE_FILING_STATUSES.has(filing?.status) &&
      user?.staffProfile?.id &&
      filing?.assignedStaffId === user.staffProfile.id
  );

  const params = { page, limit: 10, sortBy: 'updatedAt', sortOrder: 'desc' };

  const docsQuery = useQuery({
    queryKey: documentKeys.filingList(filing.id, actorScope, params),
    queryFn: ({ signal }) => fetchFilingDocumentsRequest(filing.id, params, { signal }),
    enabled: Boolean(filing?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
    placeholderData: (prev) => prev,
  });

  const createMutation = useMutation({
    mutationFn: (formData) =>
      createStandaloneDocumentRequest(formData, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      }),
    onSuccess: async (res) => {
      toast.success('Filing document uploaded to vault');
      setUploadOpen(false);
      setUploadProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        documentId: res?.document?.id,
        clientId: filing.clientId,
        filingId: filing.id,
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
      toast.success(`Uploaded v${res?.version?.versionNumber || ''}`);
      setVersionTargetDoc(null);
      setVersionProgress(0);
      await invalidateDocumentLifecycleQueries(queryClient, {
        documentId: res?.document?.id,
        clientId: filing.clientId,
        filingId: filing.id,
      });
    },
    onError: () => setVersionProgress(0),
  });

  const counts = docsQuery.data?.counts || { total: 0, totalVersions: 0 };
  const docSummary = filing.documentCollectionSummary;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderArchive className="h-4 w-4 text-primary" aria-hidden="true" />
            Filing Documents ({counts.total})
          </CardTitle>
          <CardDescription>
            {isClient
              ? 'Documents submitted or stored specifically for this compliance filing.'
              : 'Filing-linked submissions and working documents (distinct from general client KYC records).'}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {docSummary && docSummary.mandatoryRequirements > 0 && (
            <StatusBadge
              variant={docSummary.mandatoryOutstanding === 0 ? 'success' : 'warning'}
              className="tabular-nums"
            >
              {docSummary.mandatoryAccepted}/{docSummary.mandatoryRequirements} Mandatory Accepted
            </StatusBadge>
          )}
          <StatusBadge variant="neutral" className="tabular-nums">
            {counts.totalVersions} Versions
          </StatusBadge>
          {canStaffUploadFilingStandalone && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                createMutation.reset();
                setUploadOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Upload Filing Doc
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent>
        <DocumentsTableSection
          documents={docsQuery.data?.documents || []}
          pagination={docsQuery.data?.pagination}
          isLoading={docsQuery.isLoading}
          isError={docsQuery.isError}
          error={docsQuery.error}
          onRetry={() => docsQuery.refetch()}
          onPageChange={setPage}
          role={role}
          basePath={basePath}
          hideClientColumn
          hideFilingColumn
          onUploadStandaloneVersion={(doc) => {
            versionMutation.reset();
            setVersionTargetDoc(doc);
          }}
        />

        {canStaffUploadFilingStandalone && (
          <>
            <StandaloneDocumentUploadDialog
              open={uploadOpen}
              onOpenChange={setUploadOpen}
              fixedClient={filing.client}
              fixedFiling={filing}
              actorStaffProfileId={user?.staffProfile?.id}
              onUpload={(fd) => createMutation.mutateAsync(fd)}
              isSubmitting={createMutation.isPending}
              uploadProgress={uploadProgress}
              serverError={createMutation.error}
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
      </CardContent>
    </Card>
  );
}
