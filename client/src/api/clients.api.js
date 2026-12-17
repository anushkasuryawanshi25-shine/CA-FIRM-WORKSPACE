import { apiClient } from './client';

export async function fetchClientsRequest(params = {}, options = {}) {
  const response = await apiClient.get('/clients', { params, signal: options.signal });
  return response.data.data;
}

export async function fetchClientDetailsRequest(clientId) {
  const response = await apiClient.get(`/clients/${clientId}`);
  return response.data.data.client;
}

export async function createClientRequest(payload) {
  const response = await apiClient.post('/clients', payload);
  return response.data.data.client;
}

export async function updateClientRequest(clientId, payload) {
  const response = await apiClient.patch(`/clients/${clientId}`, payload);
  return response.data.data.client;
}

export async function updateClientStatusRequest(clientId, payload) {
  const response = await apiClient.patch(`/clients/${clientId}/status`, payload);
  return response.data.data.client;
}

export async function fetchEligiblePortalUsersRequest(clientId) {
  const response = await apiClient.get(`/clients/${clientId}/eligible-users`);
  return response.data.data.users;
}

export async function linkClientPortalUserRequest(clientId, payload) {
  const response = await apiClient.post(`/clients/${clientId}/users`, payload);
  return response.data.data.clientUser;
}

export async function updateClientPortalUserRequest(clientId, clientUserId, payload) {
  const response = await apiClient.patch(`/clients/${clientId}/users/${clientUserId}`, payload);
  return response.data.data.clientUser;
}

export async function unlinkClientPortalUserRequest(clientId, clientUserId) {
  const response = await apiClient.delete(`/clients/${clientId}/users/${clientUserId}`);
  return response.data.data;
}

export async function fetchClientAssignmentsRequest(clientId, params = {}, options = {}) {
  const response = await apiClient.get(`/clients/${clientId}/assignments`, {
    params,
    signal: options.signal,
  });
  return response.data.data.assignments;
}

export async function assignStaffToClientRequest(clientId, payload) {
  const response = await apiClient.post(`/clients/${clientId}/assignments`, payload);
  return response.data.data.assignment;
}

export async function updateClientAssignmentRequest(clientId, assignmentId, payload) {
  const response = await apiClient.patch(`/clients/${clientId}/assignments/${assignmentId}`, payload);
  return response.data.data.assignment;
}

export async function removeClientAssignmentRequest(clientId, assignmentId) {
  const response = await apiClient.delete(`/clients/${clientId}/assignments/${assignmentId}`);
  return response.data.data;
}
