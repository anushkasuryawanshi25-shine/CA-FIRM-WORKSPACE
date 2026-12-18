import { AppError } from '../../utils/AppError.js';

export const NON_TERMINAL_DOCUMENT_REQUEST_STATUSES = ['OPEN', 'PARTIALLY_SUBMITTED', 'UNDER_REVIEW'];
export const TERMINAL_DOCUMENT_REQUEST_STATUSES = ['COMPLETED', 'CANCELLED'];

/**
 * Computes comprehensive persisted collection progress metrics across RequestItems.
 * Historical versions never inflate completed/uploaded requirement counts.
 */
export function computeCollectionProgress(items = [], currentRequest = null) {
  let mandatory = 0;
  let optional = 0;
  let mandatoryAccepted = 0;
  let mandatoryPendingReview = 0;
  let mandatoryActionNeeded = 0;
  let mandatoryRequested = 0;
  let mandatoryCorrectionRequired = 0;

  let optionalAccepted = 0;
  let optionalPendingReview = 0;
  let optionalUnsubmitted = 0;
  let optionalCorrectionRequired = 0;

  let uploadedRequirements = 0;
  let logicalDocumentCount = 0;
  let historicalVersionCount = 0;

  const waivedList = Array.isArray(currentRequest?.waiverDetails?.waivedItems)
    ? currentRequest.waiverDetails.waivedItems
    : [];
  const waivedIdSet = new Set(waivedList.map((w) => w.requestItemId).filter(Boolean));

  for (const item of items) {
    const doc = item.document || (Array.isArray(item.documents) ? item.documents[0] : null) || null;
    const versionsCount = doc
      ? Number(doc.currentVersionNumber || (Array.isArray(doc.versions) ? doc.versions.length : 1) || 1)
      : Number(item._versionsCount || 0);

    if (doc) {
      logicalDocumentCount += 1;
    }
    if (versionsCount > 0) {
      uploadedRequirements += 1;
      historicalVersionCount += versionsCount;
    }

    const status = item.status || 'REQUESTED';
    if (item.isMandatory) {
      mandatory += 1;
      if (status === 'ACCEPTED') {
        mandatoryAccepted += 1;
      } else if (status === 'SUBMITTED' || status === 'RESUBMITTED' || status === 'UNDER_REVIEW') {
        mandatoryPendingReview += 1;
      } else {
        mandatoryActionNeeded += 1;
        if (status === 'REQUESTED') mandatoryRequested += 1;
        if (status === 'CORRECTION_REQUIRED') mandatoryCorrectionRequired += 1;
      }
    } else {
      optional += 1;
      if (status === 'ACCEPTED') {
        optionalAccepted += 1;
      } else if (status === 'SUBMITTED' || status === 'RESUBMITTED' || status === 'UNDER_REVIEW') {
        optionalPendingReview += 1;
      } else if (status === 'CORRECTION_REQUIRED') {
        optionalCorrectionRequired += 1;
      } else {
        optionalUnsubmitted += 1;
      }
    }
  }

  const total = items.length;
  const pendingVerificationCount = mandatoryPendingReview + optionalPendingReview;
  const hasMandatoryRequirements = mandatory > 0;
  const mandatoryCompletionPercentage = hasMandatoryRequirements
    ? Math.round((mandatoryAccepted / mandatory) * 100)
    : null;
  const allMandatoryAccepted = mandatoryActionNeeded === 0 && mandatoryPendingReview === 0;
  const allRequirementsAccepted = total > 0 && mandatoryAccepted + optionalAccepted === total;

  const hasAnyUploadedOrReviewedActivity =
    historicalVersionCount > 0 ||
    items.some((item) => item.status !== 'REQUESTED');

  const blockingReasons = [];
  if (total === 0) {
    blockingReasons.push('NO_REQUIREMENTS');
  }
  if (mandatoryRequested > 0) {
    blockingReasons.push('MANDATORY_ITEMS_MISSING');
  }
  if (mandatoryCorrectionRequired > 0) {
    blockingReasons.push('MANDATORY_CORRECTIONS_PENDING');
  }
  if (pendingVerificationCount > 0) {
    blockingReasons.push('PENDING_VERIFICATION_EXISTS');
  }

  const requestStatus = currentRequest?.status || 'OPEN';
  const isAlreadyTerminal = TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(requestStatus);

  const requiresWaiverConfirmation =
    !allRequirementsAccepted &&
    (optionalUnsubmitted > 0 || optionalCorrectionRequired > 0 || (!hasMandatoryRequirements && total > 0));
  const requiresWaiverReason =
    optionalCorrectionRequired > 0 ||
    (!hasMandatoryRequirements && optionalAccepted === 0 && total > 0);

  const canExplicitlyComplete =
    !isAlreadyTerminal &&
    total > 0 &&
    mandatoryActionNeeded === 0 &&
    pendingVerificationCount === 0;

  const readyForExplicitCompletionIndicator = Boolean(
    canExplicitlyComplete && !allRequirementsAccepted
  );

  return {
    totalRequirements: total,
    mandatoryRequirements: mandatory,
    optionalRequirements: optional,
    mandatoryAccepted,
    mandatoryPendingReview,
    mandatoryActionNeeded,
    mandatoryRequested,
    mandatoryCorrectionRequired,
    optionalAccepted,
    optionalPendingReview,
    optionalUnsubmitted,
    optionalCorrectionRequired,
    waivedOptionalCount: requestStatus === 'COMPLETED' ? waivedIdSet.size : 0,
    uploadedRequirements,
    logicalDocumentCount,
    historicalVersionCount,
    pendingVerificationCount,
    hasMandatoryRequirements,
    mandatoryCompletionPercentage,
    mandatoryCompletionDisplay: hasMandatoryRequirements
      ? `${mandatoryCompletionPercentage}%`
      : 'No mandatory requirements',
    allMandatoryAccepted,
    allRequirementsAccepted,
    hasAnyUploadedOrReviewedActivity,
    canAutoComplete: allRequirementsAccepted && total > 0,
    canExplicitlyComplete,
    readyForExplicitCompletionIndicator,
    requiresWaiverConfirmation,
    requiresWaiverReason,
    blockingReasons,
  };
}

