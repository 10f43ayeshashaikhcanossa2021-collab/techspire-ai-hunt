import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getAdminFirestore, verifyFirebaseIdToken } from '@/lib/firebase/admin';
import { isFirebaseConfigured } from '@/lib/firebase/config';
import { FirestoreRestClient, type CommitWriteOp } from '@/lib/firebase/firestoreRest';
import {
  acceptWorkspaceInvite,
  findPendingInviteForEmail,
} from '@/lib/services/WorkspaceInviteService';
import type { Organisation, Profile, UserRole } from '@/types/domain';

interface MembershipDoc {
  id: string;
  organisation_id: string;
  user_id: string;
  role: UserRole;
  status: 'active' | 'invited' | 'revoked';
}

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

interface ResolvedWorkspace {
  organisationId: string;
  displayName: string;
  role: UserRole;
}

class WorkspaceBootstrapError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const inFlightServerBootstrap = new Map<string, Promise<ResolvedWorkspace>>();

function buildDefaultWorkspaceMeta(uid: string, email: string, tokenName?: string) {
  const personalOrgId = `org_${uid}`;
  const displayName =
    (tokenName || email.split('@')[0] || 'Founder').trim().slice(0, 120) || 'Founder';
  const rawOrgName = `${displayName} Workspace`.trim().slice(0, 120);
  const orgName = rawOrgName.length >= 2 ? rawOrgName : 'TechSpire Workspace';
  return { personalOrgId, displayName, orgName };
}

async function resolveWithAdminFirestore(
  adminDb: Firestore,
  uid: string,
  email: string,
  tokenName?: string
): Promise<ResolvedWorkspace> {
  const { personalOrgId, displayName, orgName } = buildDefaultWorkspaceMeta(
    uid,
    email,
    tokenName
  );

  const profileRef = adminDb.collection('profiles').doc(uid);
  const userRef = adminDb.collection('users').doc(uid);

  const resolved = await adminDb.runTransaction(async (tx) => {
    const [profileSnap, userSnap] = await Promise.all([tx.get(profileRef), tx.get(userRef)]);
    const profileData = profileSnap.exists ? (profileSnap.data() as Partial<Profile>) : null;
    const userData = userSnap.exists
      ? (userSnap.data() as { organisation_id?: string; display_name?: string; role?: UserRole })
      : null;

    const targetOrgId =
      profileData?.organisation_id || userData?.organisation_id || personalOrgId;
    const membershipId = `${targetOrgId}_${uid}`;
    const orgRef = adminDb.collection('organisations').doc(targetOrgId);
    const membershipRef = adminDb.collection('memberships').doc(membershipId);

    const [orgSnap, membershipSnap] = await Promise.all([
      tx.get(orgRef),
      tx.get(membershipRef),
    ]);

    const membershipData = membershipSnap.exists
      ? (membershipSnap.data() as Partial<MembershipDoc>)
      : null;

    if (membershipData && membershipData.status && membershipData.status !== 'active') {
      throw new WorkspaceBootstrapError(
        403,
        'MEMBERSHIP_INACTIVE',
        'Your workspace membership is not active.'
      );
    }

    if (targetOrgId !== personalOrgId) {
      if (!orgSnap.exists || !membershipData || membershipData.status !== 'active') {
        throw new WorkspaceBootstrapError(
          403,
          'MEMBERSHIP_MISSING',
          'Active membership for this organisation is required.'
        );
      }
      return {
        organisationId: targetOrgId,
        displayName:
          profileData?.display_name || userData?.display_name || displayName,
        role: (membershipData.role || profileData?.role || 'member') as UserRole,
      };
    }

    const nowTs = FieldValue.serverTimestamp();

    if (!orgSnap.exists) {
      tx.create(orgRef, {
        id: targetOrgId,
        name: orgName,
        owner_id: uid,
        created_at: nowTs,
        updated_at: nowTs,
      });
    }

    if (!membershipSnap.exists) {
      tx.create(membershipRef, {
        id: membershipId,
        organisation_id: targetOrgId,
        user_id: uid,
        role: 'owner',
        status: 'active',
        created_at: nowTs,
        updated_at: nowTs,
      });
    }

    if (!userSnap.exists) {
      tx.create(userRef, {
        uid,
        email: email.slice(0, 254),
        display_name: displayName,
        organisation_id: targetOrgId,
        role: 'owner',
        created_at: nowTs,
        updated_at: nowTs,
      });
    }

    if (!profileSnap.exists) {
      tx.create(profileRef, {
        id: uid,
        uid,
        organisation_id: targetOrgId,
        display_name: displayName,
        role: 'owner',
        created_at: nowTs,
        updated_at: nowTs,
      });
    }

    return {
      organisationId: targetOrgId,
      displayName: profileData?.display_name || displayName,
      role: (membershipData?.role || profileData?.role || 'owner') as UserRole,
    };
  });

  return resolved;
}

