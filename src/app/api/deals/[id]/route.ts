import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { dealUpdateSchema } from '@/lib/validation/schemas';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, dealUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { data: deal, error } = await authRes.auth.supabase
    .from('deals')
    .update(bodyRes.data)
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId)
    .select('*')
    .maybeSingle();

  if (error || !deal) {
    return apiError(error?.message || 'Deal not found.', error ? 500 : 404);
  }

  return NextResponse.json({ deal });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { error } = await authRes.auth.supabase
    .from('deals')
    .delete()
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ deleted: true });
}
