import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import type { Profile, UserRole, WorkspaceInvite } from '@/types/domain';

interface MembershipRow {
  id: string;
  organisation_id: string;
  user_id: string;
  role: UserRole;
  status: 'active' | 'invited' | 'revoked';
  created_at: string;
}

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId, user, role } = authRes.auth;
  const emailLower = user.email.trim().toLowerCase();

  try {
    const [memberships, profiles, incomingRaw, outgoingRaw] = await Promise.all([
      db.listByOrg<MembershipRow>('memberships', organisationId),
      db.listByOrg<Profile>('profiles', organisationId),
      emailLower
        ? db
            .listByField<WorkspaceInvite>('workspace_invites', 'invited_email', emailLower)
            .catch(() => [] as WorkspaceInvite[])
        : Promise.resolve([] as WorkspaceInvite[]),
      role === 'owner' || role === 'admin'
        ? db
            .listByOrg<WorkspaceInvite>('workspace_invites', organisationId, {
              orderBy: { field: 'created_at', direction: 'desc' },
            })
            .catch(() => [] as WorkspaceInvite[])
        : Promise.resolve([] as WorkspaceInvite[]),
    ]);

    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    const members = memberships
      .filter((m) => m.status === 'active')
      .map((m) => {
        const p = profileMap.get(m.user_id);
        return {
          id: m.id,
          user_id: m.user_id,
          display_name: p?.display_name || (m.user_id === user.id ? user.email : 'Team Member'),
          role: m.role,
          status: m.status,
          is_current_user: m.user_id === user.id,
          created_at: m.created_at,
        };
      });

    const incoming_invites = incomingRaw.filter(
      (inv) => inv.status === 'pending' && inv.organisation_id !== organisationId
    );
    const outgoing_invites = outgoingRaw.filter((inv) => inv.status === 'pending');

    return NextResponse.json({
      organisation_id: organisationId,
      current_role: role,
      members,
      outgoing_invites,
      incoming_invites,
    });
  } catch (err) {
    return handleApiError('GET /api/workspace/members', err, 'Failed to load workspace members.');
  }
}
