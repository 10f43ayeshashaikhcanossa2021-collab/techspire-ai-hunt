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

const inFlightWorkspaceSync = new Map<
  string,
  Promise<{ profile: Profile | null; organisation: Organisation | null }>
>();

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
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

async function runEnsureUserWorkspace(
  user: User,
  options?: { displayName?: string; organisationName?: string }
): Promise<{ profile: Profile | null; organisation: Organisation | null }> {
  const db = getFirebaseDb();
  const auth = getFirebaseAuth();
  if (!db || !user.emailVerified) return { profile: null, organisation: null };

  // Ensure auth state and ID token are propagated to Firestore before any reads/writes
  if (auth) {
    await auth.authStateReady();
  }
  await user.getIdToken();

  const orgId = `org_${user.uid}`;
  const membershipId = `${orgId}_${user.uid}`;
  const orgRef = doc(db, 'organisations', orgId);
  const membershipRef = doc(db, 'memberships', membershipId);
  const userRef = doc(db, 'users', user.uid);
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

  const safeOrgName =
    fallbackOrgName.length >= 2 ? fallbackOrgName : 'TechSpire Workspace';

  const fallbackResult = {
    profile: {
      id: user.uid,
      organisation_id: orgId,
      display_name: fallbackDisplayName || 'Founder',
      role: 'owner' as const,
      created_at: nowIso,
      updated_at: nowIso,
    },
    organisation: {
      id: orgId,
      name: safeOrgName,
      created_at: nowIso,
    },
  };

  const readExisting = async () => {
    const [existingProfileSnap, existingOrgSnap] = await Promise.all([
      getDoc(profileRef),
      getDoc(orgRef),
    ]);
    if (!existingProfileSnap.exists()) return null;
    const pData = existingProfileSnap.data();
    const orgIdFromProfile = (pData.organisation_id as string) || orgId;
    const resolvedOrgSnap =
      orgIdFromProfile === orgId
        ? existingOrgSnap
        : await getDoc(doc(db, 'organisations', orgIdFromProfile));
    const orgData = resolvedOrgSnap.exists() ? resolvedOrgSnap.data() : null;

    return {
      profile: {
        id: (pData.id as string) || user.uid,
        organisation_id: orgIdFromProfile,
        display_name: (pData.display_name as string) || fallbackDisplayName,
        role: (pData.role as Profile['role']) || 'owner',
        created_at: toIso(pData.created_at),
        updated_at: toIso(pData.updated_at),
      },
      organisation: orgData
        ? {
            id: (orgData.id as string) || orgIdFromProfile,
            name: (orgData.name as string) || safeOrgName,
            created_at: toIso(orgData.created_at),
          }
        : fallbackResult.organisation,
    };
  };

  try {
    const [orgSnap, membershipSnap, userSnap, profileSnap] = await Promise.all([
      getDoc(orgRef),
      getDoc(membershipRef),
      getDoc(userRef),
      getDoc(profileRef),
    ]);

    if (
      orgSnap.exists() &&
      membershipSnap.exists() &&
      userSnap.exists() &&
      profileSnap.exists()
    ) {
      const existing = await readExisting();
      if (existing) return existing;
    }

    const email = (user.email || `${user.uid}@users.local`).slice(0, 254);
    const batch = writeBatch(db);
    let writeCount = 0;

    if (!orgSnap.exists()) {
      batch.set(orgRef, {
        id: orgId,
        name: safeOrgName,
        owner_id: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      writeCount++;
    }

    if (!membershipSnap.exists()) {
      batch.set(membershipRef, {
        id: membershipId,
        organisation_id: orgId,
        user_id: user.uid,
        role: 'owner',
        status: 'active',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      writeCount++;
    }

    if (!userSnap.exists()) {
      batch.set(userRef, {
        uid: user.uid,
        email,
        display_name: fallbackDisplayName || 'Founder',
        organisation_id: orgId,
        role: 'owner',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      writeCount++;
    }

    if (!profileSnap.exists()) {
      batch.set(profileRef, {
        id: user.uid,
        uid: user.uid,
        organisation_id: orgId,
        display_name: fallbackDisplayName || 'Founder',
        role: 'owner',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      writeCount++;
    }

    if (writeCount > 0) {
      await batch.commit();
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(`techspire_pending_org_name:${user.uid}`);
      } catch {
        // ignore storage errors
      }
    }

    return (await readExisting()) || fallbackResult;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';

    if (code === 'already-exists') {
      const existing = await readExisting().catch(() => null);
      if (existing) return existing;
    }

    if (code === 'unavailable') {
      console.warn('ensureUserWorkspace offline notice:', error);
      return fallbackResult;
    }

    throw error;
  }
}

export async function ensureUserWorkspace(
  user: User,
  options?: { displayName?: string; organisationName?: string }
): Promise<{ profile: Profile | null; organisation: Organisation | null }> {
  const existingPromise = inFlightWorkspaceSync.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = runEnsureUserWorkspace(user, options).finally(() => {
    inFlightWorkspaceSync.delete(user.uid);
  });
  inFlightWorkspaceSync.set(user.uid, promise);
  return promise;
}
