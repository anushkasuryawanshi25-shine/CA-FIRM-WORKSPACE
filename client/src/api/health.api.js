import { apiClient } from './client';

export async function fetchAdminDiagnostics() {
  const response = await apiClient.get('/system/diagnostics');
  return response.data.data;
}
