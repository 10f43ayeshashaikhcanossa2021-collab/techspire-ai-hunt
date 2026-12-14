import { FirebaseOptions, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

interface AppletFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const rawAppletConfig = firebaseAppletConfig as AppletFirebaseConfig;

const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
const envStorageBucket = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined;
const envMessagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined;
const envAppId = import.meta.env.VITE_FIREBASE_APP_ID as string | undefined;
const envDatabaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined;

const hasEnvOverride = Boolean(envApiKey && envProjectId && envAppId);

const firebaseOptions: FirebaseOptions = {
  apiKey: (envApiKey && envApiKey.trim()) || rawAppletConfig.apiKey,
  authDomain: (envAuthDomain && envAuthDomain.trim()) || rawAppletConfig.authDomain,
  projectId: (envProjectId && envProjectId.trim()) || rawAppletConfig.projectId,
  storageBucket: (envStorageBucket && envStorageBucket.trim()) || rawAppletConfig.storageBucket,
  messagingSenderId:
    (envMessagingSenderId && envMessagingSenderId.trim()) || rawAppletConfig.messagingSenderId,
  appId: (envAppId && envAppId.trim()) || rawAppletConfig.appId,
};

const rawDatabaseId =
  (envDatabaseId && envDatabaseId.trim()) || rawAppletConfig.firestoreDatabaseId || '';

const isValidDatabaseId = (id: string): boolean =>
  id === '(default)' || /^[a-z][a-z0-9-]{2,62}$/.test(id);

const firestoreDatabaseId = isValidDatabaseId(rawDatabaseId)
  ? rawDatabaseId
  : rawAppletConfig.firestoreDatabaseId && isValidDatabaseId(rawAppletConfig.firestoreDatabaseId)
    ? rawAppletConfig.firestoreDatabaseId
    : '';

export const firebaseConfigStatus = {
  isConfigured: Boolean(firebaseOptions.apiKey && firebaseOptions.projectId && firebaseOptions.appId),
  projectId: firebaseOptions.projectId ?? '',
  authDomain: firebaseOptions.authDomain ?? '',
  firestoreDatabaseId: firestoreDatabaseId || '(default)',
  source: hasEnvOverride ? 'Environment Variables (VITE_FIREBASE_*)' : 'firebase-applet-config.json',
};

const matchingApp = getApps().find(
  (candidate) =>
    candidate.options.projectId === firebaseOptions.projectId &&
    candidate.options.appId === firebaseOptions.appId
);

const app = matchingApp
  ? matchingApp
  : getApps().some((candidate) => candidate.name === '[DEFAULT]')
    ? initializeApp(firebaseOptions, 'techspire-sales-hunter')
    : initializeApp(firebaseOptions);

export const db = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);

export const auth = getAuth(app);

async function testConnection(): Promise<void> {
  if (!firebaseConfigStatus.isConfigured) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export default app;
