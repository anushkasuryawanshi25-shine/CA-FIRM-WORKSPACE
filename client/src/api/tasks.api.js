import { apiClient } from './client';

export const taskKeys = {
  all: ['tasks'],
  list: (actorScope, params) => ['tasks', 'list', actorScope || 'ANON', params],
  filingList: (filingId, actorScope, params) => ['tasks', 'filing', filingId, actorScope || 'ANON', params],
  clientList: (clientId, actorScope, params) => ['tasks', 'client', clientId, actorScope || 'ANON', params],
  detail: (taskId, actorScope) => ['tasks', 'detail', taskId, actorScope || 'ANON'],
  history: (taskId, actorScope) => ['tasks', 'history', taskId, actorScope || 'ANON'],
};

export async function invalidateTaskQueries(queryClient, { taskId = null, filingId = null, clientId = null } = {}) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['tasks', 'list'] }),
    queryClient.invalidateQueries({ queryKey: ['tasks', 'filing'] }),
    queryClient.invalidateQueries({ queryKey: ['tasks', 'client'] }),
  ];

  if (filingId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['tasks', 'filing', filingId] }));
  }
  if (clientId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['tasks', 'client', clientId] }));
  }
  if (taskId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['tasks', 'detail', taskId] }));
    jobs.push(queryClient.invalidateQueries({ queryKey: ['tasks', 'history', taskId] }));
  }

  await Promise.all(jobs);
}

export async function fetchTasksRequest(params = {}, options = {}) {
  const response = await apiClient.get('/tasks', {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchFilingTasksRequest(filingId, params = {}, options = {}) {
  const response = await apiClient.get(`/filings/${filingId}/tasks`, {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchClientTasksRequest(clientId, params = {}, options = {}) {
  const response = await apiClient.get(`/clients/${clientId}/tasks`, {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchTaskByIdRequest(taskId, options = {}) {
  const response = await apiClient.get(`/tasks/${taskId}`, {
    signal: options.signal,
  });
  return response.data.data.task;
}

export async function fetchTaskHistoryRequest(taskId, options = {}) {
  const response = await apiClient.get(`/tasks/${taskId}/history`, {
    signal: options.signal,
  });
  return response.data.data;
}

export async function createTaskRequest(payload) {
  const response = await apiClient.post('/tasks', payload);
  return response.data.data.task;
}

export async function updateTaskMetadataRequest(taskId, payload) {
  const response = await apiClient.patch(`/tasks/${taskId}`, payload);
  return response.data.data.task;
}

export async function transitionTaskRequest(taskId, payload) {
  const response = await apiClient.post(`/tasks/${taskId}/transition`, payload);
  return response.data.data.task;
}
