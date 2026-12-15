import { verifyFirebaseIdToken } from '@/lib/firebase/admin';
import { isFirebaseConfigured } from '@/lib/firebase/config';
import { FirestoreRestClient, type CommitWriteOp } from '@/lib/firebase/firestoreRest';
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
  } catch (err) {
    console.warn(
      '[server-auth] ID token verification failed:',
      err instanceof Error ? err.message : 'Invalid token'
    );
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
  const orgId = `org_${uid}`;
  const membershipId = `${orgId}_${uid}`;
  const displayName = (decoded.name || email.split('@')[0] || 'Founder')
    .trim()
    .slice(0, 120) || 'Founder';

  let profile: Profile | null = null;

  try {
    const [existingOrg, existingMembership, existingUser, existingProfile] =
      await Promise.all([
        db.getDoc('organisations', orgId),
        db.getDoc('memberships', membershipId),
        db.getDoc('users', uid),
        db.getDoc<Profile>('profiles', uid),
      ]);

    const missingOps: CommitWriteOp[] = [];
    const orgName = `${displayName} Workspace`.slice(0, 120);

    if (!existingOrg) {
      missingOps.push({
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
      });
    }

    if (!existingMembership) {
      missingOps.push({
        collection: 'memberships',
        id: membershipId,
        mode: 'create',
        hasCreatedAt: true,
        hasUpdatedAt: true,
        data: {
          id: membershipId,
          organisation_id: orgId,
          user_id: uid,
          role: 'owner',
          status: 'active',
        },
      });
    }

    if (!existingUser) {
      missingOps.push({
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
      });
    }

    if (!existingProfile) {
      missingOps.push({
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
      });
    }

    if (missingOps.length > 0) {
      try {
        await db.batchCommit(missingOps);
      } catch (commitErr) {
        const status = (commitErr as { status?: number })?.status;
        if (status !== 409) {
          throw commitErr;
        }
      }
      profile = await db.getDoc<Profile>('profiles', uid);
    } else {
      profile = existingProfile;
    }
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const message =
      err instanceof Error ? err.message : 'Failed to access workspace in Cloud Firestore.';
    console.error('[server-auth] Workspace check/bootstrap failed:', {
      status: status || 500,
      message,
    });
    return {
      ok: false,
      status: status === 403 ? 403 : 500,
      code: status === 403 ? 'FIRESTORE_PERMISSION_DENIED' : 'FIRESTORE_ERROR',
      message,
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
