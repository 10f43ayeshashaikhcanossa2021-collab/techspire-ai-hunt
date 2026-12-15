import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { leadUpdateSchema } from '@/lib/validation/schemas';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { supabase, organisationId } = authRes.auth;

  const { data: lead, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .eq('organisation_id', organisationId)
    .maybeSingle();

  if (error || !lead) {
    return apiError('Lead not found.', 404);
  }

  const [
    { data: campaign },
    { data: sources },
    { data: audits },
    { data: analyses },
    { data: pitches },
    { data: followups },
    { data: deals },
    { data: activities },
  ] = await Promise.all([
    supabase
      .from('campaigns')
      .select('*')
      .eq('id', lead.campaign_id)
      .eq('organisation_id', organisationId)
      .maybeSingle(),
    supabase
      .from('lead_sources')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('collected_at', { ascending: false }),
    supabase
      .from('website_audits')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('audited_at', { ascending: false }),
    supabase
      .from('ai_analyses')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false }),
    supabase
      .from('sales_pitches')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false }),
    supabase
      .from('followups')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('due_at', { ascending: true }),
    supabase
      .from('deals')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false }),
    supabase
      .from('activities')
      .select('*')
      .eq('lead_id', id)
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  return NextResponse.json({
    lead: {
      ...lead,
      campaign,
      sources: sources || [],
      latest_audit: audits?.[0] || null,
      latest_analysis: analyses?.[0] || null,
      pitches: pitches || [],
    },
    audits: audits || [],
    analyses: analyses || [],
    pitches: pitches || [],
    followups: followups || [],
    deals: deals || [],
    activities: activities || [],
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, leadUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { supabase, organisationId, user } = authRes.auth;

  const { data: existing } = await supabase
    .from('leads')
    .select('id, business_name, campaign_id, pipeline_stage')
    .eq('id', id)
    .eq('organisation_id', organisationId)
    .maybeSingle();

  if (!existing) {
    return apiError('Lead not found.', 404);
  }

  const { data: lead, error } = await supabase
    .from('leads')
    .update({
      ...bodyRes.data,
      last_activity_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('organisation_id', organisationId)
    .select('*')
    .single();

  if (error || !lead) {
    return apiError(error?.message || 'Failed to update lead.', 500);
  }

  if (
    bodyRes.data.pipeline_stage &&
    bodyRes.data.pipeline_stage !== existing.pipeline_stage
  ) {
    await supabase.from('activities').insert({
      organisation_id: organisationId,
      campaign_id: existing.campaign_id,
      lead_id: id,
      activity_type: 'stage_changed',
      description: `Moved "${existing.business_name}" from ${existing.pipeline_stage} to ${bodyRes.data.pipeline_stage}.`,
      actor_id: user.id,
    });
  }

  return NextResponse.json({ lead });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { error } = await authRes.auth.supabase
    .from('leads')
    .delete()
    .eq('id', id)
    .eq('organisation_id', authRes.auth.organisationId);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ deleted: true });
}
