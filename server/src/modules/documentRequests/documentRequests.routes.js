import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addRequestItemSchema,
  cancelDocumentRequestSchema,
  completeDocumentRequestSchema,
  createDocumentRequestSchema,
  deleteRequestItemSchema,
  documentRequestIdParamSchema,
  listClientDocumentRequestsSchema,
  listDocumentRequestsSchema,
  listFilingDocumentRequestsSchema,
  reassignDocumentRequestSchema,
  reorderRequestItemsSchema,
  updateDocumentRequestSchema,
  updateRequestItemSchema,
} from './documentRequests.validation.js';
import {
  addRequestItemHandler,
  cancelDocumentRequestHandler,
  completeDocumentRequestHandler,
  createDocumentRequestHandler,
  getClientDocumentRequestsHandler,
  getDocumentRequestByIdHandler,
  getDocumentRequestHistoryHandler,
  getDocumentRequestsHandler,
  getFilingDocumentRequestsHandler,
  reassignDocumentRequestHandler,
  removeRequestItemHandler,
  reorderRequestItemsHandler,
  updateDocumentRequestMetadataHandler,
  updateRequestItemHandler,
} from './documentRequests.controller.js';

// Mounted at /api/v1/document-requests
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listDocumentRequestsSchema),
  asyncHandler(getDocumentRequestsHandler)
);

router.post(
  '/',
  requireRole('STAFF'),
  csrfProtection,
  validate(createDocumentRequestSchema),
  asyncHandler(createDocumentRequestHandler)
);

router.get(
  '/:id',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(documentRequestIdParamSchema),
  asyncHandler(getDocumentRequestByIdHandler)
);

router.patch(
  '/:id',
  requireRole('STAFF'),
  csrfProtection,
  validate(updateDocumentRequestSchema),
  asyncHandler(updateDocumentRequestMetadataHandler)
);

router.put(
  '/:id/items/reorder',
  requireRole('STAFF'),
  csrfProtection,
  validate(reorderRequestItemsSchema),
  asyncHandler(reorderRequestItemsHandler)
);

router.post(
  '/:id/items',
  requireRole('STAFF'),
  csrfProtection,
  validate(addRequestItemSchema),
  asyncHandler(addRequestItemHandler)
);

router.patch(
  '/:id/items/:itemId',
  requireRole('STAFF'),
  csrfProtection,
  validate(updateRequestItemSchema),
  asyncHandler(updateRequestItemHandler)
);

router.delete(
  '/:id/items/:itemId',
  requireRole('STAFF'),
  csrfProtection,
  validate(deleteRequestItemSchema),
  asyncHandler(removeRequestItemHandler)
);

router.post(
  '/:id/complete',
  requireRole('STAFF'),
  csrfProtection,
  validate(completeDocumentRequestSchema),
  asyncHandler(completeDocumentRequestHandler)
);

router.post(
  '/:id/cancel',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(cancelDocumentRequestSchema),
  asyncHandler(cancelDocumentRequestHandler)
);

router.patch(
  '/:id/reassign',
  requireRole('ADMIN'),
  csrfProtection,
  validate(reassignDocumentRequestSchema),
  asyncHandler(reassignDocumentRequestHandler)
);

router.get(
  '/:id/history',
  requireRole('ADMIN', 'STAFF'),
  validate(documentRequestIdParamSchema),
  asyncHandler(getDocumentRequestHistoryHandler)
);

export default router;

// Sub-router mounted at /api/v1/clients/:clientId/document-requests
export const nestedClientDocumentRequestsRouter = Router({ mergeParams: true });
nestedClientDocumentRequestsRouter.use(requireAuth);

nestedClientDocumentRequestsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listClientDocumentRequestsSchema),
  asyncHandler(getClientDocumentRequestsHandler)
);

// Sub-router mounted at /api/v1/filings/:filingId/document-requests
export const nestedFilingDocumentRequestsRouter = Router({ mergeParams: true });
nestedFilingDocumentRequestsRouter.use(requireAuth);

nestedFilingDocumentRequestsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listFilingDocumentRequestsSchema),
  asyncHandler(getFilingDocumentRequestsHandler)
);
