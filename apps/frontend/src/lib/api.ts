export class ApiError extends Error {
  statusCode: number;
  errors?: any[];
  code?: string;
  correlationId?: string;
  constructor(message: string, statusCode: number = 400, errors?: any[], code?: string, correlationId?: string) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.code = code;
    this.correlationId = correlationId;
  }
}

export function formatApiError(err: unknown, fallback: string = 'Request failed'): string {
  if (err instanceof ApiError) {
    if (Array.isArray(err.errors) && err.errors.length > 0) {
      const details = err.errors
        .map((item: any) => {
          const msg = item?.message || 'Invalid value';
          const field = item?.field ? String(item.field) : '';
          return field ? `${field}: ${msg}` : msg;
        })
        .filter(Boolean);
      if (details.length > 0) {
        return details.join(' • ');
      }
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

async function request<T>(endpoint: string, options: RequestInit = {}, unwrapData = true): Promise<T> {
  const url = endpoint.startsWith('http') ? endpoint : `/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const token = typeof window !== 'undefined' ? localStorage.getItem('fatani_auth_token') : null;

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = response.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const errorMsg = (typeof data === 'object' && data.message) || response.statusText || 'Request failed';
    const errorDetails = typeof data === 'object' ? data.errors : undefined;
    throw new ApiError(errorMsg, response.status, errorDetails, data && typeof data === 'object' ? data.code : undefined, data && typeof data === 'object' ? data.correlationId || response.headers.get('x-correlation-id') || undefined : response.headers.get('x-correlation-id') || undefined);
  }

  return (unwrapData && typeof data === 'object' && 'data' in data ? data.data : data) as T;
}

export const api = {
  get: <T>(endpoint: string, options?: RequestInit) => request<T>(endpoint, { method: 'GET', ...options }),
  getEnvelope: <T>(endpoint: string, options?: RequestInit) => request<T>(endpoint, { method: 'GET', ...options }, false),
  post: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, { method: 'POST', body: body ? JSON.stringify(body) : undefined, ...options }),
  put: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, { method: 'PUT', body: body ? JSON.stringify(body) : undefined, ...options }),
  patch: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined, ...options }),
  delete: <T>(endpoint: string, options?: RequestInit) => request<T>(endpoint, { method: 'DELETE', ...options }),
};
