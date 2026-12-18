import crypto from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { ALLOWED_DOCUMENT_FORMATS } from '../checklists/checklists.validation.js';
import { getMaxUploadSizeMb, STORAGE_FOLDERS } from '../../config/storage.js';
import { AppError } from '../../utils/AppError.js';
import { isTransientMysqlLockError } from '../../utils/prismaErrors.js';
import { assertClientAccess } from '../clients/clients.access.js';
import { recordAuditEvent } from '../audit/audit.service.js';
import { getTodayUtcMidnight } from '../filings/filings.period.js';
import {
  buildSafeContentDispositionHeader,
  validateUploadedTempFile,
} from '../../services/fileValidation.service.js';
import {
  cleanupTempFileSafe,
  generateStoredFileName,
  promoteTempFileToPrivateStorage,
  verifyAndOpenDownloadStream,
  verifyCommittedStorageFileBeforeRollbackCleanup,
} from '../../services/storage.service.js';
import {
  computeCollectionProgress,
  deriveSynchronizedDocumentRequestStatus,
  NON_TERMINAL_DOCUMENT_REQUEST_STATUSES,
} from '../documentRequests/documentRequests.status.js';
import {
  DOCUMENT_REQUEST_INTERNAL_INCLUDE,
  formatDocumentRequestForActor,
  STAFF_CREATABLE_FILING_STATES,
} from '../documentRequests/documentRequests.dto.js';
import {
  DOCUMENT_INTERNAL_INCLUDE,
  formatDocumentForActor,
  formatDocumentReviewForActor,
  formatDocumentVersionForActor,
} from './documents.dto.js';

// Filing states where document uploads, reviews, and standalone filing doc writes are permitted
const FILING_DOCUMENT_MUTABLE_STATES = STAFF_CREATABLE_FILING_STATES;

function handleDocumentMutationErrors(error) {
  if (error?.code === 'P2002') {
    const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
    if (target.includes('requestItemId')) {
      throw new AppError(
        409,
        'CONCURRENT_DOCUMENT_CONFLICT',
        'A concurrent upload already initialized this requirement document. Please refresh and retry.'
      );
    }
    throw new AppError(
      409,
      'CONCURRENT_DOCUMENT_CONFLICT',
      'Concurrent version creation conflict detected. Please refresh and retry.'
    );
  }
  if (isTransientMysqlLockError(error)) {
    throw new AppError(
      409,
      'CONCURRENT_DOCUMENT_CONFLICT',
      'Concurrent document modification detected. Please retry your request.'
    );
  }
  if (error?.code === 'P2025') {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document record was not found');
  }
  throw error;
}

function advanceMonotonicUpdatedAt(currentUpdatedAt) {
  const nowMs = Date.now();
  const prevMs = currentUpdatedAt ? new Date(currentUpdatedAt).getTime() : 0;
  return new Date(nowMs <= prevMs ? prevMs + 1 : nowMs);
}

// ==========================================
// Canonical Top-Down Lock Helpers (L1 -> L10)
// ==========================================

async function lockClientRowShare(tx, clientId, { forbiddenOnMissing = false } = {}) {
  const rows =
    typeof tx.$queryRaw === 'function'
      ? await tx.$queryRaw`SELECT id, status, clientCode, legalName FROM clients WHERE id = ${clientId} FOR SHARE`
      : [
          await tx.client.findUnique({
            where: { id: clientId },
            select: { id: true, status: true, clientCode: true, legalName: true },
          }),
        ].filter(Boolean);
  const client = Array.isArray(rows) ? rows[0] : null;
  if (!client) {
    if (forbiddenOnMissing) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this client');
    }
    throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client profile not found');
  }
  return client;
}

async function lockUsersOrderedShare(tx, userIds) {
  const uniqueSorted = [...new Set((userIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSorted) {
    const rows =
      typeof tx.$queryRaw === 'function'
        ? await tx.$queryRaw`SELECT id, role, status, email, fullName FROM users WHERE id = ${id} FOR SHARE`
        : [
            await tx.user.findUnique({
              where: { id },
              select: { id: true, role: true, status: true, email: true, fullName: true },
            }),
          ].filter(Boolean);
    map.set(id, Array.isArray(rows) ? rows[0] || null : null);
  }
  return map;
}

async function lockStaffProfilesOrderedShare(tx, staffProfileIds) {
  const uniqueSorted = [...new Set((staffProfileIds || []).filter(Boolean))].sort();
  const map = new Map();
  for (const id of uniqueSorted) {
    const rows =
      typeof tx.$queryRaw === 'function'
        ? await tx.$queryRaw`SELECT id, userId FROM staff_profiles WHERE id = ${id} FOR SHARE`
        : [
            await tx.staffProfile.findUnique({
              where: { id },
              select: { id: true, userId: true },
            }),
          ].filter(Boolean);
    map.set(id, Array.isArray(rows) ? rows[0] || null : null);
  }
  return map;
}

async function lockClientAssignmentsShare(tx, clientId) {
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw`
      SELECT id, clientId, staffProfileId, assignmentRole, isActive
      FROM client_assignments
      WHERE clientId = ${clientId} AND isActive = true
      ORDER BY id ASC
      FOR SHARE`;
    return (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, isActive: Boolean(row.isActive) }));
  }
  return tx.clientAssignment.findMany({
    where: { clientId, isActive: true },
    orderBy: { id: 'asc' },
    select: { id: true, clientId: true, staffProfileId: true, assignmentRole: true, isActive: true },
  });
}

async function lockFilingRowForDoc(tx, filingId, { exclusive = false } = {}) {
  if (!filingId) return null;
  let rows;
  if (typeof tx.$queryRaw === 'function') {
    rows = exclusive
      ? await tx.$queryRaw`
          SELECT id, clientId, serviceId, assignedStaffId, status, filingPeriodKey
          FROM filings WHERE id = ${filingId} FOR UPDATE`
      : await tx.$queryRaw`
          SELECT id, clientId, serviceId, assignedStaffId, status, filingPeriodKey
          FROM filings WHERE id = ${filingId} FOR SHARE`;
  } else {
    const found = await tx.filing.findUnique({
      where: { id: filingId },
      select: { id: true, clientId: true, serviceId: true, assignedStaffId: true, status: true, filingPeriodKey: true },
    });
    rows = found ? [found] : [];
  }
  const filing = Array.isArray(rows) ? rows[0] : null;
  if (!filing) {
    throw new AppError(404, 'FILING_NOT_FOUND', 'Parent compliance filing was not found');
  }
  return filing;
}

async function lockDocumentRequestRowExclusive(tx, requestId) {
  const rows =
    typeof tx.$queryRaw === 'function'
      ? await tx.$queryRaw`
          SELECT id, clientId, filingId, assignedStaffId, checklistTemplateId, title, instructions,
                 dueDate, status, cancelledAt, completedAt, completedById, waiverDetails, createdById, createdAt, updatedAt
          FROM document_requests
          WHERE id = ${requestId}
          FOR UPDATE`
      : [await tx.documentRequest.findUnique({ where: { id: requestId } })].filter(Boolean);
  const req = Array.isArray(rows) ? rows[0] : null;
  if (!req) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document request');
  }
  return req;
}

