import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import type { WorkspaceInvite } from '@/types/domain';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId, role } = authRes.auth;
  if (role !== 'owner' && role !== 'admin') {
    return apiError('Only workspace owners or admins can revoke invitations.', 403);
  }

  const { id } = await context.params;
  try {
    const existing = await db.getDoc<WorkspaceInvite>('workspace_invites', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Invitation not found.', 404);
    }

    if (existing.status === 'pending') {
      await db.patchDoc('workspace_invites', id, { status: 'revoked' });
    } else {
      await db.deleteDoc('workspace_invites', id);
    }

    return NextResponse.json({ revoked: true });
  } catch (err) {
    return handleApiError('DELETE /api/workspace/invites/[id]', err, 'Failed to revoke invitation.');
  }
}
