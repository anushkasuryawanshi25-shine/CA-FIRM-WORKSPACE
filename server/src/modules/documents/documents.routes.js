import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import {
  documentDownloadRateLimiter,
  documentUploadRateLimiter,
} from '../../middleware/rateLimit.middleware.js';
import { singleDocumentUpload } from '../../middleware/upload.middleware.js';
import { validate } from '../../middleware/validate.js';
import {
  createStandaloneDocumentHandler,
  downloadDocumentHandler,
  getDocumentByIdHandler,
  getDocumentsSummaryHandler,
  listClientDocumentsHandler,
  listDocumentsHandler,
  listFilingDocumentsHandler,
  preAuthorizeItemUploadMiddleware,
  preAuthorizeStandaloneCreateMiddleware,
  preAuthorizeStandaloneVersionMiddleware,
  reviewRequestItemHandler,
  uploadRequestItemHandler,
  uploadStandaloneVersionHandler,
} from './documents.controller.js';
import {
  createStandaloneDocumentBodySchema,
  documentIdParamSchema,
  documentVersionDownloadParamSchema,
  downloadDocumentSchema,
  listClientDocumentsSchema,
  listDocumentsSchema,
  listFilingDocumentsSchema,
  requestItemIdParamSchema,
  reviewRequestItemSchema,
  uploadRequestItemBodySchema,
  uploadStandaloneVersionBodySchema,
} from './documents.validation.js';

const router = Router();
router.use(requireAuth);

// Role-scoped workspace summary for Admin, Staff, and Client home dashboards
router.get(
  '/summary',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  getDocumentsSummaryHandler
);

router.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listDocumentsSchema),
  listDocumentsHandler
);

router.post(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  csrfProtection,
  documentUploadRateLimiter,
  preAuthorizeStandaloneCreateMiddleware,
  singleDocumentUpload('file'),
  validate(createStandaloneDocumentBodySchema),
  createStandaloneDocumentHandler
);

router.get(
  '/:id',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(documentIdParamSchema),
  getDocumentByIdHandler
);

router.post(
  '/:id/versions',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  csrfProtection,
  documentUploadRateLimiter,
  validate(documentIdParamSchema),
  preAuthorizeStandaloneVersionMiddleware,
  singleDocumentUpload('file'),
  validate(uploadStandaloneVersionBodySchema),
  uploadStandaloneVersionHandler
);

router.get(
  '/:id/download',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  documentDownloadRateLimiter,
  validate(downloadDocumentSchema),
  downloadDocumentHandler
);

router.get(
  '/:id/versions/:versionId/download',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  documentDownloadRateLimiter,
  validate(documentVersionDownloadParamSchema),
  downloadDocumentHandler
);

export const requestItemDocumentsRouter = Router();
requestItemDocumentsRouter.use(requireAuth);

requestItemDocumentsRouter.post(
  '/:itemId/upload',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  csrfProtection,
  documentUploadRateLimiter,
  validate(requestItemIdParamSchema),
  preAuthorizeItemUploadMiddleware,
  singleDocumentUpload('file'),
  validate(uploadRequestItemBodySchema),
  uploadRequestItemHandler
);

requestItemDocumentsRouter.post(
  '/:itemId/review',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  csrfProtection,
  validate(reviewRequestItemSchema),
  reviewRequestItemHandler
);

export const nestedClientDocumentsRouter = Router({ mergeParams: true });
nestedClientDocumentsRouter.use(requireAuth);
nestedClientDocumentsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listClientDocumentsSchema),
  listClientDocumentsHandler
);

export const nestedFilingDocumentsRouter = Router({ mergeParams: true });
nestedFilingDocumentsRouter.use(requireAuth);
nestedFilingDocumentsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listFilingDocumentsSchema),
  listFilingDocumentsHandler
);

export default router;