async function lockRequestItemsForParentExclusive(tx, documentRequestId) {
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw`
      SELECT id, documentRequestId, checklistItemId, title, description, acceptedFormats,
             maxFileSizeMb, dueDate, isMandatory, sortOrder, status, latestRejectionReason,
             acceptedAt, acceptedById, createdAt, updatedAt
      FROM request_items
      WHERE documentRequestId = ${documentRequestId}
      ORDER BY sortOrder ASC, createdAt ASC, id ASC
      FOR UPDATE`;
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      isMandatory: Boolean(row.isMandatory),
    }));
  }
  return tx.requestItem.findMany({
    where: { documentRequestId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
}

async function lockDocumentRowExclusive(tx, whereClause) {
  if (whereClause.id) {
    const rows =
      typeof tx.$queryRaw === 'function'
        ? await tx.$queryRaw`
            SELECT id, clientId, filingId, requestItemId, title, category, currentVersionNumber, createdById, createdAt, updatedAt
            FROM documents
            WHERE id = ${whereClause.id}
            FOR UPDATE`
        : [await tx.document.findUnique({ where: { id: whereClause.id } })].filter(Boolean);
    return Array.isArray(rows) ? rows[0] || null : null;
  }
  if (whereClause.requestItemId) {
    const rows =
      typeof tx.$queryRaw === 'function'
        ? await tx.$queryRaw`
            SELECT id, clientId, filingId, requestItemId, title, category, currentVersionNumber, createdById, createdAt, updatedAt
            FROM documents
            WHERE requestItemId = ${whereClause.requestItemId}
            ORDER BY id ASC
            FOR UPDATE`
        : await tx.document.findMany({ where: { requestItemId: whereClause.requestItemId }, orderBy: { id: 'asc' } });
    return Array.isArray(rows) ? rows[0] || null : null;
  }
  return null;
}

async function lockDocumentVersionsExclusive(tx, documentId) {
  if (!documentId) return [];
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw`
      SELECT id, documentId, versionNumber, originalFileName, storedFileName, storageFolder,
             mimeType, fileSizeBytes, sha256Hash, uploadSource, isDuplicateHash,
             duplicateOfVersionId, uploadedById, isCurrent, createdAt
      FROM document_versions
      WHERE documentId = ${documentId}
      ORDER BY versionNumber ASC, id ASC
      FOR UPDATE`;
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      isCurrent: Boolean(row.isCurrent),
      isDuplicateHash: Boolean(row.isDuplicateHash),
    }));
  }
  return tx.documentVersion.findMany({
    where: { documentId },
    orderBy: [{ versionNumber: 'asc' }, { id: 'asc' }],
  });
}

function assertFilingAllowsDocumentMutation(filing) {
  if (!filing) return;
  if (filing.status === 'COMPLETED') {
    throw new AppError(409, 'PARENT_FILING_COMPLETED', 'Parent compliance filing is completed and locked');
  }
  if (filing.status === 'CANCELLED') {
    throw new AppError(409, 'PARENT_FILING_CANCELLED', 'Parent compliance filing is cancelled and locked');
  }
  if (filing.status === 'ON_HOLD') {
    throw new AppError(409, 'FILING_ON_HOLD', 'Document upload or verification is paused while parent filing is ON_HOLD');
  }
  if (!FILING_DOCUMENT_MUTABLE_STATES.has(filing.status)) {
    throw new AppError(
      403,
      'FILING_LOCKED_FOR_DOCUMENT_MUTATION',
      `Document mutations are not permitted while the parent filing is in ${filing.status.replace(/_/g, ' ')} state`
    );
  }
}

async function verifyActiveUploaderOrReviewerInTx(tx, { actor, client, assignments, lockedUsers, lockedStaffProfiles, request = null, filing = null, requireRequestResponsibility = true }) {
  const actorUser = lockedUsers.get(actor.id);
  if (!actorUser || actorUser.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  if (client.status === 'INACTIVE') {
    throw new AppError(403, 'CLIENT_INACTIVE', 'This client profile is currently inactive');
  }

  if (actorUser.role === 'CLIENT') {
    const clientUser = await tx.clientUser.findFirst({
      where: { clientId: client.id, userId: actor.id, isActive: true },
      select: { id: true },
    });
    if (!clientUser) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have active portal access to this client');
    }
    if (filing) {
      assertFilingAllowsDocumentMutation(filing);
    }
    return { actorUser, staffProfile: null };
  }

  if (actorUser.role === 'STAFF') {
    let staffProfile = null;
    for (const sp of lockedStaffProfiles.values()) {
      if (sp?.userId === actor.id) {
        staffProfile = sp;
        break;
      }
    }
    if (!staffProfile) {
      staffProfile = await tx.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true, userId: true } });
    }
    if (!staffProfile) {
      throw new AppError(403, 'FORBIDDEN', 'Staff profile is required for this operation');
    }

    const activeAssignment = assignments.find((a) => a.isActive && a.staffProfileId === staffProfile.id);
    if (!activeAssignment) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have an active assignment for this client');
    }

    if (requireRequestResponsibility && request) {
      if (request.assignedStaffId !== staffProfile.id) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the currently responsible assigned staff member can perform this operation'
        );
      }
    }

    if (filing) {
      assertFilingAllowsDocumentMutation(filing);
      if (!filing.assignedStaffId || filing.assignedStaffId !== staffProfile.id) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the staff member currently assigned to the parent filing can mutate filing-linked documents'
        );
      }
    }

    return { actorUser, staffProfile };
  }

  throw new AppError(403, 'FORBIDDEN', 'Administrators cannot perform routine document uploads or verifications');
}

async function resolveClientScopedDuplicate(tx, { clientId, sha256Hash, excludeVersionId = null }) {
  const existingMatch = await tx.documentVersion.findFirst({
    where: {
      sha256Hash,
      ...(excludeVersionId ? { id: { not: excludeVersionId } } : {}),
      document: {
        clientId,
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });

  return {
    isDuplicateHash: Boolean(existingMatch),
    duplicateOfVersionId: existingMatch ? existingMatch.id : null,
  };
}

// ==========================================
// Pre-Multer Authorization Guards
// ==========================================

export async function preAuthorizeRequestItemUpload({ actor, itemId }) {
  if (actor.role !== 'CLIENT' && actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only linked clients or responsible assigned staff can upload item documents');
  }

  const item = await prisma.requestItem.findUnique({
    where: { id: itemId },
    include: {
      documentRequest: {
        select: {
          id: true,
          clientId: true,
          filingId: true,
          assignedStaffId: true,
          status: true,
          filing: {
            select: { id: true, status: true, assignedStaffId: true },
          },
        },
      },
    },
  });

  if (!item || !item.documentRequest) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload to this document requirement');
  }

  const req = item.documentRequest;
  const { assignment } = await assertClientAccess({
    clientId: req.clientId,
    actor,
    allowInactiveClient: false,
  });

  if (actor.role === 'STAFF') {
    const actorStaffId = assignment?.staffProfileId || null;
    if (!actorStaffId || req.assignedStaffId !== actorStaffId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the currently responsible assigned staff member can perform offline uploads for this request'
      );
    }
    if (req.filing) {
      assertFilingAllowsDocumentMutation(req.filing);
      if (req.filing.assignedStaffId !== actorStaffId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the staff member currently assigned to the parent filing can upload documents for this request'
        );
      }
    }
  } else if (req.filing) {
    assertFilingAllowsDocumentMutation(req.filing);
  }

  if (req.status === 'CANCELLED') {
    throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Cancelled document requests do not accept uploads');
  }
  if (req.status === 'COMPLETED') {
    throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Completed document requests do not accept uploads');
  }
  if (item.status !== 'REQUESTED' && item.status !== 'CORRECTION_REQUIRED') {
    throw new AppError(
      409,
      item.status === 'ACCEPTED' ? 'REQUEST_ITEM_ALREADY_ACCEPTED' : 'REQUEST_ITEM_NOT_UPLOADABLE',
      item.status === 'ACCEPTED'
        ? 'Accepted requirements cannot be overwritten'
        : 'A submitted document is already awaiting staff verification'
    );
  }

  return {
    acceptedFormats: item.acceptedFormats,
    maxFileSizeMb: item.maxFileSizeMb,
  };
}

export async function preAuthorizeStandaloneCreate({ actor }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only assigned staff members can upload standalone vault documents');
  }
  if (actor.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  }
  const staffProfile = await prisma.staffProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (!staffProfile) {
    throw new AppError(403, 'FORBIDDEN', 'Staff profile is required to upload standalone documents');
  }
}

export async function preAuthorizeStandaloneVersionUpload({ actor, documentId }) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only assigned staff members can upload standalone document versions');
  }

  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      filing: { select: { id: true, status: true, assignedStaffId: true } },
    },
  });

  if (!doc) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify this document');
  }

  if (doc.requestItemId) {
    throw new AppError(
      409,
      'USE_REQUEST_ITEM_UPLOAD_ENDPOINT',
      'Request-linked documents must be updated through the request-item resubmission workflow'
    );
  }

  const { assignment } = await assertClientAccess({
    clientId: doc.clientId,
    actor,
    allowInactiveClient: false,
  });

  if (doc.filing) {
    assertFilingAllowsDocumentMutation(doc.filing);
    if (doc.filing.assignedStaffId !== assignment?.staffProfileId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the staff member currently assigned to the parent filing can upload versions for filing-linked documents'
      );
    }
  }
}

