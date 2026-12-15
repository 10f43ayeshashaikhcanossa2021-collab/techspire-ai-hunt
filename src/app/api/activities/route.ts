import { NextResponse } from 'next/server';
import { MANUAL_ACTIVITY_OPTIONS } from '@/lib/constants';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { manualActivitySchema } from '@/lib/validation/schemas';

export async function GET(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { searchParams } = new URL(request.url);
  const leadId = searchParams.get('lead_id');

  let query = authRes.auth.supabase
    .from('activities')
    .select('*')
    .eq('organisation_id', authRes.auth.organisationId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (leadId) query = query.eq('lead_id', leadId);

  const { data, error } = await query;
  if (error) return apiError(error.message, 500);

  return NextResponse.json({ activities: data || [] });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, manualActivitySchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, organisationId, user } = authRes.auth;
  const d = bodyRes.data;

  const { data: lead } = await supabase
    .from('leads')
    .select('id, campaign_id, business_name, pipeline_stage')
    .eq('id', d.lead_id)
    .eq('organisation_id', organisationId)
    .maybeSingle();

  if (!lead) return apiError('Lead not found.', 404);

  const option = MANUAL_ACTIVITY_OPTIONS.find((o) => o.type === d.activity_type);
  const label = option?.label || d.activity_type.replace(/_/g, ' ');
  const description = d.notes
    ? `${label} for "${lead.business_name}": ${d.notes}`
    : `${label} for "${lead.business_name}".`;

  const { data: activity, error } = await supabase
    .from('activities')
    .insert({
      organisation_id: organisationId,
      campaign_id: lead.campaign_id,
      lead_id: lead.id,
      activity_type: d.activity_type,
      description,
      actor_id: user.id,
    })
    .select('*')
    .single();

  if (error || !activity) {
    return apiError(error?.message || 'Failed to record manual activity.', 500);
  }

  const nextStage = d.next_stage || option?.defaultStage;
  const leadUpdates: Record<string, unknown> = {
    last_activity_at: new Date().toISOString(),
  };
  if (nextStage) {
    leadUpdates.pipeline_stage = nextStage;
  }

  await supabase
    .from('leads')
    .update(leadUpdates)
    .eq('id', lead.id)
    .eq('organisation_id', organisationId);

  return NextResponse.json({ activity }, { status: 201 });
}
