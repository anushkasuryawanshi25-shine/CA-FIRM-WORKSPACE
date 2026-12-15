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

export async function validateActivationTokenRequest(token) {
  const response = await apiClient.get('/auth/activate/validate', {
    params: { token },
  });
  return response.data.data;
}

export async function activateAccountRequest(payload) {
  await ensureCsrfToken();
  const response = await apiClient.post('/auth/activate', payload);
  return response.data.data;
}

export async function forgotPasswordRequest(payload) {
  await ensureCsrfToken();
  const response = await apiClient.post('/auth/forgot-password', payload);
  return response.data.data;
}

export async function validateResetTokenRequest(token) {
  const response = await apiClient.get('/auth/reset-password/validate', {
    params: { token },
  });
  return response.data.data;
}

export async function resetPasswordRequest(payload) {
  await ensureCsrfToken();
  const response = await apiClient.post('/auth/reset-password', payload);
  return response.data.data;
}