/**
 * Deterministic single source of truth for DocumentRequest status synchronization.
 * Never overwrites terminal COMPLETED or CANCELLED states.
 */
export function deriveSynchronizedDocumentRequestStatus(items = [], currentRequest = null) {
  const existingStatus = currentRequest?.status || 'OPEN';
  if (TERMINAL_DOCUMENT_REQUEST_STATUSES.includes(existingStatus)) {
    return {
      nextStatus: existingStatus,
      shouldAutoComplete: false,
      progress: computeCollectionProgress(items, currentRequest),
    };
  }

  const progress = computeCollectionProgress(items, currentRequest);

  // Precedence 1: Zero requirements stay OPEN
  if (progress.totalRequirements === 0) {
    return { nextStatus: 'OPEN', shouldAutoComplete: false, progress };
  }

  // Precedence 2: Automatic completion when >=1 requirement exists and EVERY requirement is ACCEPTED
  if (progress.allRequirementsAccepted) {
    return { nextStatus: 'COMPLETED', shouldAutoComplete: true, progress };
  }

  // Precedence 3: Untouched collection (0 versions, all REQUESTED) -> OPEN
  if (!progress.hasAnyUploadedOrReviewedActivity) {
    return { nextStatus: 'OPEN', shouldAutoComplete: false, progress };
  }

  // Precedence 4: Active verification pending without missing/rejected blockers -> UNDER_REVIEW
  // Optional unsubmitted (REQUESTED) items do not trap active mandatory reviews out of UNDER_REVIEW,
  // but when ZERO items remain pending verification, optional unsubmitted/rejected items keep status
  // at PARTIALLY_SUBMITTED until Staff explicitly completes or client uploads them.
  if (
    progress.pendingVerificationCount > 0 &&
    progress.mandatoryActionNeeded === 0 &&
    progress.optionalCorrectionRequired === 0
  ) {
    return { nextStatus: 'UNDER_REVIEW', shouldAutoComplete: false, progress };
  }

  // Precedence 5: Submission/review activity exists alongside outstanding or rejected items
  return { nextStatus: 'PARTIALLY_SUBMITTED', shouldAutoComplete: false, progress };
}

/**
 * Validates explicit Staff completion preconditions & optional item waiver rules.
 */
export function validateExplicitCollectionCompletion({
  request,
  items,
  payload = {},
}) {
  if (request.status === 'CANCELLED') {
    throw new AppError(409, 'DOCUMENT_REQUEST_CANCELLED', 'Cancelled document requests cannot be completed');
  }
  if (request.status === 'COMPLETED') {
    throw new AppError(409, 'DOCUMENT_REQUEST_COMPLETED', 'Document request is already completed');
  }

  const progress = computeCollectionProgress(items, request);

  if (progress.totalRequirements === 0) {
    throw new AppError(
      409,
      'NO_REQUIREMENTS',
      'At least one valid requirement must exist before completing this collection'
    );
  }
  if (progress.mandatoryActionNeeded > 0) {
    throw new AppError(
      409,
      'MANDATORY_ITEMS_INCOMPLETE',
      'All mandatory requirements must be accepted before completing this document request'
    );
  }
  if (progress.pendingVerificationCount > 0) {
    throw new AppError(
      409,
      'PENDING_REVIEWS_EXIST',
      'All submitted documents (mandatory and optional) must be reviewed before completing this request'
    );
  }

  const unresolvedOptionalItems = items.filter(
    (item) => !item.isMandatory && item.status !== 'ACCEPTED'
  );

  if (unresolvedOptionalItems.length > 0 && !payload.confirmWaiveOptionalItems) {
    throw new AppError(
      400,
      'WAIVER_CONFIRMATION_REQUIRED',
      'Explicit confirmation is required to waive unresolved optional requirements'
    );
  }

  const hasRejectedOptional = unresolvedOptionalItems.some(
    (item) => item.status === 'CORRECTION_REQUIRED'
  );
  const isUntouchedOptionalOnly =
    !progress.hasMandatoryRequirements && progress.optionalAccepted === 0;
  const trimmedReason = typeof payload.waiverReason === 'string' ? payload.waiverReason.trim() : '';

  if (hasRejectedOptional && trimmedReason.length < 5) {
    throw new AppError(
      400,
      'WAIVER_REASON_REQUIRED',
      'A meaningful waiver reason (at least 5 characters) is required when waiving rejected optional requirements'
    );
  }

  if (isUntouchedOptionalOnly && trimmedReason.length < 5) {
    throw new AppError(
      400,
      'WAIVER_REASON_REQUIRED',
      'A meaningful reason (at least 5 characters) is required to close an optional-only request with no accepted documents'
    );
  }

  const waivedItems = unresolvedOptionalItems.map((item) => ({
    requestItemId: item.id,
    title: item.title,
    isMandatory: false,
    statusAtWaiver: item.status,
    reason: trimmedReason || (item.status === 'REQUESTED' ? 'Optional requirement not submitted' : null),
  }));

  return {
    progress,
    waivedItems,
    waiverReason: trimmedReason || null,
  };
}
