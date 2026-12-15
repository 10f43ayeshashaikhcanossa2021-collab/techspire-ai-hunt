import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { campaignCreateSchema } from '@/lib/validation/schemas';

export async function GET(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');

  let query = supabase
    .from('campaigns')
    .select('*')
    .eq('organisation_id', organisationId)
    .order('created_at', { ascending: false });

  if (status && status !== 'all') {
    query = query.eq('status', status);
  }

  const { data: campaigns, error } = await query;
  if (error) return apiError(error.message, 500);

  // Attach real lead counts per campaign
  const { data: leadRows } = await supabase
    .from('leads')
    .select('campaign_id')
    .eq('organisation_id', organisationId);

  const countMap = new Map<string, number>();
  for (const row of leadRows || []) {
    const cid = row.campaign_id as string;
    countMap.set(cid, (countMap.get(cid) || 0) + 1);
  }

  const enriched = (campaigns || []).map((c) => ({
    ...c,
    lead_count: countMap.get(c.id as string) || 0,
  }));

  return NextResponse.json({ campaigns: enriched });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, campaignCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, organisationId, user } = authRes.auth;

  const { data: campaign, error } = await supabase
    .from('campaigns')
    .insert({
      ...bodyRes.data,
      organisation_id: organisationId,
      created_by: user.id,
    })
    .select('*')
    .single();

  if (error || !campaign) {
    return apiError(error?.message || 'Failed to create campaign.', 500);
  }

  await supabase.from('activities').insert({
    organisation_id: organisationId,
    campaign_id: campaign.id,
    activity_type: 'campaign_created',
    description: `Created campaign "${campaign.name}" targeting ${campaign.category} in ${campaign.location}.`,
    actor_id: user.id,
  });

  return NextResponse.json({ campaign }, { status: 201 });
}
