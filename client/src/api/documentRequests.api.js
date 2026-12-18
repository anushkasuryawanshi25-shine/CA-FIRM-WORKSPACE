import { apiClient } from './client';

export const documentRequestKeys = {
  all: ['document-requests'],
  list: (actorScope, params) => ['document-requests', 'list', actorScope, params],
  clientList: (clientId, actorScope, params) => ['document-requests', 'client', clientId, actorScope, params],
  filingList: (filingId, actorScope, params) => ['document-requests', 'filing', filingId, actorScope, params],
  detail: (requestId, actorScope) => ['document-requests', 'detail', requestId, actorScope],
  history: (requestId, actorScope) => ['document-requests', 'history', requestId, actorScope],
};

export async function invalidateDocumentRequestQueries(
  queryClient,
  { requestId = null, clientId = null, filingId = null } = {}
) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['document-requests', 'list'] }),
    queryClient.invalidateQueries({ queryKey: ['document-requests', 'client'] }),
    queryClient.invalidateQueries({ queryKey: ['document-requests', 'filing'] }),
  ];

  if (clientId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['document-requests', 'client', clientId] }));
  }
  if (filingId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['document-requests', 'filing', filingId] }));
  }
  if (requestId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['document-requests', 'detail', requestId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['document-requests', 'history', requestId] }));
  }

  await Promise.all(jobs);
}

export async function fetchDocumentRequestsRequest(params = {}, { signal } = {}) {
  const response = await apiClient.get('/document-requests', { params, signal });
  return response.data.data;
}

export async function fetchClientDocumentRequestsRequest(clientId, params = {}, { signal } = {}) {
  const response = await apiClient.get(`/clients/${clientId}/document-requests`, { params, signal });
  return response.data.data;
}

export async function fetchFilingDocumentRequestsRequest(filingId, params = {}, { signal } = {}) {
  const response = await apiClient.get(`/filings/${filingId}/document-requests`, { params, signal });
  return response.data.data;
}

export async function fetchDocumentRequestByIdRequest(requestId, { signal } = {}) {
  const response = await apiClient.get(`/document-requests/${requestId}`, { signal });
  return response.data.data.documentRequest;
}

export async function createDocumentRequestRequest(payload) {
  const response = await apiClient.post('/document-requests', payload);
  return response.data.data.documentRequest;
}

export async function updateDocumentRequestMetadataRequest(requestId, payload) {
  const response = await apiClient.patch(`/document-requests/${requestId}`, payload);
  return response.data.data.documentRequest;
}

export async function addRequestItemRequest(requestId, payload) {
  const response = await apiClient.post(`/document-requests/${requestId}/items`, payload);
  return response.data.data.documentRequest;
}

export async function updateRequestItemRequest(requestId, itemId, payload) {
  const response = await apiClient.patch(`/document-requests/${requestId}/items/${itemId}`, payload);
  return response.data.data.documentRequest;
}

export async function removeRequestItemRequest(requestId, itemId, expectedUpdatedAt) {
  const response = await apiClient.delete(`/document-requests/${requestId}/items/${itemId}`, {
    data: { expectedUpdatedAt },
  });
  return response.data.data.documentRequest;
}

export async function reorderRequestItemsRequest(requestId, payload) {
  const response = await apiClient.put(`/document-requests/${requestId}/items/reorder`, payload);
  return response.data.data.documentRequest;
}

export async function cancelDocumentRequestRequest(requestId, payload) {
  const response = await apiClient.post(`/document-requests/${requestId}/cancel`, payload);
  return response.data.data.documentRequest;
}

export async function completeDocumentRequestRequest(requestId, payload) {
  const response = await apiClient.post(`/document-requests/${requestId}/complete`, payload);
  return response.data.data.documentRequest;
}

export async function reassignDocumentRequestRequest(requestId, payload) {
  const response = await apiClient.patch(`/document-requests/${requestId}/reassign`, payload);
  return response.data.data.documentRequest;
}

export async function fetchDocumentRequestHistoryRequest(requestId, { signal } = {}) {
  const response = await apiClient.get(`/document-requests/${requestId}/history`, { signal });
  return response.data.data;
}
