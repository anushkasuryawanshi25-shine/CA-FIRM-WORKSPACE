import { apiClient } from './client';

export async function fetchServicesRequest(params = {}, options = {}) {
  const response = await apiClient.get('/services', { params, signal: options.signal });
  return response.data.data;
}

/**
 * Fetches all pages of active firm services so selectors never truncate past 100 records.
 */
export async function fetchAllActiveServicesRequest(options = {}) {
  const all = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data = await fetchServicesRequest(
      { isActive: 'true', page, limit: 100, sortBy: 'code', sortOrder: 'asc' },
      options
    );
    all.push(...(data.services || []));
    totalPages = data.pagination?.totalPages || 1;
    page += 1;
  } while (page <= totalPages && !options.signal?.aborted);
  return { services: all };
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
