import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  checklistIdParamSchema,
  checklistItemParamSchema,
  createChecklistItemSchema,
  createChecklistSchema,
  listChecklistsSchema,
  reorderChecklistItemsSchema,
  updateChecklistItemSchema,
  updateChecklistSchema,
} from './checklists.validation.js';
import {
  addChecklistItemHandler,
  createChecklistHandler,
  getChecklistByIdHandler,
  getChecklistsHandler,
  removeChecklistItemHandler,
  reorderChecklistItemsHandler,
  updateChecklistHandler,
  updateChecklistItemHandler,
} from './checklists.controller.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireRole('ADMIN', 'STAFF'), validate(listChecklistsSchema), asyncHandler(getChecklistsHandler));
router.post('/', requireRole('ADMIN'), csrfProtection, validate(createChecklistSchema), asyncHandler(createChecklistHandler));
router.get('/:id', requireRole('ADMIN', 'STAFF'), validate(checklistIdParamSchema), asyncHandler(getChecklistByIdHandler));
router.patch(
  '/:id',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateChecklistSchema),
  asyncHandler(updateChecklistHandler)
);

// Ordered checklist item routes (reorder declared cleanly with distinct sub-path)
router.put(
  '/:id/items/reorder',
  requireRole('ADMIN'),
  csrfProtection,
  validate(reorderChecklistItemsSchema),
  asyncHandler(reorderChecklistItemsHandler)
);
router.post(
  '/:id/items',
  requireRole('ADMIN'),
  csrfProtection,
  validate(createChecklistItemSchema),
  asyncHandler(addChecklistItemHandler)
);
router.patch(
  '/:id/items/:itemId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateChecklistItemSchema),
  asyncHandler(updateChecklistItemHandler)
);
router.delete(
  '/:id/items/:itemId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(checklistItemParamSchema),
  asyncHandler(removeChecklistItemHandler)
);

export default router;
