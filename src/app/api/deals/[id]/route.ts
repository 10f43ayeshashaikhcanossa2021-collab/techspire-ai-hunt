import { NextResponse } from 'next/server';
import { apiError, handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { cascadeDeleteDeal } from '@/lib/server/cascadeDelete';
import { dealUpdateSchema } from '@/lib/validation/schemas';
import type { Deal } from '@/types/domain';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, dealUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Deal>('deals', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Deal not found.', 404);
    }

    const allowedUpdates: Record<string, unknown> = {};
    if (bodyRes.data.stage !== undefined) allowedUpdates.stage = bodyRes.data.stage;
    if (bodyRes.data.value !== undefined) allowedUpdates.value = bodyRes.data.value;
    if (bodyRes.data.currency !== undefined) allowedUpdates.currency = bodyRes.data.currency;
    if (bodyRes.data.expected_close_date !== undefined) {
      allowedUpdates.expected_close_date = bodyRes.data.expected_close_date;
    }

    const deal = await db.patchDoc<Deal>('deals', id, allowedUpdates);
    return NextResponse.json({ deal });
  } catch (err) {
    return handleApiError('PATCH /api/deals/[id]', err, 'Failed to update deal.');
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
    const existing = await db.getDoc<Deal>('deals', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Deal not found.', 404);
    }

    await cascadeDeleteDeal(db, organisationId, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError('DELETE /api/deals/[id]', err, 'Failed to delete deal.');
  }
}
