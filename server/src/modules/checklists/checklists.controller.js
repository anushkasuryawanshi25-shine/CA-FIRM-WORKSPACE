import { sendSuccess } from '../../utils/apiResponse.js';
import {
  addChecklistItem,
  createChecklistTemplate,
  getChecklistTemplateById,
  listChecklistTemplates,
  removeChecklistItem,
  reorderChecklistItems,
  updateChecklistItem,
  updateChecklistTemplate,
} from './checklists.service.js';

export async function getChecklistsHandler(req, res) {
  const result = await listChecklistTemplates({
    actor: req.user,
    ...req.query,
  });
  return sendSuccess(res, result, 200);
}

export async function createChecklistHandler(req, res) {
  const template = await createChecklistTemplate({
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { template }, 201);
}

export async function getChecklistByIdHandler(req, res) {
  const template = await getChecklistTemplateById({
    templateId: req.params.id,
    actor: req.user,
  });
  return sendSuccess(res, { template }, 200);
}

export async function updateChecklistHandler(req, res) {
  const template = await updateChecklistTemplate({
    templateId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { template }, 200);
}

export async function addChecklistItemHandler(req, res) {
  const item = await addChecklistItem({
    templateId: req.params.id,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { item }, 201);
}

export async function updateChecklistItemHandler(req, res) {
  const item = await updateChecklistItem({
    templateId: req.params.id,
    itemId: req.params.itemId,
    actor: req.user,
    payload: req.body,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { item }, 200);
}

export async function removeChecklistItemHandler(req, res) {
  const result = await removeChecklistItem({
    templateId: req.params.id,
    itemId: req.params.itemId,
    actor: req.user,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
}

export async function reorderChecklistItemsHandler(req, res) {
  const items = await reorderChecklistItems({
    templateId: req.params.id,
    itemIds: req.body.itemIds,
    actor: req.user,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, { items }, 200);
}
