import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { pitchUpdateSchema } from '@/lib/validation/schemas';
import type { SalesPitch } from '@/types/domain';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, pitchUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  try {
    const service = new PitchGenerationService(authRes.auth.db);
    const pitch = await service.updatePitch({
      organisationId: authRes.auth.organisationId,
      pitchId: id,
      actorId: authRes.auth.user.id,
      subjectLine: bodyRes.data.subject_line,
      pitchText: bodyRes.data.pitch_text,
      approvedByFounder: bodyRes.data.approved_by_founder,
      changeNote: bodyRes.data.change_note,
      recordCopy: bodyRes.data.record_copy,
    });
    return NextResponse.json({ pitch });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Failed to update pitch.',
      400
    );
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
    const existing = await db.getDoc<SalesPitch>('pitch_drafts', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Sales pitch not found.', 404);
    }

    await db.deleteDoc('pitch_drafts', id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to delete pitch.', 500);
  }
}
