import { verifyFirebaseIdToken } from '@/lib/firebase/admin';
import { isFirebaseConfigured } from '@/lib/firebase/config';
import { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import type { Profile, UserRole } from '@/types/domain';

export function isFirebaseServerConfigured(): boolean {
  return isFirebaseConfigured();
}

export interface ServerAuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export interface ServerAuthContext {
  db: FirestoreRestClient;
  user: ServerAuthUser;
  organisationId: string;
  displayName: string;
  role: UserRole;
}

export type AuthContextResult =
  | { ok: true; context: ServerAuthContext }
  | { ok: false; status: number; code: string; message: string };

export async function getServerAuthContext(
  request: Request
): Promise<AuthContextResult> {
  if (!isFirebaseServerConfigured()) {
    return {
      ok: false,
      status: 503,
      code: 'FIREBASE_NOT_CONFIGURED',
      message:
        'Firebase configuration is missing. Ensure firebase-applet-config.json or NEXT_PUBLIC_FIREBASE_* variables are set.',
    };
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();

  if (!idToken) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Authentication required. Please sign in to continue.',
    };
  }

  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(idToken);
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      message: 'Your session token is invalid or expired. Please sign in again.',
    };
  }

  const uid = decoded.uid;
  const email = decoded.email || `${uid}@users.local`;
  const emailVerified = Boolean(decoded.email_verified);

  if (!emailVerified) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Please verify your email address before modifying workspace data.',
    };
  }

  const db = new FirestoreRestClient(idToken);
  let profile: Profile | null = null;
  const orgId = `org_${uid}`;
  const displayName = (decoded.name || email.split('@')[0] || 'Founder')
    .trim()
    .slice(0, 120);

  try {
    profile = await db.getDoc<Profile>('profiles', uid);
    if (!profile) {
      const orgName = `${displayName} Workspace`.slice(0, 120);

      await db.batchCommit([
        {
          collection: 'organisations',
          id: orgId,
          mode: 'create',
          hasCreatedAt: true,
          hasUpdatedAt: true,
          data: {
            id: orgId,
            name: orgName.length >= 2 ? orgName : 'TechSpire Workspace',
            owner_id: uid,
          },
        },
        {
          collection: 'memberships',
          id: `${orgId}_${uid}`,
          mode: 'create',
          hasCreatedAt: true,
          hasUpdatedAt: true,
          data: {
            id: `${orgId}_${uid}`,
            organisation_id: orgId,
            user_id: uid,
            role: 'owner',
            status: 'active',
          },
        },
        {
          collection: 'users',
          id: uid,
          mode: 'create',
          hasCreatedAt: true,
          hasUpdatedAt: true,
          data: {
            uid,
            email: email.slice(0, 254),
            display_name: displayName,
            organisation_id: orgId,
            role: 'owner',
          },
        },
        {
          collection: 'profiles',
          id: uid,
          mode: 'create',
          hasCreatedAt: true,
          hasUpdatedAt: true,
          data: {
            id: uid,
            uid,
            organisation_id: orgId,
            display_name: displayName,
            role: 'owner',
          },
        },
      ]);

      profile = await db.getDoc<Profile>('profiles', uid);
    }
  } catch (err) {
    console.warn('getServerAuthContext workspace fallback notice:', err);
  }

  if (!profile) {
    profile = {
      id: uid,
      organisation_id: orgId,
      display_name: displayName,
      role: 'owner',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  if (!profile?.organisation_id) {
    return {
      ok: false,
      status: 403,
      code: 'ORGANISATION_MISSING',
      message: 'User profile or organisation workspace is missing.',
    };
  }

  return {
    ok: true,
    context: {
      db,
      user: {
        id: uid,
        email,
        emailVerified,
        name: decoded.name,
      },
      organisationId: profile.organisation_id,
      displayName: profile.display_name || email,
      role: profile.role || 'member',
    },
  };
}
