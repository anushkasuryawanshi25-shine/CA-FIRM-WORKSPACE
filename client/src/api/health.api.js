import { apiClient } from './client';

export async function fetchHealth() {
  const response = await apiClient.get('/health');
  return response.data.data;
}

export async function fetchReadiness() {
  try {
    const response = await apiClient.get('/health/ready');
    return {
      ok: true,
      ...response.data.data,
    };
  } catch (error) {
    if (error.payload?.data) {
      return {
        ok: false,
        ...error.payload.data,
      };
    }
    throw error;
  }
}
