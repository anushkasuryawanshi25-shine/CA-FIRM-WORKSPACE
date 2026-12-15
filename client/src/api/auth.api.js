import { apiClient, ensureCsrfToken } from './client';

export async function initializeCsrf() {
  return ensureCsrfToken();
}

export async function loginRequest(credentials) {
  await ensureCsrfToken();
  const response = await apiClient.post('/auth/login', credentials);
  return response.data.data;
}

export async function logoutRequest() {
  const response = await apiClient.post('/auth/logout', {});
  return response.data.data;
}

export async function logoutAllRequest() {
  const response = await apiClient.post('/auth/logout-all', {});
  return response.data.data;
}

export async function getCurrentUserRequest() {
  const response = await apiClient.get('/auth/me');
  return response.data.data;
}

export async function changePasswordRequest(payload) {
  const response = await apiClient.post('/auth/change-password', payload);
  return response.data.data;
}