// ==========================================
// 1. Request-Item Upload & Resubmission
// ==========================================

export async function uploadRequestItemDocument({
  actor,
  itemId,
  file,
  payload = {},
  ipAddress = null,
  userAgent = null,
}) {
  let promotedDest = false;
  let storedFileName = null;
  const newVersionId = crypto.randomUUID();

  try {
    const preItem = await prisma.requestItem.findUnique({
      where: { id: itemId },
      include: {
        documentRequest: {
          select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
        },
      },
    });
    if (!preItem || !preItem.documentRequest) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload to this document requirement');
    }

    const allowedFormats = String(preItem.acceptedFormats || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const validated = await validateUploadedTempFile({
      tempPath: file.path,
      originalFileName: file.originalname,
      declaredMimeType: file.mimetype,
      fileSizeBytes: file.size,
      allowedFormats: allowedFormats.length > 0 ? allowedFormats : ALLOWED_DOCUMENT_FORMATS,
      maxFileSizeMb: preItem.maxFileSizeMb || getMaxUploadSizeMb(),
    });

    storedFileName = generateStoredFileName(validated.extension);
    const reqMeta = preItem.documentRequest;

    const actorSpPre =
      actor.role === 'STAFF'
        ? await prisma.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } })
        : null;

    const txResult = await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRowShare(tx, reqMeta.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrderedShare(tx, [actor.id]);
        const lockedStaffProfiles = await lockStaffProfilesOrderedShare(
          tx,
          [actorSpPre?.id, reqMeta.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsShare(tx, lockedClient.id);
        const lockedFiling = reqMeta.filingId
          ? await lockFilingRowForDoc(tx, reqMeta.filingId, { exclusive: false })
          : null;
        const lockedRequest = await lockDocumentRequestRowExclusive(tx, reqMeta.id);
        const lockedItems = await lockRequestItemsForParentExclusive(tx, lockedRequest.id);

        const { staffProfile } = await verifyActiveUploaderOrReviewerInTx(tx, {
          actor,
          client: lockedClient,
          assignments,
          lockedUsers,
          lockedStaffProfiles,
          request: lockedRequest,
          filing: lockedFiling,
          requireRequestResponsibility: actor.role === 'STAFF',
        });

        if (lockedRequest.status === 'CANCELLED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Cancelled document requests cannot accept uploads');
        }
        if (lockedRequest.status === 'COMPLETED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Completed document requests cannot accept uploads');
        }

        const targetItem = lockedItems.find((i) => i.id === itemId);
        if (!targetItem) {
          throw new AppError(404, 'REQUEST_ITEM_NOT_FOUND', 'Document requirement item was not found');
        }
        if (payload.expectedItemUpdatedAt) {
          const expectedMs = new Date(payload.expectedItemUpdatedAt).getTime();
          const actualMs = new Date(targetItem.updatedAt).getTime();
          if (expectedMs !== actualMs) {
            throw new AppError(
              409,
              'STALE_REQUEST_ITEM_CONFLICT',
              'This requirement was modified concurrently. Please refresh and retry.'
            );
          }
        }

        if (targetItem.status !== 'REQUESTED' && targetItem.status !== 'CORRECTION_REQUIRED') {
          throw new AppError(
            409,
            targetItem.status === 'ACCEPTED' ? 'REQUEST_ITEM_ALREADY_ACCEPTED' : 'REQUEST_ITEM_NOT_UPLOADABLE',
            targetItem.status === 'ACCEPTED'
              ? 'This requirement has already been accepted and cannot be overwritten'
              : 'This requirement already has a submission awaiting staff verification'
          );
        }

        // Re-check against locked item policy in case requirement specs changed just before lock
        if (validated.fileSizeBytes > targetItem.maxFileSizeMb * 1024 * 1024) {
          throw new AppError(
            413,
            'FILE_TOO_LARGE',
            `Uploaded file exceeds the requirement limit of ${targetItem.maxFileSizeMb} MB`
          );
        }
        const lockedAllowed = String(targetItem.acceptedFormats || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        if (lockedAllowed.length > 0 && !lockedAllowed.includes(validated.extension)) {
          throw new AppError(
            400,
            'UNSUPPORTED_FILE_FORMAT',
            `File format ".${validated.extension}" is not allowed for this requirement`
          );
        }

        // Lock L9 Document & L10 Versions
        let lockedDoc = await lockDocumentRowExclusive(tx, { requestItemId: targetItem.id });
        const existingVersions = lockedDoc ? await lockDocumentVersionsExclusive(tx, lockedDoc.id) : [];

        const isResubmission = targetItem.status === 'CORRECTION_REQUIRED' || existingVersions.length > 0;
        if (isResubmission && existingVersions.length > 0) {
          const latestExisting = existingVersions[existingVersions.length - 1];
          if (
            targetItem.status === 'CORRECTION_REQUIRED' &&
            String(latestExisting.sha256Hash || '').toLowerCase() === validated.sha256Hash.toLowerCase()
          ) {
            throw new AppError(
              409,
              'DUPLICATE_REJECTED_VERSION_RESUBMISSION',
              'Cannot resubmit the exact same file that was rejected. Upload a corrected file.'
            );
          }
        }

        const dupInfo = await resolveClientScopedDuplicate(tx, {
          clientId: lockedClient.id,
          sha256Hash: validated.sha256Hash,
        });

        const uploadSource = actor.role === 'CLIENT' ? 'CLIENT_PORTAL' : 'STAFF_OFFLINE_UPLOAD';

        let savedDoc;
        let nextVersionNumber = 1;
        if (!lockedDoc) {
          savedDoc = await tx.document.create({
            data: {
              clientId: lockedClient.id,
              filingId: lockedFiling ? lockedFiling.id : null,
              requestItemId: targetItem.id,
              title: targetItem.title,
              category: lockedFiling ? 'FILING_DOCUMENT' : 'CLIENT_REQUEST_DOCUMENT',
              currentVersionNumber: 1,
              createdById: actor.id,
            },
          });
        } else {
          nextVersionNumber = lockedDoc.currentVersionNumber + 1;
          await tx.documentVersion.updateMany({
            where: { documentId: lockedDoc.id, isCurrent: true },
            data: { isCurrent: false },
          });
          savedDoc = await tx.document.update({
            where: { id: lockedDoc.id },
            data: {
              currentVersionNumber: nextVersionNumber,
              updatedAt: advanceMonotonicUpdatedAt(lockedDoc.updatedAt),
            },
          });
        }

        const createdVersion = await tx.documentVersion.create({
          data: {
            id: newVersionId,
            documentId: savedDoc.id,
            versionNumber: nextVersionNumber,
            originalFileName: validated.originalFileName,
            storedFileName,
            storageFolder: STORAGE_FOLDERS.DOCUMENTS,
            mimeType: validated.mimeType,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            uploadSource,
            isDuplicateHash: dupInfo.isDuplicateHash,
            duplicateOfVersionId: dupInfo.duplicateOfVersionId,
            uploadedById: actor.id,
            isCurrent: true,
          },
        });

        const nextItemStatus = targetItem.status === 'CORRECTION_REQUIRED' ? 'RESUBMITTED' : 'SUBMITTED';
        const nextItemUpdatedAt = advanceMonotonicUpdatedAt(targetItem.updatedAt);

        await tx.requestItem.update({
          where: { id: targetItem.id },
          data: {
            status: nextItemStatus,
            latestRejectionReason: nextItemStatus === 'RESUBMITTED' ? null : targetItem.latestRejectionReason,
            updatedAt: nextItemUpdatedAt,
          },
        });

        // Recompute parent DocumentRequest status
        const updatedItemsSnapshot = lockedItems.map((it) => {
          if (it.id !== targetItem.id) return it;
          return {
            ...it,
            status: nextItemStatus,
            documents: [{ id: savedDoc.id, currentVersionNumber: nextVersionNumber }],
          };
        });
        const { nextStatus } = deriveSynchronizedDocumentRequestStatus(updatedItemsSnapshot, lockedRequest);
        const nextRequestUpdatedAt = advanceMonotonicUpdatedAt(lockedRequest.updatedAt);

        const savedRequest = await tx.documentRequest.update({
          where: { id: lockedRequest.id },
          data: {
            status: nextStatus,
            updatedAt: nextRequestUpdatedAt,
          },
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        const fullDoc = await tx.document.findUnique({
          where: { id: savedDoc.id },
          include: DOCUMENT_INTERNAL_INCLUDE,
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: nextItemStatus === 'RESUBMITTED' ? 'DOCUMENT_RESUBMITTED' : 'DOCUMENT_UPLOADED',
          entityType: 'DocumentVersion',
          entityId: createdVersion.id,
          clientId: lockedClient.id,
          ipAddress,
          userAgent,
          metadata: {
            documentId: savedDoc.id,
            documentVersionId: createdVersion.id,
            versionNumber: nextVersionNumber,
            documentRequestId: lockedRequest.id,
            requestItemId: targetItem.id,
            uploadSource,
            originalFileName: validated.originalFileName,
            mimeType: validated.mimeType,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            isDuplicateHash: dupInfo.isDuplicateHash,
            previousItemStatus: targetItem.status,
            newItemStatus: nextItemStatus,
            requestStatusAfter: nextStatus,
            notes: payload.notes || null,
          },
          tx,
        });

        // Promote validated file into private persistent storage right before commit
        await promoteTempFileToPrivateStorage({
          tempPath: file.path,
          storedFileName,
          storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        });
        promotedDest = true;

        const formattedRequest = formatDocumentRequestForActor(savedRequest, {
          actorRole: actor.role,
          actorStaffProfileId: staffProfile?.id || null,
          todayUtc: getTodayUtcMidnight(),
        });
        const formattedItem = formattedRequest.items.find((i) => i.id === targetItem.id) || null;
        const formattedDoc = formatDocumentForActor(fullDoc, {
          actorRole: actor.role,
          actorStaffProfileId: staffProfile?.id || null,
        });
        const formattedVersion =
          formattedDoc.versions.find((v) => v.id === createdVersion.id) || formattedDoc.currentVersion;

        return {
          documentRequest: formattedRequest,
          requestItem: formattedItem,
          document: formattedDoc,
          version: formattedVersion,
          validationNotices: {
            hasFormulaCells: validated.hasFormulaCells,
            isDuplicateHash: dupInfo.isDuplicateHash,
            scanStatus: validated.scanMetadata.scanStatus,
          },
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return txResult;
  } catch (error) {
    if (promotedDest && storedFileName) {
      await verifyCommittedStorageFileBeforeRollbackCleanup({
        storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        storedFileName,
        expectedVersionId: newVersionId,
        prismaClient: prisma,
      });
    }
    handleDocumentMutationErrors(error);
  } finally {
    await cleanupTempFileSafe(file?.path);
  }
}

// ==========================================
// 2. Staff Document Verification Review
// ==========================================

export async function reviewRequestItemDocument({
  actor,
  itemId,
  payload,
  ipAddress = null,
  userAgent = null,
}) {
  if (actor.role !== 'STAFF') {
    throw new AppError(403, 'FORBIDDEN', 'Only the responsible assigned staff member can verify submitted documents');
  }

  const preItem = await prisma.requestItem.findUnique({
    where: { id: itemId },
    include: {
      documentRequest: {
        select: { id: true, clientId: true, filingId: true, assignedStaffId: true },
      },
    },
  });
  if (!preItem || !preItem.documentRequest) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to review this requirement');
  }

  const reqMeta = preItem.documentRequest;
  await assertClientAccess({ clientId: reqMeta.clientId, actor, allowInactiveClient: false });
  const actorSpPre = await prisma.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });

  try {
    return await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRowShare(tx, reqMeta.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrderedShare(tx, [actor.id]);
        const lockedStaffProfiles = await lockStaffProfilesOrderedShare(
          tx,
          [actorSpPre?.id, reqMeta.assignedStaffId].filter(Boolean)
        );
        const assignments = await lockClientAssignmentsShare(tx, lockedClient.id);
        const lockedFiling = reqMeta.filingId
          ? await lockFilingRowForDoc(tx, reqMeta.filingId, { exclusive: false })
          : null;
        const lockedRequest = await lockDocumentRequestRowExclusive(tx, reqMeta.id);
        const lockedItems = await lockRequestItemsForParentExclusive(tx, lockedRequest.id);

        const { staffProfile } = await verifyActiveUploaderOrReviewerInTx(tx, {
          actor,
          client: lockedClient,
          assignments,
          lockedUsers,
          lockedStaffProfiles,
          request: lockedRequest,
          filing: lockedFiling,
          requireRequestResponsibility: true,
        });

        if (lockedRequest.status === 'CANCELLED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Cancelled document requests cannot be reviewed');
        }
        if (lockedRequest.status === 'COMPLETED') {
          throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Completed document requests cannot be modified');
        }

        const targetItem = lockedItems.find((i) => i.id === itemId);
        if (!targetItem) {
          throw new AppError(404, 'REQUEST_ITEM_NOT_FOUND', 'Document requirement item was not found');
        }

        if (new Date(targetItem.updatedAt).getTime() !== new Date(payload.expectedItemUpdatedAt).getTime()) {
          throw new AppError(
            409,
            'STALE_REQUEST_ITEM_CONFLICT',
            'This requirement changed concurrently. Refresh and review the latest submission.'
          );
        }

        if (targetItem.status === 'ACCEPTED') {
          throw new AppError(409, 'REQUEST_ITEM_ALREADY_ACCEPTED', 'This requirement has already been accepted');
        }
        if (targetItem.status === 'CORRECTION_REQUIRED') {
          throw new AppError(
            409,
            'CORRECTION_ALREADY_REQUESTED',
            'This submission is already marked Correction Required and awaits client resubmission'
          );
        }
        if (targetItem.status === 'REQUESTED') {
          throw new AppError(
            409,
            'NO_DOCUMENT_SUBMITTED',
            'Cannot review a requirement before a document has been uploaded'
          );
        }
        if (payload.decision === 'UNDER_REVIEW' && targetItem.status === 'UNDER_REVIEW') {
          throw new AppError(409, 'ALREADY_UNDER_REVIEW', 'This submission is already marked UNDER_REVIEW');
        }

        const lockedDoc = await lockDocumentRowExclusive(tx, { requestItemId: targetItem.id });
        if (!lockedDoc) {
          throw new AppError(409, 'NO_DOCUMENT_SUBMITTED', 'No document record exists for this requirement');
        }
        const versions = await lockDocumentVersionsExclusive(tx, lockedDoc.id);
        const currentVersion =
          versions.find((v) => v.isCurrent && v.versionNumber === lockedDoc.currentVersionNumber) ||
          versions.find((v) => v.isCurrent);

        if (!currentVersion) {
          throw new AppError(409, 'NO_DOCUMENT_SUBMITTED', 'No active document version found to review');
        }
        if (currentVersion.id !== payload.expectedVersionId) {
          throw new AppError(
            409,
            'STALE_DOCUMENT_VERSION',
            'A newer document version was uploaded. Review decisions must target the latest version.'
          );
        }

        const review = await tx.documentReview.create({
          data: {
            requestItemId: targetItem.id,
            documentVersionId: currentVersion.id,
            reviewerId: actor.id,
            decision: payload.decision,
            remarks: payload.remarks || null,
          },
          include: {
            reviewer: {
              select: { id: true, fullName: true, email: true, role: true },
            },
          },
        });

        const nextItemStatus = payload.decision;
        const itemUpdateData = {
          status: nextItemStatus,
          updatedAt: advanceMonotonicUpdatedAt(targetItem.updatedAt),
        };
        if (payload.decision === 'ACCEPTED') {
          itemUpdateData.acceptedAt = new Date();
          itemUpdateData.acceptedById = actor.id;
          itemUpdateData.latestRejectionReason = null;
        } else if (payload.decision === 'CORRECTION_REQUIRED') {
          itemUpdateData.latestRejectionReason = payload.remarks;
        }

        await tx.requestItem.update({
          where: { id: targetItem.id },
          data: itemUpdateData,
        });

        const updatedItemsSnapshot = lockedItems.map((it) => {
          if (it.id !== targetItem.id) return it;
          return {
            ...it,
            status: nextItemStatus,
            documents: [{ id: lockedDoc.id, currentVersionNumber: lockedDoc.currentVersionNumber }],
          };
        });

        const { nextStatus, shouldAutoComplete } = deriveSynchronizedDocumentRequestStatus(
          updatedItemsSnapshot,
          lockedRequest
        );
        const now = new Date();
        const requestUpdateData = {
          status: nextStatus,
          updatedAt: advanceMonotonicUpdatedAt(lockedRequest.updatedAt),
        };

        if (shouldAutoComplete) {
          requestUpdateData.completedAt = now;
          requestUpdateData.completedById = actor.id;
          requestUpdateData.waiverDetails = {
            completionMode: 'AUTO',
            waivedItems: [],
            note: null,
            completedById: actor.id,
            completedAt: now.toISOString(),
          };
        }

        const savedRequest = await tx.documentRequest.update({
          where: { id: lockedRequest.id },
          data: requestUpdateData,
          include: DOCUMENT_REQUEST_INTERNAL_INCLUDE,
        });

        const auditAction =
          payload.decision === 'ACCEPTED'
            ? 'DOCUMENT_ACCEPTED'
            : payload.decision === 'CORRECTION_REQUIRED'
              ? 'DOCUMENT_REJECTED'
              : 'DOCUMENT_UNDER_REVIEW';

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: auditAction,
          entityType: 'DocumentReview',
          entityId: review.id,
          clientId: lockedClient.id,
          ipAddress,
          userAgent,
          metadata: {
            documentRequestId: lockedRequest.id,
            requestItemId: targetItem.id,
            documentId: lockedDoc.id,
            documentVersionId: currentVersion.id,
            versionNumber: currentVersion.versionNumber,
            previousItemStatus: targetItem.status,
            decision: payload.decision,
            remarks: payload.remarks || null,
            requestStatusAfter: nextStatus,
            autoCompleted: shouldAutoComplete,
          },
          tx,
        });

        if (shouldAutoComplete) {
          await recordAuditEvent({
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'DOCUMENT_REQUEST_COMPLETED',
            entityType: 'DocumentRequest',
            entityId: lockedRequest.id,
            clientId: lockedClient.id,
            ipAddress,
            userAgent,
            metadata: {
              documentRequestId: lockedRequest.id,
              completionMode: 'AUTO',
              waivedItems: [],
              completedAt: now.toISOString(),
            },
            tx,
          });
        }

        const formattedRequest = formatDocumentRequestForActor(savedRequest, {
          actorRole: actor.role,
          actorStaffProfileId: staffProfile.id,
          todayUtc: getTodayUtcMidnight(),
        });
        const formattedItem = formattedRequest.items.find((i) => i.id === targetItem.id) || null;

        return {
          documentRequest: formattedRequest,
          requestItem: formattedItem,
          review: formatDocumentReviewForActor(review, actor.role),
        };
      },
      { isolationLevel: 'Serializable' }
    );
  } catch (error) {
    handleDocumentMutationErrors(error);
  }
}

