import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

function getCookie(name) {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let csrfPromise = null;
let refreshPromise = null;
let sessionExpiredHandler = null;

export function registerSessionExpiredHandler(handler) {
  sessionExpiredHandler = handler;
}

export async function ensureCsrfToken() {
  const existing = getCookie('ca_csrf_token');
  if (existing) {
    return existing;
  }

  if (!csrfPromise) {
    csrfPromise = apiClient
      .get('/auth/csrf-token')
      .then((res) => getCookie('ca_csrf_token') || res.data?.data?.csrfToken || null)
      .finally(() => {
        csrfPromise = null;
      });
  }

  return csrfPromise;
}

async function performSingleFlightRefresh() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const csrfToken = await ensureCsrfToken();
      await apiClient.post(
        '/auth/refresh',
        {},
        {
          _skipAuthRefresh: true,
          headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {},
        }
      );
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

apiClient.interceptors.request.use(async (config) => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method)) {
    let csrfToken = getCookie('ca_csrf_token');
    if (!csrfToken && !config.url?.includes('/auth/csrf-token')) {
      csrfToken = await ensureCsrfToken();
    }
    if (csrfToken) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }
  return config;
});

function normalizeApiError(error) {
  const apiError = error?.response?.data?.error;
  const normalized = new Error(apiError?.message || error.message || 'Network request failed');
  normalized.code = apiError?.code || 'NETWORK_ERROR';
  normalized.status = error?.response?.status || 0;
  normalized.details = apiError?.details || null;
  normalized.payload = error?.response?.data || null;
  return normalized;
}

const NO_REFRESH_PATHS = [
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/activate',
  '/auth/forgot-password',
  '/auth/reset-password',
];

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;
    const url = originalRequest?.url || '';

    const shouldSkipRefresh =
      !originalRequest ||
      originalRequest._retry ||
      originalRequest._skipAuthRefresh ||
      status !== 401 ||
      NO_REFRESH_PATHS.some((path) => url.includes(path));

    if (!shouldSkipRefresh) {
      originalRequest._retry = true;
      try {
        await performSingleFlightRefresh();
        return apiClient(originalRequest);
      } catch (refreshError) {
        if (typeof sessionExpiredHandler === 'function' && !url.includes('/auth/me')) {
          sessionExpiredHandler();
        }
        return Promise.reject(normalizeApiError(refreshError));
      }
    }

    return Promise.reject(normalizeApiError(error));
  }
);
