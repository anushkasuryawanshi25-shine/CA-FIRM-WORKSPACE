import { apiClient } from './client';

export async function fetchChecklistsRequest(params = {}, options = {}) {
  const response = await apiClient.get('/checklists', { params, signal: options.signal });
  return response.data.data;
}

export async function fetchChecklistByIdRequest(templateId, options = {}) {
  const response = await apiClient.get(`/checklists/${templateId}`, { signal: options.signal });
  return response.data.data.template;
}

export async function createChecklistRequest(payload) {
  const response = await apiClient.post('/checklists', payload);
  return response.data.data.template;
}

export async function updateChecklistRequest(templateId, payload) {
  const response = await apiClient.patch(`/checklists/${templateId}`, payload);
  return response.data.data.template;
}

export async function addChecklistItemRequest(templateId, payload) {
  const response = await apiClient.post(`/checklists/${templateId}/items`, payload);
  return response.data.data.item;
}

export async function updateChecklistItemRequest(templateId, itemId, payload) {
  const response = await apiClient.patch(`/checklists/${templateId}/items/${itemId}`, payload);
  return response.data.data.item;
}

export async function removeChecklistItemRequest(templateId, itemId) {
  const response = await apiClient.delete(`/checklists/${templateId}/items/${itemId}`);
  return response.data.data;
}

export async function reorderChecklistItemsRequest(templateId, itemIds) {
  const response = await apiClient.put(`/checklists/${templateId}/items/reorder`, { itemIds });
  return response.data.data.items;
}
