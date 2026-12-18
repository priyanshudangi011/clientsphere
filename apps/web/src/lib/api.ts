'use client';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
  if (typeof window !== 'undefined') {
    if (token) window.sessionStorage.setItem('cs_access_token', token);
    else window.sessionStorage.removeItem('cs_access_token');
  }
}

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window !== 'undefined') {
    inMemoryAccessToken = window.sessionStorage.getItem('cs_access_token');
  }
  return inMemoryAccessToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const token = getAccessToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-ClientSphere-CSRF', '1');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !options.skipAuthRefresh && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ClientSphere-CSRF': '1' },
      credentials: 'include',
    });
    if (refreshRes.ok) {
      const refreshed = await refreshRes.json();
      if (refreshed?.data?.accessToken) {
        setAccessToken(refreshed.data.accessToken);
        return apiFetch<T>(path, { ...options, skipAuthRefresh: true });
      }
    }
    setAccessToken(null);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      json?.error?.code || 'INTERNAL_ERROR',
      json?.error?.message || `Request failed with status ${res.status}`,
      json?.error?.details
    );
  }
  return json.data as T;
}
