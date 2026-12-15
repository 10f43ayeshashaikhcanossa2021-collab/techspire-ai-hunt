import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { supabase, organisationId, user } = authRes.auth;

  const { data: campaign, error } = await supabase
    .from('campaigns')
    .update({ status: 'active' })
    .eq('id', id)
    .eq('organisation_id', organisationId)
    .select('*')
    .maybeSingle();

  if (error || !campaign) {
    return apiError(error?.message || 'Campaign not found.', error ? 500 : 404);
  }

  await supabase.from('activities').insert({
    organisation_id: organisationId,
    campaign_id: id,
    activity_type: 'campaign_started',
    description: `Activated campaign "${campaign.name}".`,
    actor_id: user.id,
  });

  return NextResponse.json({ campaign });
}
