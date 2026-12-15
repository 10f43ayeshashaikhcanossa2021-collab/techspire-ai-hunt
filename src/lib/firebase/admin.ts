import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { firebaseConfig } from '@/lib/firebase/config';

let cachedAdminApp: App | null = null;

function getAdminApp(): App {
  if (!cachedAdminApp) {
    cachedAdminApp =
      getApps().length > 0
        ? getApp()
        : initializeApp({ projectId: firebaseConfig.projectId });
  }
  return cachedAdminApp;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<DecodedIdToken> {
  const app = getAdminApp();
  return getAuth(app).verifyIdToken(idToken);
}
