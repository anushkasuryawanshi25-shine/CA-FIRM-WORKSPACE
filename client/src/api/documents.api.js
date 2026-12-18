import { apiClient } from './client';

export const documentKeys = {
  all: ['documents'],
  summary: (actorScope) => ['documents', 'summary', actorScope],
  list: (actorScope, params) => ['documents', 'list', actorScope, params],
  clientList: (clientId, actorScope, params) => ['documents', 'client', clientId, actorScope, params],
  filingList: (filingId, actorScope, params) => ['documents', 'filing', filingId, actorScope, params],
  detail: (documentId, actorScope) => ['documents', 'detail', documentId, actorScope],
};

export async function invalidateDocumentQueries(
  queryClient,
  { documentId = null, clientId = null, filingId = null } = {}
) {
  const jobs = [
    queryClient.invalidateQueries({ queryKey: ['documents', 'summary'] }),
    queryClient.invalidateQueries({ queryKey: ['documents', 'list'] }),
    queryClient.invalidateQueries({ queryKey: ['documents', 'client'] }),
    queryClient.invalidateQueries({ queryKey: ['documents', 'filing'] }),
  ];

  if (clientId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['documents', 'client', clientId] }));
  }
  if (filingId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['documents', 'filing', filingId] }));
  }
  if (documentId) {
    jobs.push(queryClient.invalidateQueries({ queryKey: ['documents', 'detail', documentId] }));
  }

  await Promise.all(jobs);
}

export async function fetchDocumentsSummaryRequest({ signal } = {}) {
  const response = await apiClient.get('/documents/summary', { signal });
  return response.data.data.summary;
}

export async function fetchDocumentsRequest(params = {}, { signal } = {}) {
  const response = await apiClient.get('/documents', { params, signal });
  return response.data.data;
}

export async function fetchClientDocumentsRequest(clientId, params = {}, { signal } = {}) {
  const response = await apiClient.get(`/clients/${clientId}/documents`, { params, signal });
  return response.data.data;
}

export async function fetchFilingDocumentsRequest(filingId, params = {}, { signal } = {}) {
  const response = await apiClient.get(`/filings/${filingId}/documents`, { params, signal });
  return response.data.data;
}

export async function fetchDocumentByIdRequest(documentId, { signal } = {}) {
  const response = await apiClient.get(`/documents/${documentId}`, { signal });
  return response.data.data.document;
}

export async function uploadRequestItemDocumentRequest(itemId, formData, { onUploadProgress } = {}) {
  const response = await apiClient.post(`/request-items/${itemId}/upload`, formData, {
    timeout: 60000,
    _skipMultipartAutoRetry: true,
    onUploadProgress,
  });
  return response.data.data;
}

export async function reviewRequestItemDocumentRequest(itemId, payload) {
  const response = await apiClient.post(`/request-items/${itemId}/review`, payload);
  return response.data.data;
}

export async function createStandaloneDocumentRequest(formData, { onUploadProgress } = {}) {
  const response = await apiClient.post('/documents', formData, {
    timeout: 60000,
    _skipMultipartAutoRetry: true,
    onUploadProgress,
  });
  return response.data.data;
}

export async function uploadStandaloneDocumentVersionRequest(
  documentId,
  formData,
  { onUploadProgress } = {}
) {
  const response = await apiClient.post(`/documents/${documentId}/versions`, formData, {
    timeout: 60000,
    _skipMultipartAutoRetry: true,
    onUploadProgress,
  });
  return response.data.data;
}

function parseFileNameFromContentDisposition(headerValue, fallbackName = 'document') {
  if (!headerValue) return fallbackName;
  const utf8Match = headerValue.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // Fallback to ascii filename
    }
  }
  const asciiMatch = headerValue.match(/filename="([^"]+)"/i) || headerValue.match(/filename=([^;]+)/i);
  if (asciiMatch && asciiMatch[1]) {
    return asciiMatch[1].trim();
  }
  return fallbackName;
}

async function normalizeBlobDownloadError(error) {
  const maybeBlob = error?.payload;
  if (typeof Blob !== 'undefined' && maybeBlob instanceof Blob) {
    try {
      const text = await maybeBlob.text();
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) {
        const nextErr = new Error(parsed.error.message);
        nextErr.code = parsed.error.code || error.code;
        nextErr.status = error.status;
        return nextErr;
      }
    } catch {
      // Ignore parse error; return normalized message
    }
  }
  return error;
}

export async function downloadAuthorizedDocumentRequest(
  documentId,
  { versionId = null, fallbackFileName = 'document' } = {}
) {
  const url = versionId
    ? `/documents/${documentId}/versions/${versionId}/download`
    : `/documents/${documentId}/download`;

  try {
    const response = await apiClient.get(url, {
      responseType: 'blob',
      timeout: 60000,
    });

    const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
    if (contentType.includes('application/json') && response.data instanceof Blob) {
      const text = await response.data.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      throw new Error(parsed?.error?.message || 'Document download returned an invalid JSON error response');
    }

    const fileName = parseFileNameFromContentDisposition(
      response.headers?.['content-disposition'],
      fallbackFileName
    );
    const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
    const objectUrl = URL.createObjectURL(blob);

    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    return { fileName, size: blob.size };
  } catch (err) {
    throw await normalizeBlobDownloadError(err);
  }
}