// ==========================================
// 3. Standalone Vault Creation & Versioning
// ==========================================

export async function createStandaloneDocument({
  actor,
  file,
  payload,
  ipAddress = null,
  userAgent = null,
}) {
  let promotedDest = false;
  let storedFileName = null;
  const newVersionId = crypto.randomUUID();

  try {
    if (actor.role !== 'STAFF') {
      throw new AppError(403, 'FORBIDDEN', 'Only assigned staff members can upload standalone vault documents');
    }

    await assertClientAccess({ clientId: payload.clientId, actor, allowInactiveClient: false });

    const validated = await validateUploadedTempFile({
      tempPath: file.path,
      originalFileName: file.originalname,
      declaredMimeType: file.mimetype,
      fileSizeBytes: file.size,
      allowedFormats: ALLOWED_DOCUMENT_FORMATS,
      maxFileSizeMb: getMaxUploadSizeMb(),
    });

    storedFileName = generateStoredFileName(validated.extension);
    const actorSpPre = await prisma.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });

    const result = await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRowShare(tx, payload.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrderedShare(tx, [actor.id]);
        const lockedStaffProfiles = await lockStaffProfilesOrderedShare(tx, [actorSpPre?.id].filter(Boolean));
        const assignments = await lockClientAssignmentsShare(tx, lockedClient.id);
        const lockedFiling = payload.filingId
          ? await lockFilingRowForDoc(tx, payload.filingId, { exclusive: false })
          : null;

        if (lockedFiling && lockedFiling.clientId !== lockedClient.id) {
          throw new AppError(400, 'FILING_CLIENT_MISMATCH', 'Selected compliance filing does not belong to this client');
        }

        const { staffProfile } = await verifyActiveUploaderOrReviewerInTx(tx, {
          actor,
          client: lockedClient,
          assignments,
          lockedUsers,
          lockedStaffProfiles,
          filing: lockedFiling,
          requireRequestResponsibility: false,
        });

        const dupInfo = await resolveClientScopedDuplicate(tx, {
          clientId: lockedClient.id,
          sha256Hash: validated.sha256Hash,
        });

        const createdDoc = await tx.document.create({
          data: {
            clientId: lockedClient.id,
            filingId: lockedFiling ? lockedFiling.id : null,
            requestItemId: null,
            title: payload.title,
            category: payload.category || 'GENERAL',
            currentVersionNumber: 1,
            createdById: actor.id,
          },
        });

        const createdVersion = await tx.documentVersion.create({
          data: {
            id: newVersionId,
            documentId: createdDoc.id,
            versionNumber: 1,
            originalFileName: validated.originalFileName,
            storedFileName,
            storageFolder: STORAGE_FOLDERS.DOCUMENTS,
            mimeType: validated.mimeType,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            uploadSource: 'STAFF_OFFLINE_UPLOAD',
            isDuplicateHash: dupInfo.isDuplicateHash,
            duplicateOfVersionId: dupInfo.duplicateOfVersionId,
            uploadedById: actor.id,
            isCurrent: true,
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_CREATED',
          entityType: 'Document',
          entityId: createdDoc.id,
          clientId: lockedClient.id,
          ipAddress,
          userAgent,
          metadata: {
            documentId: createdDoc.id,
            documentVersionId: createdVersion.id,
            filingId: lockedFiling ? lockedFiling.id : null,
            category: createdDoc.category,
            title: createdDoc.title,
            originalFileName: validated.originalFileName,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            isDuplicateHash: dupInfo.isDuplicateHash,
            notes: payload.notes || null,
          },
          tx,
        });

        await promoteTempFileToPrivateStorage({
          tempPath: file.path,
          storedFileName,
          storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        });
        promotedDest = true;

        const fullDoc = await tx.document.findUnique({
          where: { id: createdDoc.id },
          include: DOCUMENT_INTERNAL_INCLUDE,
        });

        const formattedDoc = formatDocumentForActor(fullDoc, {
          actorRole: actor.role,
          actorStaffProfileId: staffProfile.id,
          canManageStandaloneVersions: true,
        });

        return {
          document: formattedDoc,
          version: formattedDoc.currentVersion,
          validationNotices: {
            hasFormulaCells: validated.hasFormulaCells,
            isDuplicateHash: dupInfo.isDuplicateHash,
            scanStatus: validated.scanMetadata.scanStatus,
          },
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return result;
  } catch (error) {
    if (promotedDest && storedFileName) {
      await verifyCommittedStorageFileBeforeRollbackCleanup({
        storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        storedFileName,
        expectedVersionId: newVersionId,
        prismaClient: prisma,
      });
    }
    handleDocumentMutationErrors(error);
  } finally {
    await cleanupTempFileSafe(file?.path);
  }
}

export async function uploadStandaloneDocumentVersion({
  actor,
  documentId,
  file,
  payload,
  ipAddress = null,
  userAgent = null,
}) {
  let promotedDest = false;
  let storedFileName = null;
  const newVersionId = crypto.randomUUID();

  try {
    if (actor.role !== 'STAFF') {
      throw new AppError(403, 'FORBIDDEN', 'Only assigned staff members can upload standalone document versions');
    }

    const preDoc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, clientId: true, filingId: true, requestItemId: true },
    });
    if (!preDoc) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document');
    }
    if (preDoc.requestItemId) {
      throw new AppError(
        409,
        'USE_REQUEST_ITEM_UPLOAD_ENDPOINT',
        'Request-linked documents cannot be updated via standalone vault endpoints'
      );
    }

    await assertClientAccess({ clientId: preDoc.clientId, actor, allowInactiveClient: false });

    const validated = await validateUploadedTempFile({
      tempPath: file.path,
      originalFileName: file.originalname,
      declaredMimeType: file.mimetype,
      fileSizeBytes: file.size,
      allowedFormats: ALLOWED_DOCUMENT_FORMATS,
      maxFileSizeMb: getMaxUploadSizeMb(),
    });

    storedFileName = generateStoredFileName(validated.extension);
    const actorSpPre = await prisma.staffProfile.findUnique({ where: { userId: actor.id }, select: { id: true } });

    const result = await prisma.$transaction(
      async (tx) => {
        const lockedClient = await lockClientRowShare(tx, preDoc.clientId, { forbiddenOnMissing: true });
        const lockedUsers = await lockUsersOrderedShare(tx, [actor.id]);
        const lockedStaffProfiles = await lockStaffProfilesOrderedShare(tx, [actorSpPre?.id].filter(Boolean));
        const assignments = await lockClientAssignmentsShare(tx, lockedClient.id);
        const lockedFiling = preDoc.filingId
          ? await lockFilingRowForDoc(tx, preDoc.filingId, { exclusive: false })
          : null;

        const { staffProfile } = await verifyActiveUploaderOrReviewerInTx(tx, {
          actor,
          client: lockedClient,
          assignments,
          lockedUsers,
          lockedStaffProfiles,
          filing: lockedFiling,
          requireRequestResponsibility: false,
        });

        const lockedDoc = await lockDocumentRowExclusive(tx, { id: documentId });
        if (!lockedDoc) {
          throw new AppError(403, 'FORBIDDEN', 'Document was not found');
        }
        if (lockedDoc.requestItemId) {
          throw new AppError(
            409,
            'USE_REQUEST_ITEM_UPLOAD_ENDPOINT',
            'Request-linked documents cannot be updated via standalone vault endpoints'
          );
        }

        if (Number(lockedDoc.currentVersionNumber) !== Number(payload.expectedCurrentVersionNumber)) {
          throw new AppError(
            409,
            'STALE_DOCUMENT_VERSION',
            `Expected current version v${payload.expectedCurrentVersionNumber}, but document is at v${lockedDoc.currentVersionNumber}. Refresh and retry.`
          );
        }

        await lockDocumentVersionsExclusive(tx, lockedDoc.id);

        const dupInfo = await resolveClientScopedDuplicate(tx, {
          clientId: lockedClient.id,
          sha256Hash: validated.sha256Hash,
        });

        const nextVersionNumber = lockedDoc.currentVersionNumber + 1;
        await tx.documentVersion.updateMany({
          where: { documentId: lockedDoc.id, isCurrent: true },
          data: { isCurrent: false },
        });

        const savedDoc = await tx.document.update({
          where: { id: lockedDoc.id },
          data: {
            currentVersionNumber: nextVersionNumber,
            updatedAt: advanceMonotonicUpdatedAt(lockedDoc.updatedAt),
          },
        });

        const createdVersion = await tx.documentVersion.create({
          data: {
            id: newVersionId,
            documentId: savedDoc.id,
            versionNumber: nextVersionNumber,
            originalFileName: validated.originalFileName,
            storedFileName,
            storageFolder: STORAGE_FOLDERS.DOCUMENTS,
            mimeType: validated.mimeType,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            uploadSource: 'STAFF_OFFLINE_UPLOAD',
            isDuplicateHash: dupInfo.isDuplicateHash,
            duplicateOfVersionId: dupInfo.duplicateOfVersionId,
            uploadedById: actor.id,
            isCurrent: true,
          },
        });

        await recordAuditEvent({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'DOCUMENT_VERSION_UPLOADED',
          entityType: 'DocumentVersion',
          entityId: createdVersion.id,
          clientId: lockedClient.id,
          ipAddress,
          userAgent,
          metadata: {
            documentId: savedDoc.id,
            documentVersionId: createdVersion.id,
            previousVersionNumber: lockedDoc.currentVersionNumber,
            versionNumber: nextVersionNumber,
            originalFileName: validated.originalFileName,
            fileSizeBytes: validated.fileSizeBytes,
            sha256Hash: validated.sha256Hash,
            isDuplicateHash: dupInfo.isDuplicateHash,
            notes: payload.notes || null,
          },
          tx,
        });

        await promoteTempFileToPrivateStorage({
          tempPath: file.path,
          storedFileName,
          storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        });
        promotedDest = true;

        const fullDoc = await tx.document.findUnique({
          where: { id: savedDoc.id },
          include: DOCUMENT_INTERNAL_INCLUDE,
        });

        const formattedDoc = formatDocumentForActor(fullDoc, {
          actorRole: actor.role,
          actorStaffProfileId: staffProfile.id,
          canManageStandaloneVersions: true,
        });

        return {
          document: formattedDoc,
          version: formattedDoc.versions.find((v) => v.id === createdVersion.id) || formattedDoc.currentVersion,
          validationNotices: {
            hasFormulaCells: validated.hasFormulaCells,
            isDuplicateHash: dupInfo.isDuplicateHash,
            scanStatus: validated.scanMetadata.scanStatus,
          },
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return result;
  } catch (error) {
    if (promotedDest && storedFileName) {
      await verifyCommittedStorageFileBeforeRollbackCleanup({
        storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        storedFileName,
        expectedVersionId: newVersionId,
        prismaClient: prisma,
      });
    }
    handleDocumentMutationErrors(error);
  } finally {
    await cleanupTempFileSafe(file?.path);
  }
}

// ==========================================
// 4. Document Vault Listing, Detail & Download
// ==========================================

async function computeActorDocumentsScope({ actor, query }) {
  let actorStaffProfileId = null;
  let scopeWhere = {};

  if (actor.role === 'STAFF') {
    const sp = await prisma.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!sp) {
      throw new AppError(403, 'FORBIDDEN', 'Staff profile is required to view documents');
    }
    actorStaffProfileId = sp.id;
    scopeWhere = {
      client: {
        status: { not: 'INACTIVE' },
        assignments: {
          some: { staffProfileId: sp.id, isActive: true },
        },
      },
    };
  } else if (actor.role === 'CLIENT') {
    scopeWhere = {
      client: {
        status: { not: 'INACTIVE' },
        clientUsers: {
          some: { userId: actor.id, isActive: true },
        },
      },
    };
  }

  if (query.clientId) {
    await assertClientAccess({
      clientId: query.clientId,
      actor,
      allowInactiveClient: actor.role === 'ADMIN',
    });
    scopeWhere = {
      AND: [scopeWhere, { clientId: query.clientId }],
    };
  }

  if (query.filingId) {
    const filing = await prisma.filing.findUnique({
      where: { id: query.filingId },
      select: { id: true, clientId: true },
    });
    if (!filing) {
      if (actor.role === 'ADMIN') throw new AppError(404, 'FILING_NOT_FOUND', 'Compliance filing not found');
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this filing');
    }
    await assertClientAccess({
      clientId: filing.clientId,
      actor,
      allowInactiveClient: actor.role === 'ADMIN',
    });
    scopeWhere = {
      AND: [scopeWhere, { filingId: filing.id }],
    };
  }

  return { actorStaffProfileId, scopeWhere };
}

