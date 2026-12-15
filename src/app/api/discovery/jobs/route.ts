import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';

export async function GET(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { searchParams } = new URL(request.url);
  const campaignId = searchParams.get('campaign_id');

  let query = authRes.auth.supabase
    .from('discovery_jobs')
    .select('*')
    .eq('organisation_id', authRes.auth.organisationId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (campaignId) {
    query = query.eq('campaign_id', campaignId);
  }

  const { data, error } = await query;
  if (error) return apiError(error.message, 500);

  return NextResponse.json({ jobs: data || [] });
}
