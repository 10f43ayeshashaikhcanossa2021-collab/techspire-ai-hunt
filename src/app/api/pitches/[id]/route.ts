import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { pitchUpdateSchema } from '@/lib/validation/schemas';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, pitchUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  try {
    const service = new PitchGenerationService(authRes.auth.supabase);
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
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { error } = await authRes.auth.supabase
    .from('sales_pitches')
    .delete()
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ deleted: true });
}
