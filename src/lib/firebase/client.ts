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
  const idToken = await user.getIdToken();

  const personalOrgId = `org_${user.uid}`;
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
      organisation_id: personalOrgId,
      display_name: fallbackDisplayName || 'Founder',
      role: 'owner' as const,
      created_at: nowIso,
      updated_at: nowIso,
    },
    organisation: {
      id: personalOrgId,
      name: safeOrgName,
      created_at: nowIso,
    },
  };

  const readExisting = async () => {
    const existingProfileSnap = await getDoc(profileRef);
    if (!existingProfileSnap.exists()) return null;
    const pData = existingProfileSnap.data();
    const orgIdFromProfile = (pData.organisation_id as string) || personalOrgId;
    const resolvedOrgSnap = await getDoc(doc(db, 'organisations', orgIdFromProfile));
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

  const bootstrapViaServerApi = async (): Promise<{
    profile: Profile | null;
    organisation: Organisation | null;
  } | null> => {
    if (typeof window === 'undefined' || !idToken) return null;
    const res = await fetch('/api/profile', {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => null)) as {
      profile?: Profile | null;
      organisation?: Organisation | null;
    } | null;
    if (payload?.profile?.organisation_id) {
      return {
        profile: payload.profile,
        organisation: payload.organisation || fallbackResult.organisation,
      };
    }
    return null;
  };

  try {
    // Always read user-owned docs first so rules never require isOrgMember() up front
    const [profileSnap, userSnap] = await Promise.all([
      getDoc(profileRef),
      getDoc(userRef),
    ]);

    const profileData = profileSnap.exists() ? profileSnap.data() : null;
    const userData = userSnap.exists() ? userSnap.data() : null;
    const targetOrgId =
      (profileData?.organisation_id as string) ||
      (userData?.organisation_id as string) ||
      personalOrgId;
    const targetMembershipId = `${targetOrgId}_${user.uid}`;
    const orgRef = doc(db, 'organisations', targetOrgId);
    const membershipRef = doc(db, 'memberships', targetMembershipId);

    const safeCheckExists = async (ref: ReturnType<typeof doc>) => {
      try {
        const snap = await getDoc(ref);
        return { exists: snap.exists(), blocked: false };
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        if (code === 'permission-denied') {
          return { exists: false, blocked: true };
        }
        throw err;
      }
    };

    const [orgCheck, membershipCheck] = await Promise.all([
      safeCheckExists(orgRef),
      safeCheckExists(membershipRef),
    ]);

    if (
      orgCheck.exists &&
      membershipCheck.exists &&
      userSnap.exists() &&
      profileSnap.exists()
    ) {
      const existing = await readExisting();
      if (existing) return existing;
    }

    if (targetOrgId !== personalOrgId) {
      const serverWs = await bootstrapViaServerApi().catch(() => null);
      if (serverWs) return serverWs;
      const existing = await readExisting().catch(() => null);
      if (existing) return existing;
      throw new Error('Workspace membership for this organisation is missing.');
    }

    // On first-time login before creating an isolated personal org, check server bootstrap
    // so any pending co-owner / team invitation for this verified email is auto-accepted.
    if (!profileSnap.exists() && !userSnap.exists()) {
      const serverWs = await bootstrapViaServerApi().catch(() => null);
      if (serverWs) return serverWs;
    }

    const email = (user.email || `${user.uid}@users.local`).slice(0, 254);
    const batch = writeBatch(db);
    let writeCount = 0;

    if (!orgCheck.exists) {
      batch.set(orgRef, {
        id: targetOrgId,
        name: safeOrgName,
        owner_id: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      writeCount++;
    }

    if (!membershipCheck.exists) {
      batch.set(membershipRef, {
        id: targetMembershipId,
        organisation_id: targetOrgId,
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
        organisation_id: targetOrgId,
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
        organisation_id: targetOrgId,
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

    if (code === 'permission-denied') {
      const serverWs = await bootstrapViaServerApi().catch(() => null);
      if (serverWs) {
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.removeItem(`techspire_pending_org_name:${user.uid}`);
          } catch {
            // ignore storage errors
          }
        }
        return serverWs;
      }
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
