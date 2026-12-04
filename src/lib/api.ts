import { useAppStore } from '../stores/useAppStore.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function resolveApiUrl(path: string, overrideBaseUrl?: string): string {
  const configured = (overrideBaseUrl !== undefined ? overrideBaseUrl : useAppStore.getState().serverUrl)
    .trim()
    .replace(/\/+$/, '');
  const fallbackBase =
    !configured && typeof window !== 'undefined' && window.location.protocol === 'file:'
      ? 'http://localhost:3000'
      : configured;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return fallbackBase ? `${fallbackBase}${normalizedPath}` : normalizedPath;
}

async function tryRefreshToken(): Promise<string | null> {
  const { refreshToken, setAccessToken, updateUser, clearSession } = useAppStore.getState();
  if (!refreshToken) return null;

  try {
    const res = await fetch(resolveApiUrl('/api/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      clearSession();
      return null;
    }
    const data = await res.json();
    if (data.accessToken) {
      setAccessToken(data.accessToken);
      if (data.user) updateUser(data.user);
      return data.accessToken as string;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { baseUrl?: string; skipAuth?: boolean } = {}
): Promise<T> {
  const { baseUrl, skipAuth, headers, ...rest } = options;
  const state = useAppStore.getState();
  const reqHeaders = new Headers(headers);

  if (!reqHeaders.has('Content-Type') && rest.body && typeof rest.body === 'string') {
    reqHeaders.set('Content-Type', 'application/json');
  }

  if (!skipAuth && state.accessToken) {
    reqHeaders.set('Authorization', `Bearer ${state.accessToken}`);
  }

  const url = resolveApiUrl(path, baseUrl);
  let res = await fetch(url, { ...rest, headers: reqHeaders });

  if (res.status === 401 && !skipAuth && state.refreshToken) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      reqHeaders.set('Authorization', `Bearer ${newAccess}`);
      res = await fetch(url, { ...rest, headers: reqHeaders });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Permintaan gagal (kode ${res.status}).`;
    throw new ApiError(message, res.status);
  }

  return data as T;
}
