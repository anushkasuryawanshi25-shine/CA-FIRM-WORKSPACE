import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { AppError } from '../../utils/AppError.js';
import {
  createStandaloneDocument,
  getDocumentById,
  getWorkspaceDocumentSummary,
  listDocuments,
  preAuthorizeRequestItemUpload,
  preAuthorizeStandaloneCreate,
  preAuthorizeStandaloneVersionUpload,
  prepareAuthorizedDocumentDownload,
  reviewRequestItemDocument,
  uploadRequestItemDocument,
  uploadStandaloneDocumentVersion,
} from './documents.service.js';

export const preAuthorizeItemUploadMiddleware = asyncHandler(async (req, _res, next) => {
  await preAuthorizeRequestItemUpload({
    actor: req.user,
    itemId: req.params.itemId,
  });
  return next();
});

export const preAuthorizeStandaloneCreateMiddleware = asyncHandler(async (req, _res, next) => {
  await preAuthorizeStandaloneCreate({
    actor: req.user,
  });
  return next();
});

export const preAuthorizeStandaloneVersionMiddleware = asyncHandler(async (req, _res, next) => {
  await preAuthorizeStandaloneVersionUpload({
    actor: req.user,
    documentId: req.params.id,
  });
  return next();
});

export const uploadRequestItemHandler = asyncHandler(async (req, res) => {
  const result = await uploadRequestItemDocument({
    actor: req.user,
    itemId: req.params.itemId,
    file: req.file,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 201);
});

export const reviewRequestItemHandler = asyncHandler(async (req, res) => {
  const result = await reviewRequestItemDocument({
    actor: req.user,
    itemId: req.params.itemId,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
});

export const getDocumentsSummaryHandler = asyncHandler(async (req, res) => {
  const summary = await getWorkspaceDocumentSummary({ actor: req.user });
  return sendSuccess(res, { summary }, 200);
});

export const listDocumentsHandler = asyncHandler(async (req, res) => {
  const result = await listDocuments({
    actor: req.user,
    query: req.query,
  });
  return sendSuccess(res, result, 200);
});

export const listClientDocumentsHandler = asyncHandler(async (req, res) => {
  if (req.query.clientId && req.query.clientId !== req.params.clientId) {
    throw new AppError(400, 'CONFLICTING_CLIENT_FILTER', 'Query clientId conflicts with route clientId');
  }
  const result = await listDocuments({
    actor: req.user,
    query: { ...req.query, clientId: req.params.clientId },
  });
  return sendSuccess(res, result, 200);
});

export const listFilingDocumentsHandler = asyncHandler(async (req, res) => {
  if (req.query.filingId && req.query.filingId !== req.params.filingId) {
    throw new AppError(400, 'CONFLICTING_FILING_FILTER', 'Query filingId conflicts with route filingId');
  }
  const result = await listDocuments({
    actor: req.user,
    query: { ...req.query, filingId: req.params.filingId },
  });
  return sendSuccess(res, result, 200);
});

export const createStandaloneDocumentHandler = asyncHandler(async (req, res) => {
  const result = await createStandaloneDocument({
    actor: req.user,
    file: req.file,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 201);
});

export const getDocumentByIdHandler = asyncHandler(async (req, res) => {
  const document = await getDocumentById({
    actor: req.user,
    documentId: req.params.id,
  });
  return sendSuccess(res, { document }, 200);
});

export const uploadStandaloneVersionHandler = asyncHandler(async (req, res) => {
  const result = await uploadStandaloneDocumentVersion({
    actor: req.user,
    documentId: req.params.id,
    file: req.file,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 201);
});

export const downloadDocumentHandler = asyncHandler(async (req, res) => {
  const versionId = req.params.versionId || req.query.versionId || null;
  const download = await prepareAuthorizedDocumentDownload({
    actor: req.user,
    documentId: req.params.id,
    versionId,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.setHeader('Content-Type', download.mimeType);
  res.setHeader('Content-Length', String(download.fileSizeBytes));
  res.setHeader('Content-Disposition', download.contentDisposition);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  download.stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: {
          code: 'STORAGE_STREAM_ERROR',
          message: 'Failed to read document from private storage',
        },
      });
    } else {
      res.destroy();
    }
  });

  return download.stream.pipe(res);
});
