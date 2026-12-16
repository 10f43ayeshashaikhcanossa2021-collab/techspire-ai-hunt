import { NextResponse } from 'next/server';
import { apiError, handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { followupUpdateSchema } from '@/lib/validation/schemas';
import type { Followup } from '@/types/domain';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, followupUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Followup>('follow_ups', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Follow-up not found.', 404);
    }

    const followup = await db.patchDoc<Followup>(
      'follow_ups',
      id,
      bodyRes.data as Record<string, unknown>
    );

    return NextResponse.json({ followup });
  } catch (err) {
    return handleApiError('PATCH /api/followups/[id]', err, 'Failed to update follow-up.');
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Followup>('follow_ups', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Follow-up not found.', 404);
    }

    await db.deleteDoc('follow_ups', id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError('DELETE /api/followups/[id]', err, 'Failed to delete follow-up.');
  }
}
