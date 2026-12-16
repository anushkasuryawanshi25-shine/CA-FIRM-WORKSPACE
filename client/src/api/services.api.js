import { apiClient } from './client';

export async function fetchServicesRequest(params = {}, options = {}) {
  const response = await apiClient.get('/services', { params, signal: options.signal });
  return response.data.data;
}

export async function fetchServiceByIdRequest(serviceId, options = {}) {
  const response = await apiClient.get(`/services/${serviceId}`, { signal: options.signal });
  return response.data.data.service;
}

export async function createServiceRequest(payload) {
  const response = await apiClient.post('/services', payload);
  return response.data.data.service;
}

export async function updateServiceRequest(serviceId, payload) {
  const response = await apiClient.patch(`/services/${serviceId}`, payload);
  return response.data.data.service;
}
