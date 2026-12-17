import firebaseAppletConfig from '../../../firebase-applet-config.json';

export interface FirebaseAppConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

function isValidDatabaseId(dbId?: string | null): boolean {
  if (!dbId) return false;
  const trimmed = dbId.trim();
  if (trimmed.startsWith('http') || trimmed.includes('/') || trimmed.includes('.js')) {
    return false;
  }
  return trimmed.length > 0;
}

const envDbId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID?.trim();
const envProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();

const resolvedDatabaseId = isValidDatabaseId(envDbId)
  ? (envDbId as string)
  : isValidDatabaseId(firebaseAppletConfig.firestoreDatabaseId)
  ? firebaseAppletConfig.firestoreDatabaseId.trim()
  : 'ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d';

export const firebaseConfig: FirebaseAppConfig = {
  projectId:
    envProjectId || firebaseAppletConfig.projectId || 'ambient-gift-p07pf',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || firebaseAppletConfig.appId || '',
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || firebaseAppletConfig.apiKey || '',
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain || '',
  firestoreDatabaseId: resolvedDatabaseId,
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    firebaseAppletConfig.storageBucket ||
    '',
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
    firebaseAppletConfig.messagingSenderId ||
    '',
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.projectId &&
      firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.firestoreDatabaseId
  );
}
