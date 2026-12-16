'use client';

import { getFirebaseAuth } from '@/lib/firebase/client';

export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const auth = getFirebaseAuth();
  const headers = new Headers(init.headers);

  if (auth) {
    await auth.authStateReady();
    const currentUser = auth.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }
  }

  const response = await fetch(input, {
    ...init,
    headers,
  });

  if (response.status === 401 && auth?.currentUser && !init.signal?.aborted) {
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      if (freshToken && freshToken !== headers.get('Authorization')?.replace(/^Bearer\s+/i, '')) {
        const retryHeaders = new Headers(init.headers);
        retryHeaders.set('Authorization', `Bearer ${freshToken}`);
        return fetch(input, {
          ...init,
          headers: retryHeaders,
        });
      }
    } catch {
      // Return original 401 response if forced token refresh fails
    }
  }

  return response;
}

export async function readApiJson<T = Record<string, unknown>>(
  res: Response
): Promise<{ data: T | null; errorMessage: string | null }> {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    return {
      data: null,
      errorMessage: `Unable to read server response (HTTP ${res.status}).`,
    };
  }

  if (!raw.trim()) {
    return {
      data: null,
      errorMessage: res.ok
        ? null
        : `Server returned an empty error response (HTTP ${res.status}).`,
    };
  }

  try {
    const parsed = JSON.parse(raw) as T & { error?: unknown; message?: unknown };
    if (!res.ok) {
      const errMsg =
        typeof parsed?.error === 'string'
          ? parsed.error
          : typeof parsed?.message === 'string'
          ? parsed.message
          : `Request failed with HTTP ${res.status}.`;
      return { data: parsed, errorMessage: errMsg };
    }
    return { data: parsed, errorMessage: null };
  } catch {
    return {
      data: null,
      errorMessage: res.ok
        ? 'Server returned a non-JSON response.'
        : `Request failed with HTTP ${res.status}.`,
    };
  }
}