export interface WorkspaceRestStore {
  getDoc<T = Record<string, unknown>>(
    collectionName: string,
    docId: string
  ): Promise<(T & { id: string }) | null>;
  listByField?<T = Record<string, unknown>>(
    collectionName: string,
    fieldPath: string,
    fieldValue: string
  ): Promise<Array<T & { id: string }>>;
  batchCommit(ops: CommitWriteOp[]): Promise<void>;
}

export async function resolveWithRestClient(
  db: WorkspaceRestStore,
  uid: string,
  email: string,
  tokenName?: string
): Promise<ResolvedWorkspace> {
  const { personalOrgId, displayName, orgName } = buildDefaultWorkspaceMeta(
    uid,
    email,
    tokenName
  );

  // Read user-owned records first (their rules never depend on isOrgMember)
  const [existingProfile, existingUser] = await Promise.all([
    db.getDoc<Profile>('profiles', uid),
    db.getDoc<{ organisation_id?: string; display_name?: string; role?: UserRole }>('users', uid),
  ]);

  // On very first login (no profile/user yet), auto-join pending invite addressed to verified email
  if (!existingProfile && !existingUser && typeof db.listByField === 'function') {
    const pendingInvite = await findPendingInviteForEmail(
      { listByField: db.listByField.bind(db) },
      email
    );
    if (pendingInvite) {
      const joined = await acceptWorkspaceInvite({
        db,
        invite: pendingInvite,
        uid,
        email,
        displayName,
      });
      return {
        organisationId: joined.organisationId,
        displayName,
        role: joined.role,
      };
    }
  }

  const targetOrgId =
    existingProfile?.organisation_id || existingUser?.organisation_id || personalOrgId;
  const membershipId = `${targetOrgId}_${uid}`;

  const safeGetOrgOrMembership = async <T>(
    collection: 'organisations' | 'memberships',
    id: string
  ): Promise<{ doc: (T & { id: string }) | null; blocked: boolean }> => {
    try {
      const found = await db.getDoc<T>(collection, id);
      return { doc: found, blocked: false };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 403 && targetOrgId === personalOrgId) {
        // Older deployed rules may reject get on non-existent org/membership before creation
        return { doc: null, blocked: true };
      }
      throw err;
    }
  };

  const [orgRes, membershipRes] = await Promise.all([
    safeGetOrgOrMembership<Organisation>('organisations', targetOrgId),
    safeGetOrgOrMembership<MembershipDoc>('memberships', membershipId),
  ]);

  const existingOrg = orgRes.doc;
  const existingMembership = membershipRes.doc;

  if (existingMembership && existingMembership.status !== 'active') {
    throw new WorkspaceBootstrapError(
      403,
      'MEMBERSHIP_INACTIVE',
      'Your workspace membership is not active.'
    );
  }

  if (targetOrgId !== personalOrgId) {
    if (!existingOrg || !existingMembership || existingMembership.status !== 'active') {
      throw new WorkspaceBootstrapError(
        403,
        'MEMBERSHIP_MISSING',
        'Active membership for this organisation is required.'
      );
    }
    return {
      organisationId: targetOrgId,
      displayName: existingProfile?.display_name || existingUser?.display_name || displayName,
      role: (existingMembership.role || existingProfile?.role || 'member') as UserRole,
    };
  }

  const missingOps: CommitWriteOp[] = [];

  if (!existingOrg && !orgRes.blocked) {
    missingOps.push({
      collection: 'organisations',
      id: targetOrgId,
      mode: 'create',
      hasCreatedAt: true,
      hasUpdatedAt: true,
      data: {
        id: targetOrgId,
        name: orgName,
        owner_id: uid,
      },
    });
  } else if (orgRes.blocked) {
    missingOps.push({
      collection: 'organisations',
      id: targetOrgId,
      mode: 'create',
      hasCreatedAt: true,
      hasUpdatedAt: true,
      data: {
        id: targetOrgId,
        name: orgName,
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
        organisation_id: targetOrgId,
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
        organisation_id: targetOrgId,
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
        organisation_id: targetOrgId,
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
  }

  const [finalProfile, finalMembership] = await Promise.all([
    existingProfile ? Promise.resolve(existingProfile) : db.getDoc<Profile>('profiles', uid),
    existingMembership
      ? Promise.resolve(existingMembership)
      : db.getDoc<MembershipDoc>('memberships', membershipId),
  ]);

  if (!finalProfile?.organisation_id || !finalMembership || finalMembership.status !== 'active') {
    throw new WorkspaceBootstrapError(
      403,
      'ORGANISATION_MISSING',
      'User profile or active organisation membership is missing.'
    );
  }

  return {
    organisationId: finalProfile.organisation_id,
    displayName: finalProfile.display_name || displayName,
    role: (finalMembership.role || finalProfile.role || 'owner') as UserRole,
  };
}

export interface ServerAuthDeps {
  isConfigured?: () => boolean;
  verifyToken?: (idToken: string) => Promise<DecodedIdToken>;
  getAdminDb?: () => Firestore | null;
  createRestClient?: (idToken: string) => FirestoreRestClient;
}

export async function getServerAuthContext(
  request: Request,
  deps?: ServerAuthDeps
): Promise<AuthContextResult> {
  const configured = deps?.isConfigured ? deps.isConfigured() : isFirebaseServerConfigured();
  if (!configured) {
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

  let decoded: DecodedIdToken;
  try {
    decoded = await (deps?.verifyToken ? deps.verifyToken(idToken) : verifyFirebaseIdToken(idToken));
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

  const db = deps?.createRestClient
    ? deps.createRestClient(idToken)
    : new FirestoreRestClient(idToken);
  const adminDb = deps?.getAdminDb ? deps.getAdminDb() : getAdminFirestore();

  const runBootstrap = async (): Promise<ResolvedWorkspace> => {
    if (adminDb) {
      return resolveWithAdminFirestore(adminDb, uid, email, decoded.name);
    }
    return resolveWithRestClient(db, uid, email, decoded.name);
  };

  let workspace: ResolvedWorkspace;
  try {
    const existingFlight = !deps ? inFlightServerBootstrap.get(uid) : undefined;
    if (existingFlight) {
      workspace = await existingFlight;
    } else {
      const promise = runBootstrap().finally(() => {
        if (!deps) {
          inFlightServerBootstrap.delete(uid);
        }
      });
      if (!deps) {
        inFlightServerBootstrap.set(uid, promise);
      }
      workspace = await promise;
    }
  } catch (err) {
    if (err instanceof WorkspaceBootstrapError) {
      return {
        ok: false,
        status: err.status,
        code: err.code,
        message: err.message,
      };
    }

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
      organisationId: workspace.organisationId,
      displayName: workspace.displayName || email,
      role: workspace.role,
    },
  };
}
