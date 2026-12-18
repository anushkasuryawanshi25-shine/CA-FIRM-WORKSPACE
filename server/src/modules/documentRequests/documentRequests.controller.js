import { AppError } from '../../utils/AppError.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import {
  addRequestItem,
  cancelDocumentRequest,
  completeDocumentRequest,
  createDocumentRequest,
  getDocumentRequestById,
  getDocumentRequestHistory,
  listDocumentRequests,
  reassignDocumentRequest,
  removeRequestItem,
  reorderRequestItems,
  updateDocumentRequestMetadata,
  updateRequestItem,
} from './documentRequests.service.js';

export async function getDocumentRequestsHandler(req, res) {
  const result = await listDocumentRequests({
    actor: req.user,
    query: req.query,
    countsScope: 'AUTHORIZED_DIRECTORY_SCOPE',
  });
  return sendSuccess(res, result, 200);
}

export async function getClientDocumentRequestsHandler(req, res) {
  const result = await listDocumentRequests({
    actor: req.user,
    query: req.query,
    fixedClientId: req.params.clientId,
    countsScope: 'CLIENT_SCOPE',
  });
  return sendSuccess(res, result, 200);
}

export async function getFilingDocumentRequestsHandler(req, res) {
  const result = await listDocumentRequests({
    actor: req.user,
    query: req.query,
    fixedFilingId: req.params.filingId,
    countsScope: 'FILING_SCOPE',
  });
  return sendSuccess(res, result, 200);
}

export async function getDocumentRequestByIdHandler(req, res) {
  const documentRequest = await getDocumentRequestById({
    actor: req.user,
    requestId: req.params.id,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function createDocumentRequestHandler(req, res) {
  const documentRequest = await createDocumentRequest({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 201);
}

export async function updateDocumentRequestMetadataHandler(req, res) {
  const documentRequest = await updateDocumentRequestMetadata({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function addRequestItemHandler(req, res) {
  const documentRequest = await addRequestItem({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 201);
}

export async function updateRequestItemHandler(req, res) {
  const documentRequest = await updateRequestItem({
    actor: req.user,
    requestId: req.params.id,
    itemId: req.params.itemId,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function removeRequestItemHandler(req, res) {
  const expectedUpdatedAt = req.body?.expectedUpdatedAt || req.query?.expectedUpdatedAt;
  if (!expectedUpdatedAt) {
    throw new AppError(400, 'VALIDATION_ERROR', 'expectedUpdatedAt concurrency token is required', [
      {
        location: 'body',
        path: 'expectedUpdatedAt',
        message: 'expectedUpdatedAt concurrency token is required',
      },
    ]);
  }
  const documentRequest = await removeRequestItem({
    actor: req.user,
    requestId: req.params.id,
    itemId: req.params.itemId,
    expectedUpdatedAt,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function reorderRequestItemsHandler(req, res) {
  const documentRequest = await reorderRequestItems({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function cancelDocumentRequestHandler(req, res) {
  const documentRequest = await cancelDocumentRequest({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function reassignDocumentRequestHandler(req, res) {
  const documentRequest = await reassignDocumentRequest({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function completeDocumentRequestHandler(req, res) {
  const documentRequest = await completeDocumentRequest({
    actor: req.user,
    requestId: req.params.id,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || null,
  });
  return sendSuccess(res, { documentRequest }, 200);
}

export async function getDocumentRequestHistoryHandler(req, res) {
  const result = await getDocumentRequestHistory({
    actor: req.user,
    requestId: req.params.id,
  });
  return sendSuccess(res, result, 200);
}