export async function listDocuments({ actor, query }) {
  if (actor.role === 'CLIENT' && query.scope === 'MY_REVIEWS') {
    throw new AppError(403, 'FORBIDDEN', 'Filter parameter is not accessible for client portal users');
  }

  const { actorStaffProfileId, scopeWhere } = await computeActorDocumentsScope({ actor, query });

  const andClauses = [scopeWhere];

  if (query.sourceType === 'STANDALONE') {
    andClauses.push({ requestItemId: null });
  } else if (query.sourceType === 'REQUEST_LINKED') {
    andClauses.push({ requestItemId: { not: null } });
  }

  if (query.scope === 'FILING_SPECIFIC') {
    andClauses.push({ filingId: { not: null } });
  } else if (query.scope === 'CLIENT_GENERAL') {
    andClauses.push({ filingId: null });
  } else if (query.scope === 'MY_REVIEWS' && actorStaffProfileId) {
    andClauses.push({
      requestItem: {
        status: { in: ['SUBMITTED', 'RESUBMITTED', 'UNDER_REVIEW'] },
        documentRequest: {
          status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
          assignedStaffId: actorStaffProfileId,
        },
      },
    });
  }

  if (query.category && query.category !== 'ALL') {
    andClauses.push({ category: query.category.toUpperCase() });
  }

  if (query.reviewStatus && query.reviewStatus !== 'ALL') {
    if (query.reviewStatus === 'STANDALONE_STORED') {
      andClauses.push({ requestItemId: null });
    } else {
      andClauses.push({ requestItem: { status: query.reviewStatus } });
    }
  }

  if (query.duplicateOnly === 'true') {
    andClauses.push({
      versions: { some: { isCurrent: true, isDuplicateHash: true } },
    });
  } else if (query.duplicateOnly === 'false') {
    andClauses.push({
      versions: { none: { isCurrent: true, isDuplicateHash: true } },
    });
  }

  if (query.search) {
    const q = query.search;
    andClauses.push({
      OR: [
        { title: { contains: q } },
        { category: { contains: q } },
        { client: { legalName: { contains: q } } },
        { client: { clientCode: { contains: q } } },
        { filing: { periodLabel: { contains: q } } },
        { filing: { service: { code: { contains: q } } } },
        { versions: { some: { isCurrent: true, originalFileName: { contains: q } } } },
      ],
    });
  }

  const where = { AND: andClauses };

  const orderBy =
    query.sortBy === 'title'
      ? [{ title: query.sortOrder }, { id: 'asc' }]
      : query.sortBy === 'createdAt'
        ? [{ createdAt: query.sortOrder }, { id: 'asc' }]
        : [{ updatedAt: query.sortOrder }, { id: 'asc' }];

  const skip = (query.page - 1) * query.limit;

  const [
    total,
    rows,
    scopeTotalDocs,
    scopeStandaloneDocs,
    scopeRequestLinkedDocs,
    scopePendingReviewDocs,
    scopeAcceptedDocs,
    scopeCorrectionDocs,
    scopeDuplicateDocs,
    scopeTotalVersions,
  ] = await Promise.all([
    prisma.document.count({ where }),
    prisma.document.findMany({
      where,
      include: DOCUMENT_INTERNAL_INCLUDE,
      orderBy,
      skip,
      take: query.limit,
    }),
    prisma.document.count({ where: scopeWhere }),
    prisma.document.count({ where: { AND: [scopeWhere, { requestItemId: null }] } }),
    prisma.document.count({ where: { AND: [scopeWhere, { requestItemId: { not: null } }] } }),
    prisma.document.count({
      where: {
        AND: [
          scopeWhere,
          { requestItem: { status: { in: ['SUBMITTED', 'RESUBMITTED', 'UNDER_REVIEW'] } } },
        ],
      },
    }),
    prisma.document.count({
      where: { AND: [scopeWhere, { requestItem: { status: 'ACCEPTED' } }] },
    }),
    prisma.document.count({
      where: { AND: [scopeWhere, { requestItem: { status: 'CORRECTION_REQUIRED' } }] },
    }),
    prisma.document.count({
      where: { AND: [scopeWhere, { versions: { some: { isCurrent: true, isDuplicateHash: true } } }] },
    }),
    prisma.documentVersion.count({
      where: { document: scopeWhere },
    }),
  ]);

  let documents = rows.map((doc) => {
    const canManageStandaloneVersions = Boolean(
      actor.role === 'STAFF' &&
        !doc.requestItemId &&
        doc.client?.status !== 'INACTIVE' &&
        (!doc.filing ||
          (FILING_DOCUMENT_MUTABLE_STATES.has(doc.filing.status) &&
            doc.filing.assignedStaffId === actorStaffProfileId))
    );
    return formatDocumentForActor(doc, {
      actorRole: actor.role,
      actorStaffProfileId,
      canManageStandaloneVersions,
    });
  });

  if (query.sortBy === 'fileSizeBytes') {
    const mult = query.sortOrder === 'asc' ? 1 : -1;
    documents = [...documents].sort(
      (a, b) => mult * ((a.currentVersion?.fileSizeBytes || 0) - (b.currentVersion?.fileSizeBytes || 0))
    );
  }

  return {
    documents,
    counts: {
      total: scopeTotalDocs,
      totalVersions: scopeTotalVersions,
      standalone: scopeStandaloneDocs,
      requestLinked: scopeRequestLinkedDocs,
      pendingReview: scopePendingReviewDocs,
      accepted: scopeAcceptedDocs,
      correctionRequired: scopeCorrectionDocs,
      duplicateHash: scopeDuplicateDocs,
    },
    countsScope: query.filingId
      ? 'FILING_SCOPE'
      : query.clientId
        ? 'CLIENT_SCOPE'
        : 'AUTHORIZED_DIRECTORY_SCOPE',
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getDocumentById({ actor, documentId }) {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    include: DOCUMENT_INTERNAL_INCLUDE,
  });

  if (!doc) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document');
    }
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document was not found');
  }

  const { assignment } = await assertClientAccess({
    clientId: doc.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const actorStaffProfileId = assignment?.staffProfileId || null;
  const canManageStandaloneVersions = Boolean(
    actor.role === 'STAFF' &&
      !doc.requestItemId &&
      doc.client?.status !== 'INACTIVE' &&
      (!doc.filing ||
        (FILING_DOCUMENT_MUTABLE_STATES.has(doc.filing.status) &&
          doc.filing.assignedStaffId === actorStaffProfileId))
  );

  return formatDocumentForActor(doc, {
    actorRole: actor.role,
    actorStaffProfileId,
    canManageStandaloneVersions,
  });
}

export async function prepareAuthorizedDocumentDownload({
  actor,
  documentId,
  versionId = null,
  ipAddress = null,
  userAgent = null,
}) {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      versions: {
        orderBy: [{ versionNumber: 'desc' }],
      },
    },
  });

  if (!doc) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this document');
    }
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document was not found');
  }

  await assertClientAccess({
    clientId: doc.clientId,
    actor,
    allowInactiveClient: actor.role === 'ADMIN',
  });

  const targetVersion = versionId
    ? doc.versions.find((v) => v.id === versionId)
    : doc.versions.find((v) => v.isCurrent) ||
      doc.versions.find((v) => v.versionNumber === doc.currentVersionNumber) ||
      doc.versions[0];

  if (!targetVersion) {
    throw new AppError(404, 'DOCUMENT_VERSION_NOT_FOUND', 'Requested document version was not found');
  }

  const { stream, sizeBytes } = await verifyAndOpenDownloadStream({
    storageFolder: targetVersion.storageFolder,
    storedFileName: targetVersion.storedFileName,
    expectedSizeBytes: targetVersion.fileSizeBytes,
    expectedSha256Hash: targetVersion.sha256Hash,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'DOCUMENT_DOWNLOADED',
    entityType: 'DocumentVersion',
    entityId: targetVersion.id,
    clientId: doc.clientId,
    ipAddress,
    userAgent,
    metadata: {
      documentId: doc.id,
      documentVersionId: targetVersion.id,
      versionNumber: targetVersion.versionNumber,
      originalFileName: targetVersion.originalFileName,
      fileSizeBytes: sizeBytes,
    },
  });

  return {
    stream,
    mimeType: targetVersion.mimeType,
    fileSizeBytes: sizeBytes,
    contentDisposition: buildSafeContentDispositionHeader(targetVersion.originalFileName),
    originalFileName: targetVersion.originalFileName,
  };
}

