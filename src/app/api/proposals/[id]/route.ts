import { NextResponse } from 'next/server';
import { apiError, handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { proposalUpdateSchema } from '@/lib/validation/schemas';
import type { Proposal } from '@/types/domain';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, proposalUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Proposal>('proposals', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Proposal not found.', 404);
    }

    const updates: Record<string, unknown> = {};
    if (bodyRes.data.title !== undefined) updates.title = bodyRes.data.title.slice(0, 200);
    if (bodyRes.data.amount !== undefined) updates.amount = bodyRes.data.amount;
    if (bodyRes.data.status !== undefined) updates.status = bodyRes.data.status;
    if (bodyRes.data.document_url !== undefined) {
      updates.document_url = bodyRes.data.document_url || null;
    }

    const proposal = await db.patchDoc<Proposal>('proposals', id, updates);
    return NextResponse.json({ proposal });
  } catch (err) {
    return handleApiError('PATCH /api/proposals/[id]', err, 'Failed to update proposal.');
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
    const existing = await db.getDoc<Proposal>('proposals', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Proposal not found.', 404);
    }

    await db.deleteDoc('proposals', id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError('DELETE /api/proposals/[id]', err, 'Failed to delete proposal.');
  }
}
