import { apiClient } from './client';

export const filingKeys = {
  all: ['filings'],
  list: (actorScope, params) => ['filings', 'list', actorScope || 'ANON', params],
  clientList: (clientId, actorScope, params) => ['filings', 'client', clientId, actorScope || 'ANON', params],
  detail: (filingId, actorScope) => ['filings', 'detail', filingId, actorScope || 'ANON'],
  history: (filingId, actorScope) => ['filings', 'history', filingId, actorScope || 'ANON'],
};

export async function invalidateFilingQueries(queryClient, { filingId = null, clientId = null } = {}) {
  const tasks = [
    queryClient.invalidateQueries({ queryKey: ['filings', 'list'] }),
    queryClient.invalidateQueries({ queryKey: ['filings', 'client'] }),
    queryClient.invalidateQueries({ queryKey: ['task-create-client-filings'] }),
  ];

  if (clientId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ['filings', 'client', clientId] }));
  }

  if (filingId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ['filings', 'detail', filingId] }));
    tasks.push(queryClient.invalidateQueries({ queryKey: ['filings', 'history', filingId] }));
  }

  await Promise.all(tasks);
}

export async function fetchFilingsRequest(params = {}, options = {}) {
  const response = await apiClient.get('/filings', {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchClientFilingsRequest(clientId, params = {}, options = {}) {
  const response = await apiClient.get(`/clients/${clientId}/filings`, {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchFilingByIdRequest(filingId, options = {}) {
  const response = await apiClient.get(`/filings/${filingId}`, {
    signal: options.signal,
  });
  return response.data.data.filing;
}

export async function fetchFilingHistoryRequest(filingId, options = {}) {
  const response = await apiClient.get(`/filings/${filingId}/history`, {
    signal: options.signal,
  });
  return response.data.data;
}

export async function createFilingRequest(payload) {
  const response = await apiClient.post('/filings', payload);
  return response.data.data.filing;
}

export async function updateFilingMetadataRequest(filingId, payload) {
  const response = await apiClient.patch(`/filings/${filingId}`, payload);
  return response.data.data.filing;
}

export async function transitionFilingRequest(filingId, payload) {
  const response = await apiClient.post(`/filings/${filingId}/transition`, payload);
  return response.data.data;
}