// ==========================================
// 5. Role-Scoped Dashboard Document Metrics
// ==========================================

export async function getWorkspaceDocumentSummary({ actor }) {
  const todayUtc = getTodayUtcMidnight();

  let clientScopeWhere = {};
  let staffProfileId = null;

  if (actor.role === 'STAFF') {
    const sp = await prisma.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!sp) {
      throw new AppError(403, 'FORBIDDEN', 'Staff profile is required');
    }
    staffProfileId = sp.id;
    clientScopeWhere = {
      status: { not: 'INACTIVE' },
      assignments: { some: { staffProfileId: sp.id, isActive: true } },
    };
  } else if (actor.role === 'CLIENT') {
    clientScopeWhere = {
      status: { not: 'INACTIVE' },
      clientUsers: { some: { userId: actor.id, isActive: true } },
    };
  }

  const accessibleRequestWhere = { client: clientScopeWhere };
  const accessibleActiveReqWhere = {
    ...accessibleRequestWhere,
    status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
  };
  const accessibleDocWhere = { client: clientScopeWhere };

  const [
    requestStatusGroups,
    activeItemStatusGroups,
    activeMandatoryOutstanding,
    overdueActiveItems,
    totalDocuments,
    totalVersions,
    standaloneDocuments,
  ] = await Promise.all([
    prisma.documentRequest.groupBy({
      by: ['status'],
      where: accessibleRequestWhere,
      _count: { _all: true },
    }),
    prisma.requestItem.groupBy({
      by: ['status'],
      where: { documentRequest: accessibleActiveReqWhere },
      _count: { _all: true },
    }),
    prisma.requestItem.count({
      where: {
        documentRequest: accessibleActiveReqWhere,
        isMandatory: true,
        status: { in: ['REQUESTED', 'CORRECTION_REQUIRED'] },
      },
    }),
    prisma.requestItem.count({
      where: {
        documentRequest: accessibleActiveReqWhere,
        status: { not: 'ACCEPTED' },
        OR: [
          { dueDate: { lt: todayUtc } },
          { dueDate: null, documentRequest: { dueDate: { lt: todayUtc } } },
        ],
      },
    }),
    prisma.document.count({ where: accessibleDocWhere }),
    prisma.documentVersion.count({ where: { document: accessibleDocWhere } }),
    prisma.document.count({ where: { ...accessibleDocWhere, requestItemId: null } }),
  ]);

  const reqCounts = {
    OPEN: 0,
    PARTIALLY_SUBMITTED: 0,
    UNDER_REVIEW: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };
  for (const row of requestStatusGroups) {
    reqCounts[row.status] = row._count._all;
  }

  const itemCounts = {
    REQUESTED: 0,
    SUBMITTED: 0,
    UNDER_REVIEW: 0,
    ACCEPTED: 0,
    CORRECTION_REQUIRED: 0,
    RESUBMITTED: 0,
  };
  for (const row of activeItemStatusGroups) {
    itemCounts[row.status] = row._count._all;
  }

  const activeRequestsCount = reqCounts.OPEN + reqCounts.PARTIALLY_SUBMITTED + reqCounts.UNDER_REVIEW;
  const activeRequirementsCount = Object.values(itemCounts).reduce((a, b) => a + b, 0);
  const pendingReviewCount = itemCounts.SUBMITTED + itemCounts.RESUBMITTED + itemCounts.UNDER_REVIEW;

  const baseSummary = {
    role: actor.role,
    requests: {
      total: activeRequestsCount + reqCounts.COMPLETED + reqCounts.CANCELLED,
      active: activeRequestsCount,
      open: reqCounts.OPEN,
      partiallySubmitted: reqCounts.PARTIALLY_SUBMITTED,
      underReview: reqCounts.UNDER_REVIEW,
      completed: reqCounts.COMPLETED,
      cancelled: reqCounts.CANCELLED,
    },
    activeRequirements: {
      total: activeRequirementsCount,
      requested: itemCounts.REQUESTED,
      pendingVerification: pendingReviewCount,
      accepted: itemCounts.ACCEPTED,
      correctionRequired: itemCounts.CORRECTION_REQUIRED,
      mandatoryOutstanding: activeMandatoryOutstanding,
      overdue: overdueActiveItems,
    },
    documents: {
      logicalCount: totalDocuments,
      totalVersions,
      standaloneCount: standaloneDocuments,
      requestLinkedCount: totalDocuments - standaloneDocuments,
    },
  };

  if (actor.role === 'STAFF' && staffProfileId) {
    const myActiveReqWhere = {
      ...accessibleActiveReqWhere,
      assignedStaffId: staffProfileId,
    };
    const [myActiveRequests, myPendingReviews, myCorrectionRequired, myOverdueItems] = await Promise.all([
      prisma.documentRequest.count({ where: myActiveReqWhere }),
      prisma.requestItem.count({
        where: {
          documentRequest: myActiveReqWhere,
          status: { in: ['SUBMITTED', 'RESUBMITTED', 'UNDER_REVIEW'] },
        },
      }),
      prisma.requestItem.count({
        where: {
          documentRequest: myActiveReqWhere,
          status: 'CORRECTION_REQUIRED',
        },
      }),
      prisma.requestItem.count({
        where: {
          documentRequest: myActiveReqWhere,
          status: { not: 'ACCEPTED' },
          OR: [
            { dueDate: { lt: todayUtc } },
            { dueDate: null, documentRequest: { dueDate: { lt: todayUtc } } },
          ],
        },
      }),
    ]);

    baseSummary.personalWorkload = {
      activeRequests: myActiveRequests,
      pendingReviewItems: myPendingReviews,
      correctionRequiredItems: myCorrectionRequired,
      overdueRequirements: myOverdueItems,
    };
  }

  if (actor.role === 'ADMIN') {
    const [unassignedActiveRequests, inactiveStaffReqCount] = await Promise.all([
      prisma.documentRequest.count({
        where: {
          status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
          assignedStaffId: null,
        },
      }),
      prisma.documentRequest.count({
        where: {
          status: { in: NON_TERMINAL_DOCUMENT_REQUEST_STATUSES },
          assignedStaffId: { not: null },
          assignedStaff: { user: { status: { not: 'ACTIVE' } } },
        },
      }),
    ]);
    baseSummary.governance = {
      assignmentAttentionCount: unassignedActiveRequests + inactiveStaffReqCount,
    };
  }

  return baseSummary;
}

