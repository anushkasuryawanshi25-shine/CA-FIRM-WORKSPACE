import { apiClient } from './client';

export async function fetchClientEnrollmentsRequest(clientId, params = {}, options = {}) {
  const response = await apiClient.get(`/clients/${clientId}/services`, {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function createClientEnrollmentRequest(clientId, payload) {
  const response = await apiClient.post(`/clients/${clientId}/services`, payload);
  return response.data.data.enrollment;
}

export async function fetchGlobalEnrollmentsRequest(params = {}, options = {}) {
  const response = await apiClient.get('/client-services', {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchServiceEnrollmentsRequest(serviceId, params = {}, options = {}) {
  const response = await apiClient.get(`/services/${serviceId}/enrollments`, {
    params,
    signal: options.signal,
  });
  return response.data.data;
}

export async function fetchEnrollmentByIdRequest(enrollmentId, options = {}) {
  const response = await apiClient.get(`/client-services/${enrollmentId}`, {
    signal: options.signal,
  });
  return response.data.data.enrollment;
}

export async function updateClientServiceRequest(enrollmentId, payload) {
  const response = await apiClient.patch(`/client-services/${enrollmentId}`, payload);
  return response.data.data.enrollment;
}

export async function updateClientServiceStatusRequest(enrollmentId, payload) {
  const response = await apiClient.patch(`/client-services/${enrollmentId}/status`, payload);
  return response.data.data.enrollment;
}
