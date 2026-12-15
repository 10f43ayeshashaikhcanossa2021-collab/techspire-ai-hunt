import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { dealCreateSchema } from '@/lib/validation/schemas';

export async function GET() {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, organisationId } = authRes.auth;

  const [{ data: deals, error }, { data: proposals }] = await Promise.all([
    supabase
      .from('deals')
      .select('*')
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false }),
    supabase
      .from('proposals')
      .select('*')
      .eq('organisation_id', organisationId)
      .order('created_at', { ascending: false }),
  ]);

  if (error) return apiError(error.message, 500);

  const leadIds = Array.from(new Set((deals || []).map((d) => d.lead_id as string)));
  const leadMap = new Map<string, unknown>();

  if (leadIds.length > 0) {
    const { data: leads } = await supabase
      .from('leads')
      .select('id, business_name, category, city')
      .eq('organisation_id', organisationId)
      .in('id', leadIds);
    for (const l of leads || []) {
      leadMap.set(l.id as string, l);
    }
  }

  const proposalsByDeal = new Map<string, unknown[]>();
  for (const p of proposals || []) {
    const did = p.deal_id as string;
    const list = proposalsByDeal.get(did) || [];
    list.push(p);
    proposalsByDeal.set(did, list);
  }

  const enriched = (deals || []).map((d) => ({
    ...d,
    lead: leadMap.get(d.lead_id as string) || null,
    proposals: proposalsByDeal.get(d.id as string) || [],
  }));

  return NextResponse.json({ deals: enriched });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, dealCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, organisationId, user } = authRes.auth;
  const { data: deal, error } = await supabase
    .from('deals')
    .insert({
      organisation_id: organisationId,
      lead_id: bodyRes.data.lead_id,
      stage: bodyRes.data.stage,
      value: bodyRes.data.value,
      currency: bodyRes.data.currency,
      expected_close_date: bodyRes.data.expected_close_date || null,
      owner_id: user.id,
    })
    .select('*')
    .single();

  if (error || !deal) {
    return apiError(error?.message || 'Failed to create deal.', 500);
  }

  await supabase.from('activities').insert({
    organisation_id: organisationId,
    lead_id: bodyRes.data.lead_id,
    activity_type: 'deal_created',
    description: `Created deal (${bodyRes.data.currency} ${bodyRes.data.value}) at stage "${bodyRes.data.stage}".`,
    actor_id: user.id,
  });

  return NextResponse.json({ deal }, { status: 201 });
}
