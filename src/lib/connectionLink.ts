export interface ServerNetworkInterface {
  name: string;
  address: string;
  url: string;
  isVirtual: boolean;
  preferred: boolean;
}

export interface ServerNetworkInfoClient {
  port: number;
  hostname: string;
  recommendedUrl: string | null;
  interfaces: ServerNetworkInterface[];
}

export function isLoopbackOrPackagedUrl(rawUrl: string | null | undefined): boolean {
  const raw = (rawUrl || '').trim().toLowerCase();
  if (!raw || raw === 'null') return true;
  if (raw.startsWith('file://') || raw.startsWith('capacitor://')) return true;
  try {
    const parsed = new URL(raw.includes('://') ? raw : `http://${raw}`);
    const host = parsed.hostname;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '0.0.0.0'
    );
  } catch {
    return raw.includes('localhost') || raw.includes('127.0.0.1');
  }
}

export function normalizeServerBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return withProto.replace(/\/+$/, '');
  }
}

export function pickDefaultLinkBase(opts: {
  serverUrl: string;
  windowOrigin: string;
  recommendedUrl?: string | null;
}): string {
  const cleanServerUrl = opts.serverUrl.trim().replace(/\/+$/, '');
  if (cleanServerUrl && !isLoopbackOrPackagedUrl(cleanServerUrl)) {
    return cleanServerUrl;
  }

  const cleanOrigin = opts.windowOrigin.trim().replace(/\/+$/, '');
  if (
    cleanOrigin &&
    (cleanOrigin.startsWith('http://') || cleanOrigin.startsWith('https://')) &&
    !isLoopbackOrPackagedUrl(cleanOrigin)
  ) {
    return cleanOrigin;
  }

  if (opts.recommendedUrl && !isLoopbackOrPackagedUrl(opts.recommendedUrl)) {
    return opts.recommendedUrl.trim().replace(/\/+$/, '');
  }

  if (cleanServerUrl && (cleanServerUrl.startsWith('http://') || cleanServerUrl.startsWith('https://'))) {
    return cleanServerUrl;
  }

  if (cleanOrigin.startsWith('http://') || cleanOrigin.startsWith('https://')) {
    return cleanOrigin;
  }

  return 'http://localhost:3000';
}

export function buildMultiUserConnectionUrl(baseUrl: string, token: string): string {
  if (!token) return '';
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) return '';
  const encodedToken = encodeURIComponent(token);
  const encodedServer = encodeURIComponent(cleanBase);
  return `${cleanBase}/connect?token=${encodedToken}&server=${encodedServer}`;
}

export function parsePastedConnectionInput(rawInput: string): {
  baseUrl: string;
  token: string | null;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { baseUrl: '', token: null };

  const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  try {
    const parsed = new URL(withProto);
    let searchParams = parsed.searchParams;

    // Also inspect hash query params (e.g. #/connect?token=...&server=...)
    if (parsed.hash && parsed.hash.includes('?')) {
      const hashQuery = parsed.hash.slice(parsed.hash.indexOf('?') + 1);
      const hashParams = new URLSearchParams(hashQuery);
      if (!searchParams.get('token') && hashParams.get('token')) {
        searchParams = hashParams;
      } else if (!searchParams.get('server') && hashParams.get('server')) {
        searchParams = hashParams;
      }
    }

    const token = searchParams.get('token')?.trim() || null;
    const serverParam = searchParams.get('server')?.trim() || '';

    if (serverParam && !isLoopbackOrPackagedUrl(serverParam)) {
      return { baseUrl: normalizeServerBaseUrl(serverParam), token };
    }

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { baseUrl: parsed.origin.replace(/\/+$/, ''), token };
    }

    if (serverParam) {
      return { baseUrl: normalizeServerBaseUrl(serverParam), token };
    }
  } catch {
    // fallback below
  }

  return { baseUrl: normalizeServerBaseUrl(trimmed), token: null };
}
