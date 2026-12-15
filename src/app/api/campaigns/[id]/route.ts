import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { campaignUpdateSchema } from '@/lib/validation/schemas';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { supabase, organisationId } = authRes.auth;

  const [{ data: campaign, error }, { data: leads }, { data: jobs }, { data: activities }] =
    await Promise.all([
      supabase
        .from('campaigns')
        .select('*')
        .eq('id', id)
        .eq('organisation_id', organisationId)
        .maybeSingle(),
      supabase
        .from('leads')
        .select('*')
        .eq('campaign_id', id)
        .eq('organisation_id', organisationId)
        .order('created_at', { ascending: false }),
      supabase
        .from('discovery_jobs')
        .select('*')
        .eq('campaign_id', id)
        .eq('organisation_id', organisationId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('activities')
        .select('*')
        .eq('campaign_id', id)
        .eq('organisation_id', organisationId)
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

  if (error || !campaign) {
    return apiError('Campaign not found.', 404);
  }

  return NextResponse.json({
    campaign,
    leads: leads || [],
    jobs: jobs || [],
    activities: activities || [],
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, campaignUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { supabase, organisationId } = authRes.auth;

  const { data: campaign, error } = await supabase
    .from('campaigns')
    .update(bodyRes.data)
    .eq('id', id)
    .eq('organisation_id', organisationId)
    .select('*')
    .maybeSingle();

  if (error || !campaign) {
    return apiError(error?.message || 'Campaign not found.', error ? 500 : 404);
  }

  return NextResponse.json({ campaign });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { supabase, organisationId } = authRes.auth;

  const { error } = await supabase
    .from('campaigns')
    .delete()
    .eq('id', id)
    .eq('organisation_id', organisationId);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ deleted: true });
}
