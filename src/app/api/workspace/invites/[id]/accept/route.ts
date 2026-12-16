import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { acceptWorkspaceInvite } from '@/lib/services/WorkspaceInviteService';
import type { WorkspaceInvite } from '@/types/domain';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, user, displayName } = authRes.auth;

  try {
    const invite = await db.getDoc<WorkspaceInvite>('workspace_invites', id);
    if (!invite) {
      return apiError('Invitation not found.', 404);
    }

    const result = await acceptWorkspaceInvite({
      db,
      invite,
      uid: user.id,
      email: user.email,
      displayName,
    });

    await db
      .createDoc(
        'activities',
        {
          organisation_id: result.organisationId,
          campaign_id: null,
          lead_id: null,
          activity_type: 'member_joined',
          description: `${user.email} joined the workspace as ${result.role}.`,
          actor_id: user.id,
        },
        { hasUpdatedAt: false }
      )
      .catch(() => null);

    return NextResponse.json({
      joined: true,
      organisation_id: result.organisationId,
      role: result.role,
    });
  } catch (err) {
    return handleApiError(
      'POST /api/workspace/invites/[id]/accept',
      err,
      'Failed to accept workspace invitation.'
    );
  }
}
