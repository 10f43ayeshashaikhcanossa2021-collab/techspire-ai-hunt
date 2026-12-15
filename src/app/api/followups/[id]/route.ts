import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { followupUpdateSchema } from '@/lib/validation/schemas';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, followupUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { data: followup, error } = await authRes.auth.supabase
    .from('followups')
    .update(bodyRes.data)
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId)
    .select('*')
    .maybeSingle();

  if (error || !followup) {
    return apiError(error?.message || 'Follow-up not found.', error ? 500 : 404);
  }

  return NextResponse.json({ followup });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { error } = await authRes.auth.supabase
    .from('followups')
    .delete()
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ deleted: true });
}
