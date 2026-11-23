import {
  ApiClientError,
  type ApiEnvelope,
  type ApiErrorPayload,
  type AuthTokensResponse,
} from './types';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'CoachingOS';

/**
 * Access token is held strictly in memory (never localStorage or sessionStorage).
 * The rotating refresh token lives in an HttpOnly cookie managed by the backend.
 */
let memoryAccessToken: string | null = null;
let inflightRefresh: Promise<AuthTokensResponse | null> | null = null;

type SessionTerminalReason = 'SESSION_EXPIRED' | 'SESSION_REPLACED';
type SessionTerminalListener = (reason: SessionTerminalReason) => void;
let onSessionTerminal: SessionTerminalListener | null = null;

export function setSessionTerminalListener(fn: SessionTerminalListener | null): void {
  onSessionTerminal = fn;
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  memoryAccessToken = token;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toApiError(status: number, body: unknown): ApiClientError {
  if (body && typeof body === 'object' && 'code' in body && 'message' in body) {
    const err = body as ApiErrorPayload;
    return new ApiClientError(status, String(err.code), String(err.message), err.details ?? []);
  }
  return new ApiClientError(status, 'INTERNAL', 'Something went wrong. Please try again.');
}

/** Single-flight refresh: concurrent 401s share one POST /api/v1/auth/refresh call. */
export async function refreshAccessToken(): Promise<AuthTokensResponse | null> {
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: {
          [CSRF_HEADER]: CSRF_HEADER_VALUE,
          Accept: 'application/json',
        },
      });
      const body = await parseJsonSafe(res);
      if (!res.ok) {
        memoryAccessToken = null;
        const err = toApiError(res.status, body);
        if (err.code === 'SESSION_REPLACED') {
          onSessionTerminal?.('SESSION_REPLACED');
        }
        return null;
      }
      const env = body as ApiEnvelope<AuthTokensResponse>;
      memoryAccessToken = env.data.accessToken;
      return env.data;
    } catch {
      memoryAccessToken = null;
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  skipAuthRefresh?: boolean;
}

export async function apiRequest<T>(
  path: string,
  opts: RequestOptions = {},
): Promise<{ data: T; meta: Record<string, unknown>; message: string }> {
  const isFormData = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const doFetch = async (token: string | null) => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [CSRF_HEADER]: CSRF_HEADER_VALUE,
    };
    if (opts.body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`/api/v1${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers,
      body:
        opts.body !== undefined
          ? isFormData
            ? (opts.body as FormData)
            : JSON.stringify(opts.body)
          : undefined,
    });
  };

  let res = await doFetch(memoryAccessToken);
  let parsed = await parseJsonSafe(res);

  if (res.status === 401 && !opts.skipAuthRefresh && path !== '/auth/login' && path !== '/auth/refresh') {
    const firstErr = toApiError(res.status, parsed);
    if (firstErr.code === 'SESSION_REPLACED') {
      memoryAccessToken = null;
      onSessionTerminal?.('SESSION_REPLACED');
      throw firstErr;
    }

    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await doFetch(refreshed.accessToken);
      parsed = await parseJsonSafe(res);
    } else {
      memoryAccessToken = null;
      onSessionTerminal?.('SESSION_EXPIRED');
      throw firstErr;
    }
  }

  if (!res.ok) {
    const err = toApiError(res.status, parsed);
    if (err.code === 'SESSION_REPLACED') {
      memoryAccessToken = null;
      onSessionTerminal?.('SESSION_REPLACED');
    } else if (err.code === 'SESSION_EXPIRED') {
      memoryAccessToken = null;
      onSessionTerminal?.('SESSION_EXPIRED');
    }
    throw err;
  }

  const envelope = parsed as ApiEnvelope<T>;
  return {
    data: envelope.data,
    meta: envelope.meta ?? {},
    message: envelope.message ?? 'OK',
  };
}
