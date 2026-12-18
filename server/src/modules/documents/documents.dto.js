export const DOCUMENT_INTERNAL_INCLUDE = {
  client: {
    select: {
      id: true,
      clientCode: true,
      legalName: true,
      status: true,
    },
  },
  filing: {
    select: {
      id: true,
      filingPeriodKey: true,
      periodLabel: true,
      financialYear: true,
      status: true,
      assignedStaffId: true,
      service: {
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
        },
      },
    },
  },
  requestItem: {
    select: {
      id: true,
      documentRequestId: true,
      title: true,
      isMandatory: true,
      status: true,
      acceptedFormats: true,
      maxFileSizeMb: true,
      latestRejectionReason: true,
      acceptedAt: true,
      acceptedById: true,
      updatedAt: true,
      documentRequest: {
        select: {
          id: true,
          title: true,
          status: true,
          assignedStaffId: true,
          filingId: true,
        },
      },
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
  versions: {
    orderBy: [{ versionNumber: 'desc' }],
    include: {
      uploadedBy: {
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
        },
      },
      reviews: {
        orderBy: [{ reviewedAt: 'desc' }, { id: 'desc' }],
        include: {
          reviewer: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
            },
          },
        },
      },
    },
  },
};

export function formatDocumentReviewForActor(review, actorRole) {
  if (!review) return null;
  const base = {
    id: review.id,
    requestItemId: review.requestItemId,
    documentVersionId: review.documentVersionId,
    decision: review.decision,
    remarks: review.remarks || null,
    reviewedAt: review.reviewedAt,
  };

  if (actorRole === 'CLIENT') {
    return {
      ...base,
      reviewerLabel: 'Compliance Team',
    };
  }

  return {
    ...base,
    reviewerId: review.reviewerId,
    reviewer: review.reviewer
      ? {
          id: review.reviewer.id,
          fullName: review.reviewer.fullName,
          email: review.reviewer.email,
          role: review.reviewer.role,
        }
      : null,
  };
}

export function formatDocumentVersionForActor(version, actorRole) {
  if (!version) return null;
  const reviews = Array.isArray(version.reviews)
    ? version.reviews.map((rev) => formatDocumentReviewForActor(rev, actorRole))
    : [];

  // Never expose storedFileName, storageFolder, sha256Hash, or duplicateOfVersionId to CLIENT
  const base = {
    id: version.id,
    documentId: version.documentId,
    versionNumber: version.versionNumber,
    originalFileName: version.originalFileName,
    mimeType: version.mimeType,
    fileSizeBytes: version.fileSizeBytes,
    uploadSource: version.uploadSource,
    isDuplicateHash: Boolean(version.isDuplicateHash),
    isCurrent: Boolean(version.isCurrent),
    createdAt: version.createdAt,
    latestReview: reviews[0] || null,
    reviews,
  };

  if (actorRole === 'CLIENT') {
    return {
      ...base,
      uploaderLabel:
        version.uploadSource === 'CLIENT_PORTAL'
          ? 'Client Portal'
          : version.uploadSource === 'STAFF_OFFLINE_UPLOAD'
            ? 'Firm Staff (Offline Upload)'
            : 'Firm Filing Evidence',
    };
  }

  return {
    ...base,
    sha256Hash: version.sha256Hash,
    duplicateOfVersionId: version.duplicateOfVersionId || null,
    uploadedById: version.uploadedById,
    uploadedBy: version.uploadedBy
      ? {
          id: version.uploadedBy.id,
          fullName: version.uploadedBy.fullName,
          email: version.uploadedBy.email,
          role: version.uploadedBy.role,
        }
      : null,
  };
}

export function formatDocumentForActor(
  doc,
  { actorRole, actorStaffProfileId = null, canManageStandaloneVersions = false }
) {
  const versions = Array.isArray(doc.versions)
    ? doc.versions.map((v) => formatDocumentVersionForActor(v, actorRole))
    : [];
  const currentVersion =
    versions.find((v) => v.isCurrent) ||
    versions.find((v) => v.versionNumber === doc.currentVersionNumber) ||
    versions[0] ||
    null;

  const isStandalone = !doc.requestItemId;
  const verificationStatus = isStandalone
    ? 'STANDALONE_STORED'
    : doc.requestItem?.status || 'REQUESTED';
  const verificationStatusLabel = isStandalone
    ? 'Stored (Not subject to request verification)'
    : verificationStatus.replace(/_/g, ' ');

  const base = {
    id: doc.id,
    clientId: doc.clientId,
    filingId: doc.filingId || null,
    requestItemId: doc.requestItemId || null,
    documentRequestId: doc.requestItem?.documentRequestId || null,
    sourceType: isStandalone ? 'STANDALONE' : 'REQUEST_LINKED',
    title: doc.title,
    category: doc.category,
    currentVersionNumber: doc.currentVersionNumber,
    versionsCount: versions.length || doc.currentVersionNumber,
    verificationStatus,
    verificationStatusLabel,
    isStandalone,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    client: doc.client
      ? {
          id: doc.client.id,
          clientCode: doc.client.clientCode,
          legalName: doc.client.legalName,
          ...(actorRole === 'CLIENT' ? {} : { status: doc.client.status }),
        }
      : null,
    filing: doc.filing
      ? {
          id: doc.filing.id,
          filingPeriodKey: doc.filing.filingPeriodKey,
          periodLabel: doc.filing.periodLabel,
          financialYear: doc.filing.financialYear,
          status: doc.filing.status,
          service: doc.filing.service || null,
        }
      : null,
    requestItem: doc.requestItem
      ? {
          id: doc.requestItem.id,
          documentRequestId: doc.requestItem.documentRequestId,
          title: doc.requestItem.title,
          isMandatory: Boolean(doc.requestItem.isMandatory),
          status: doc.requestItem.status,
          latestRejectionReason: doc.requestItem.latestRejectionReason || null,
          requestTitle: doc.requestItem.documentRequest?.title || null,
          requestStatus: doc.requestItem.documentRequest?.status || null,
        }
      : null,
    currentVersion,
    versions,
  };

  if (actorRole === 'CLIENT') {
    return base;
  }

  return {
    ...base,
    createdById: doc.createdById,
    createdBy: doc.createdBy
      ? {
          id: doc.createdBy.id,
          fullName: doc.createdBy.fullName,
          email: doc.createdBy.email,
          role: doc.createdBy.role,
        }
      : null,
    permissions: {
      canDownload: true,
      canUploadStandaloneVersion: Boolean(isStandalone && canManageStandaloneVersions),
      isResponsibleStaffForRequest: Boolean(
        !isStandalone &&
          actorRole === 'STAFF' &&
          actorStaffProfileId &&
          doc.requestItem?.documentRequest?.assignedStaffId === actorStaffProfileId
      ),
    },
  };
}
