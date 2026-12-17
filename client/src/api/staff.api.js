import { apiClient } from './client';

export async function fetchStaffListRequest(params = {}, options = {}) {
  const response = await apiClient.get('/staff', { params, signal: options.signal });
  return response.data.data;
}

export async function fetchStaffDetailsRequest(staffProfileId) {
  const response = await apiClient.get(`/staff/${staffProfileId}`);
  return response.data.data.staff;
}

export async function updateStaffProfileRequest(staffProfileId, payload) {
  const response = await apiClient.patch(`/staff/${staffProfileId}`, payload);
  return response.data.data.staff;
}
