import { apiClient } from './client';

export async function fetchUsersRequest(params, options = {}) {
  const response = await apiClient.get('/users', { params, signal: options.signal });
  return {
    users: response.data.data.users,
    meta: response.data.meta,
  };
}

export async function fetchUserDetailsRequest(userId) {
  const response = await apiClient.get(`/users/${userId}`);
  return response.data.data.user;
}

export async function createUserRequest(payload) {
  const response = await apiClient.post('/users', payload);
  return response.data.data;
}

export async function updateUserRequest(userId, payload) {
  const response = await apiClient.patch(`/users/${userId}`, payload);
  return response.data.data;
}

export async function updateUserStatusRequest(userId, payload) {
  const response = await apiClient.patch(`/users/${userId}/status`, payload);
  return response.data.data;
}

export async function resendActivationRequest(userId) {
  const response = await apiClient.post(`/users/${userId}/resend-activation`, {});
  return response.data.data;
}

export async function fetchDevOutboxRequest() {
  const response = await apiClient.get('/dev/outbox');
  return response.data.data;
}

export async function clearDevOutboxRequest() {
  const response = await apiClient.delete('/dev/outbox');
  return response.data.data;
}