// ==========================================
// 6. Filing Collection Progress Advisory
// ==========================================

export async function computeFilingDocumentAdvisory(txOrPrisma, filingId) {
  if (!txOrPrisma?.documentRequest || typeof txOrPrisma.documentRequest.findMany !== 'function') {
    return null;
  }

  const requests = await txOrPrisma.documentRequest.findMany({
    where: {
      filingId,
      status: { not: 'CANCELLED' },
    },
    include: {
      items: {
        include: {
          documents: {
            select: { id: true, currentVersionNumber: true },
          },
        },
      },
    },
  });

  if (requests.length === 0) {
    return {
      linkedRequestsCount: 0,
      activeRequestsCount: 0,
      completedRequestsCount: 0,
      totalRequirements: 0,
      mandatoryRequirements: 0,
      mandatoryAccepted: 0,
      mandatoryOutstanding: 0,
      pendingVerification: 0,
      correctionRequired: 0,
      hasOutstandingDocuments: false,
      warnings: [],
    };
  }

  let activeRequestsCount = 0;
  let completedRequestsCount = 0;
  let totalRequirements = 0;
  let mandatoryRequirements = 0;
  let mandatoryAccepted = 0;
  let mandatoryOutstanding = 0;
  let pendingVerification = 0;
  let correctionRequired = 0;

  for (const req of requests) {
    const progress = computeCollectionProgress(req.items, req);
    if (req.status === 'COMPLETED') completedRequestsCount += 1;
    else activeRequestsCount += 1;

    totalRequirements += progress.totalRequirements;
    mandatoryRequirements += progress.mandatoryRequirements;
    mandatoryAccepted += progress.mandatoryAccepted;
    mandatoryOutstanding += progress.mandatoryActionNeeded + progress.mandatoryPendingReview;
    pendingVerification += progress.pendingVerificationCount;
    correctionRequired += progress.mandatoryCorrectionRequired + progress.optionalCorrectionRequired;
  }

  const warnings = [];
  if (mandatoryOutstanding > 0) {
    warnings.push(
      `${mandatoryOutstanding} mandatory document requirement${mandatoryOutstanding === 1 ? '' : 's'} not yet accepted`
    );
  }
  if (pendingVerification > 0) {
    warnings.push(
      `${pendingVerification} submitted document${pendingVerification === 1 ? '' : 's'} still awaiting staff verification`
    );
  }
  if (correctionRequired > 0) {
    warnings.push(
      `${correctionRequired} document requirement${correctionRequired === 1 ? '' : 's'} currently marked Correction Required`
    );
  }

  return {
    linkedRequestsCount: requests.length,
    activeRequestsCount,
    completedRequestsCount,
    totalRequirements,
    mandatoryRequirements,
    mandatoryAccepted,
    mandatoryOutstanding,
    pendingVerification,
    correctionRequired,
    hasOutstandingDocuments: warnings.length > 0,
    warnings,
  };
}
