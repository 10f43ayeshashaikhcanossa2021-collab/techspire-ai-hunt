import { cert, getApp, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { firebaseConfig } from '@/lib/firebase/config';

const ADMIN_APP_NAME = 'techspire-auth-admin';

export interface ServiceAccountParseResult {
  configured: boolean;
  valid: boolean;
  serviceAccount: (ServiceAccount & { project_id?: string; client_email?: string; private_key?: string }) | null;
  reason?: string;
}

export function parseServiceAccountKey(raw?: string | null): ServiceAccountParseResult {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return {
      configured: false,
      valid: false,
      serviceAccount: null,
      reason: 'FIREBASE_SERVICE_ACCOUNT_KEY is not set.',
    };
  }

  let candidate = trimmed;
  if (
    (candidate.startsWith("'") && candidate.endsWith("'")) ||
    (candidate.startsWith('"') && candidate.endsWith('"'))
  ) {
    candidate = candidate.slice(1, -1).trim();
  }

  if (!candidate.startsWith('{')) {
    try {
      const decoded = Buffer.from(candidate, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        candidate = decoded;
      }
    } catch {
      // Ignore base64 decode errors and let JSON parser report clearly
    }
  }

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const rawPrivateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
    const privateKey = rawPrivateKey.replace(/\\n/g, '\n').trim();

    if (!clientEmail || !privateKey) {
      return {
        configured: true,
        valid: false,
        serviceAccount: null,
        reason: 'FIREBASE_SERVICE_ACCOUNT_KEY is missing client_email or private_key.',
      };
    }

    if (projectId && projectId !== firebaseConfig.projectId) {
      return {
        configured: true,
        valid: false,
        serviceAccount: null,
        reason: `FIREBASE_SERVICE_ACCOUNT_KEY project_id ("${projectId}") does not match Firebase project "${firebaseConfig.projectId}".`,
      };
    }

    return {
      configured: true,
      valid: true,
      serviceAccount: {
        ...parsed,
        projectId: projectId || firebaseConfig.projectId,
        clientEmail,
        privateKey,
        project_id: projectId || firebaseConfig.projectId,
        client_email: clientEmail,
        private_key: privateKey,
      },
    };
  } catch (err) {
    return {
      configured: true,
      valid: false,
      serviceAccount: null,
      reason: err instanceof Error ? `Invalid FIREBASE_SERVICE_ACCOUNT_KEY JSON: ${err.message}` : 'Invalid FIREBASE_SERVICE_ACCOUNT_KEY JSON.',
    };
  }
}

export function getFirebaseAdminCredentialStatus(): {
  configured: boolean;
  valid: boolean;
  reason?: string;
} {
  const { configured, valid, reason } = parseServiceAccountKey(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY
  );
  return { configured, valid, reason };
}

let loggedCredentialWarning = false;

function getAdminApp(): { app: App; hasCredentials: boolean } {
  const credStatus = parseServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  const existing = getApps().find((app) => app.name === ADMIN_APP_NAME);
  if (existing) {
    return { app: existing, hasCredentials: credStatus.valid };
  }

  if (credStatus.valid && credStatus.serviceAccount) {
    return {
      app: initializeApp(
        {
          credential: cert(credStatus.serviceAccount),
          projectId: firebaseConfig.projectId,
        },
        ADMIN_APP_NAME
      ),
      hasCredentials: true,
    };
  }

  if (credStatus.configured && credStatus.reason && !loggedCredentialWarning) {
    loggedCredentialWarning = true;
    console.warn(`[firebase-admin] ${credStatus.reason}`);
  }

  if (getApps().length > 0) {
    const defaultApp = getApp();
    if (defaultApp.options.projectId === firebaseConfig.projectId) {
      return { app: defaultApp, hasCredentials: false };
    }
  }

  return {
    app: initializeApp({ projectId: firebaseConfig.projectId }, ADMIN_APP_NAME),
    hasCredentials: false,
  };
}

let cachedAdminFirestore: Firestore | null | undefined;

export function getAdminFirestore(): Firestore | null {
  if (cachedAdminFirestore !== undefined) {
    return cachedAdminFirestore;
  }

  const { app, hasCredentials } = getAdminApp();
  if (!hasCredentials) {
    return null;
  }

  cachedAdminFirestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  return cachedAdminFirestore;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<DecodedIdToken> {
  const { app } = getAdminApp();
  return getAuth(app).verifyIdToken(idToken);
}
