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

  return fetch(input, {
    ...init,
    headers,
  });
}
