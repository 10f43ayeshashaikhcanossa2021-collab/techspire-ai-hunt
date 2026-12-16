import type { CommitWriteOp, FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import type { Profile, UserRole, WorkspaceInvite } from '@/types/domain';

export interface WorkspaceMembershipRecord {
  id: string;
  organisation_id: string;
  user_id: string;
  role: UserRole;
  status: 'active' | 'invited' | 'revoked';
  invite_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InviteAcceptStore {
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

export async function findPendingInviteForEmail(
  db: Pick<FirestoreRestClient, 'listByField'>,
  email: string
): Promise<WorkspaceInvite | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  try {
    const invites = await db.listByField<WorkspaceInvite>(
      'workspace_invites',
      'invited_email',
      normalizedEmail
    );
    return invites.find((inv) => inv.status === 'pending') || null;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 403) {
      return null;
    }
    throw err;
  }
}

export async function acceptWorkspaceInvite(params: {
  db: InviteAcceptStore;
  invite: WorkspaceInvite;
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ organisationId: string; role: UserRole }> {
  const { db, invite, uid, email, displayName } = params;
  const normalizedEmail = email.trim().toLowerCase();

  if (invite.status !== 'pending') {
    const err = new Error('This workspace invitation is no longer pending.') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  if (invite.invited_email.trim().toLowerCase() !== normalizedEmail) {
    const err = new Error(
      'This invitation is addressed to a different email account.'
    ) as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  const membershipId = `${invite.organisation_id}_${uid}`;
  const [existingMembership, existingProfile, existingUser] = await Promise.all([
    db.getDoc<WorkspaceMembershipRecord>('memberships', membershipId),
    db.getDoc<Profile>('profiles', uid),
    db.getDoc<{ uid?: string }>('users', uid),
  ]);

  if (existingMembership && existingMembership.status === 'revoked') {
    const err = new Error(
      'Your membership in this workspace has been revoked.'
    ) as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  const ops: CommitWriteOp[] = [];
  const resolvedRole: UserRole = existingMembership?.role || invite.role;

  if (!existingMembership) {
    ops.push({
      collection: 'memberships',
      id: membershipId,
      mode: 'create',
      hasCreatedAt: true,
      hasUpdatedAt: true,
      data: {
        id: membershipId,
        organisation_id: invite.organisation_id,
        user_id: uid,
        role: invite.role,
        status: 'active',
        invite_id: invite.id,
      },
    });
  }

  ops.push({
    collection: 'workspace_invites',
    id: invite.id,
    mode: 'update',
    hasUpdatedAt: true,
    data: {
      status: 'accepted',
      accepted_by: uid,
      accepted_at: new Date().toISOString(),
    },
  });

  if (!existingProfile) {
    ops.push({
      collection: 'profiles',
      id: uid,
      mode: 'create',
      hasCreatedAt: true,
      hasUpdatedAt: true,
      data: {
        id: uid,
        uid,
        organisation_id: invite.organisation_id,
        display_name: displayName,
        role: resolvedRole,
      },
    });
  } else {
    ops.push({
      collection: 'profiles',
      id: uid,
      mode: 'update',
      hasUpdatedAt: true,
      data: {
        organisation_id: invite.organisation_id,
        role: resolvedRole,
      },
    });
  }

  if (!existingUser) {
    ops.push({
      collection: 'users',
      id: uid,
      mode: 'create',
      hasCreatedAt: true,
      hasUpdatedAt: true,
      data: {
        uid,
        email: normalizedEmail.slice(0, 254),
        display_name: displayName,
        organisation_id: invite.organisation_id,
        role: resolvedRole,
      },
    });
  } else {
    ops.push({
      collection: 'users',
      id: uid,
      mode: 'update',
      hasUpdatedAt: true,
      data: {
        organisation_id: invite.organisation_id,
        role: resolvedRole,
      },
    });
  }

  await db.batchCommit(ops);

  return {
    organisationId: invite.organisation_id,
    role: resolvedRole,
  };
}
