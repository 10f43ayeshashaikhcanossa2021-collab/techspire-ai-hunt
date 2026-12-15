'use client';

import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { firebaseConfig, isFirebaseConfigured } from '@/lib/firebase/config';
import type { Organisation, Profile } from '@/types/domain';

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isFirebaseClientConfigured(): boolean {
  return isFirebaseConfigured();
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedDb) {
    try {
      cachedDb = initializeFirestore(
        app,
        { experimentalAutoDetectLongPolling: true },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
  return cachedDb;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export async function testFirestoreConnection(): Promise<void> {
  return;
}

function toIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function ensureUserWorkspace(
  user: User,
  options?: { displayName?: string; organisationName?: string }
): Promise<{ profile: Profile | null; organisation: Organisation | null }> {
  const db = getFirebaseDb();
  if (!db || !user.emailVerified) return { profile: null, organisation: null };

  const orgId = `org_${user.uid}`;
  const profileRef = doc(db, 'profiles', user.uid);
  const nowIso = new Date().toISOString();

  const fallbackDisplayName = (
    options?.displayName ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'Founder'
  )
    .trim()
    .slice(0, 120);

  let pendingOrgName: string | undefined;
  if (typeof window !== 'undefined') {
    try {
      pendingOrgName =
        window.localStorage.getItem(`techspire_pending_org_name:${user.uid}`) || undefined;
    } catch {
      pendingOrgName = undefined;
    }
  }

  const fallbackOrgName = (
    options?.organisationName ||
    pendingOrgName ||
    `${fallbackDisplayName} Workspace`
  )
    .trim()
    .slice(0, 120);

  const fallbackResult = {
    profile: {
      id: user.uid,
      organisation_id: orgId,
      display_name: fallbackDisplayName,
      role: 'owner' as const,
      created_at: nowIso,
      updated_at: nowIso,
    },
    organisation: {
      id: orgId,
      name: fallbackOrgName.length >= 2 ? fallbackOrgName : 'TechSpire Workspace',
      created_at: nowIso,
    },
  };

  try {
    const existingProfileSnap = await getDoc(profileRef);
    if (existingProfileSnap.exists()) {
      const pData = existingProfileSnap.data();
      const orgSnap = await getDoc(doc(db, 'organisations', pData.organisation_id as string));
      const orgData = orgSnap.exists() ? orgSnap.data() : null;

      return {
        profile: {
          id: pData.id as string,
          organisation_id: pData.organisation_id as string,
          display_name: pData.display_name as string,
          role: pData.role as Profile['role'],
          created_at: toIso(pData.created_at),
          updated_at: toIso(pData.updated_at),
        },
        organisation: orgData
          ? {
              id: orgData.id as string,
              name: orgData.name as string,
              created_at: toIso(orgData.created_at),
            }
          : fallbackResult.organisation,
      };
    }

    const email = (user.email || `${user.uid}@users.local`).slice(0, 254);

    const batch = writeBatch(db);
    const orgRef = doc(db, 'organisations', orgId);
    const membershipRef = doc(db, 'memberships', `${orgId}_${user.uid}`);
    const userRef = doc(db, 'users', user.uid);

    batch.set(orgRef, {
      id: orgId,
      name: fallbackResult.organisation.name,
      owner_id: user.uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    batch.set(membershipRef, {
      id: `${orgId}_${user.uid}`,
      organisation_id: orgId,
      user_id: user.uid,
      role: 'owner',
      status: 'active',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    batch.set(userRef, {
      uid: user.uid,
      email,
      display_name: fallbackDisplayName,
      organisation_id: orgId,
      role: 'owner',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    batch.set(profileRef, {
      id: user.uid,
      uid: user.uid,
      organisation_id: orgId,
      display_name: fallbackDisplayName,
      role: 'owner',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await batch.commit();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(`techspire_pending_org_name:${user.uid}`);
      } catch {
        // ignore storage errors
      }
    }
    return fallbackResult;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'unavailable') {
      console.warn('ensureUserWorkspace offline notice:', error);
      return fallbackResult;
    }
    throw error;
  }
}
