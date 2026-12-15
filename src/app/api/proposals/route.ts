import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { proposalCreateSchema } from '@/lib/validation/schemas';

export async function GET() {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { data, error } = await authRes.auth.supabase
    .from('proposals')
    .select('*')
    .eq('organisation_id', authRes.auth.organisationId)
    .order('created_at', { ascending: false });

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ proposals: data || [] });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, proposalCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { data: proposal, error } = await authRes.auth.supabase
    .from('proposals')
    .insert({
      ...bodyRes.data,
      organisation_id: authRes.auth.organisationId,
      document_url: bodyRes.data.document_url || null,
    })
    .select('*')
    .single();

  if (error || !proposal) {
    return apiError(error?.message || 'Failed to save proposal.', 500);
  }

  return NextResponse.json({ proposal }, { status: 201 });
}
