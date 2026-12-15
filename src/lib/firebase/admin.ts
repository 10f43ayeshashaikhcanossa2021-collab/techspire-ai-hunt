import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { firebaseConfig } from '@/lib/firebase/config';

const ADMIN_APP_NAME = 'techspire-auth-admin';

function getAdminApp(): App {
  const existing = getApps().find((app) => app.name === ADMIN_APP_NAME);
  if (existing) {
    return existing;
  }

  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount);
      return initializeApp(
        {
          credential: cert(parsed),
          projectId: firebaseConfig.projectId,
        },
        ADMIN_APP_NAME
      );
    } catch (err) {
      console.warn('[firebase-admin] Invalid FIREBASE_SERVICE_ACCOUNT_KEY JSON; falling back to projectId-only init:', err instanceof Error ? err.message : 'parse error');
    }
  }

  if (getApps().length > 0) {
    const defaultApp = getApp();
    if (defaultApp.options.projectId === firebaseConfig.projectId) {
      return defaultApp;
    }
  }

  return initializeApp({ projectId: firebaseConfig.projectId }, ADMIN_APP_NAME);
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<DecodedIdToken> {
  const app = getAdminApp();
  return getAuth(app).verifyIdToken(idToken);
}
