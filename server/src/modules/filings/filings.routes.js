import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createFilingSchema,
  filingIdParamSchema,
  listClientFilingsSchema,
  listFilingsSchema,
  transitionFilingSchema,
  updateFilingMetadataSchema,
} from './filings.validation.js';
import {
  createFilingHandler,
  getClientFilingsHandler,
  getFilingByIdHandler,
  getFilingHistoryHandler,
  getFilingsHandler,
  transitionFilingHandler,
  updateFilingMetadataHandler,
} from './filings.controller.js';
import { nestedFilingTasksRouter } from '../tasks/tasks.routes.js';
import { nestedFilingDocumentRequestsRouter } from '../documentRequests/documentRequests.routes.js';
import { nestedFilingDocumentsRouter } from '../documents/documents.routes.js';

// Mounted at /api/v1/filings
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listFilingsSchema),
  asyncHandler(getFilingsHandler)
);

router.post(
  '/',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(createFilingSchema),
  asyncHandler(createFilingHandler)
);

router.get(
  '/:id',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(filingIdParamSchema),
  asyncHandler(getFilingByIdHandler)
);

router.patch(
  '/:id',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(updateFilingMetadataSchema),
  asyncHandler(updateFilingMetadataHandler)
);

router.post(
  '/:id/transition',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(transitionFilingSchema),
  asyncHandler(transitionFilingHandler)
);

router.get(
  '/:id/history',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(filingIdParamSchema),
  asyncHandler(getFilingHistoryHandler)
);

// Filing-scoped tasks (Phase 3B Batch 4)
router.use('/:filingId/tasks', nestedFilingTasksRouter);

// Filing-scoped document requests (Phase 4A)
router.use('/:filingId/document-requests', nestedFilingDocumentRequestsRouter);

// Filing-scoped documents (Phase 4BCD)
router.use('/:filingId/documents', nestedFilingDocumentsRouter);

export default router;

// Sub-router mounted at /api/v1/clients/:clientId/filings
export const nestedClientFilingsRouter = Router({ mergeParams: true });
nestedClientFilingsRouter.use(requireAuth);

nestedClientFilingsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listClientFilingsSchema),
  asyncHandler(getClientFilingsHandler)
);
