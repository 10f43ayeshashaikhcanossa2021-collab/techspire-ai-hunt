import { NextResponse } from 'next/server';
import {
  apiError,
  handleApiError,
  parseJsonBody,
  requireApiAuth,
} from '@/lib/server/apiHelpers';
import { workspaceInviteCreateSchema } from '@/lib/validation/schemas';
import type { Organisation, WorkspaceInvite } from '@/types/domain';

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId, user, role } = authRes.auth;

  if (role !== 'owner' && role !== 'admin') {
    return apiError('Only workspace owners or admins can invite team members.', 403);
  }

  const bodyRes = await parseJsonBody(request, workspaceInviteCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const targetEmail = bodyRes.data.email.trim().toLowerCase();
  const requestedRole = bodyRes.data.role;

  if (requestedRole === 'owner' && role !== 'owner') {
    return apiError('Only a workspace owner can invite another co-owner.', 403);
  }

  if (targetEmail === user.email.trim().toLowerCase()) {
    return apiError('You are already an active member of this workspace.', 400);
  }

  try {
    const [existingInvites, org] = await Promise.all([
      db.listByOrg<WorkspaceInvite>('workspace_invites', organisationId),
      db.getDoc<Organisation>('organisations', organisationId),
    ]);

    const duplicate = existingInvites.find(
      (inv) => inv.status === 'pending' && inv.invited_email === targetEmail
    );
    if (duplicate) {
      return apiError(`An active invitation is already pending for ${targetEmail}.`, 409);
    }

    const orgName =
      org?.name && org.name.trim().length >= 2 ? org.name.trim().slice(0, 120) : 'TechSpire Workspace';

    const invite = await db.createDoc<WorkspaceInvite>('workspace_invites', {
      organisation_id: organisationId,
      organisation_name: orgName,
      invited_email: targetEmail,
      role: requestedRole,
      status: 'pending',
      invited_by: user.id,
      invited_by_email: user.email.slice(0, 254),
      accepted_by: null,
      accepted_at: null,
    });

    await db
      .createDoc(
        'activities',
        {
          organisation_id: organisationId,
          campaign_id: null,
          lead_id: null,
          activity_type: 'member_invited',
          description: `Invited ${targetEmail} to join workspace "${orgName}" as ${requestedRole}.`,
          actor_id: user.id,
        },
        { hasUpdatedAt: false }
      )
      .catch(() => null);

    return NextResponse.json({ invite }, { status: 201 });
  } catch (err) {
    return handleApiError('POST /api/workspace/invites', err, 'Failed to create invitation.');
  }
}
