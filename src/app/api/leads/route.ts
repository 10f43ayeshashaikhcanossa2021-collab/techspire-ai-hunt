import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import {
  normalizeDomain,
  normalizePhone,
  normalizeWebsiteUrl,
} from '@/lib/utils/normalization';
import { leadCreateSchema } from '@/lib/validation/schemas';

export async function GET(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const campaignId = searchParams.get('campaign_id');
  const stage = searchParams.get('stage');
  const search = searchParams.get('search')?.trim().toLowerCase();

  let query = supabase
    .from('leads')
    .select('*')
    .eq('organisation_id', organisationId)
    .order('created_at', { ascending: false });

  if (campaignId && campaignId !== 'all') {
    query = query.eq('campaign_id', campaignId);
  }
  if (stage && stage !== 'all') {
    query = query.eq('pipeline_stage', stage);
  }

  const { data: leadsData, error } = await query;
  if (error) return apiError(error.message, 500);

  let leads = leadsData || [];
  if (search) {
    leads = leads.filter(
      (l) =>
        (l.business_name as string).toLowerCase().includes(search) ||
        (l.category as string).toLowerCase().includes(search) ||
        (l.city as string).toLowerCase().includes(search) ||
        ((l.website_url as string) || '').toLowerCase().includes(search)
    );
  }

  const leadIds = leads.map((l) => l.id as string);
  if (leadIds.length === 0) {
    return NextResponse.json({ leads: [] });
  }

  const [{ data: analyses }, { data: audits }, { data: campaigns }, { data: pitches }] =
    await Promise.all([
      supabase
        .from('ai_analyses')
        .select('*')
        .eq('organisation_id', organisationId)
        .in('lead_id', leadIds)
        .order('created_at', { ascending: false }),
      supabase
        .from('website_audits')
        .select('*')
        .eq('organisation_id', organisationId)
        .in('lead_id', leadIds)
        .order('audited_at', { ascending: false }),
      supabase
        .from('campaigns')
        .select('id, name, location, category, services')
        .eq('organisation_id', organisationId),
      supabase
        .from('sales_pitches')
        .select('*')
        .eq('organisation_id', organisationId)
        .in('lead_id', leadIds),
    ]);

  const latestAnalysis = new Map<string, unknown>();
  for (const a of analyses || []) {
    if (!latestAnalysis.has(a.lead_id as string)) {
      latestAnalysis.set(a.lead_id as string, a);
    }
  }

  const latestAudit = new Map<string, unknown>();
  for (const au of audits || []) {
    if (!latestAudit.has(au.lead_id as string)) {
      latestAudit.set(au.lead_id as string, au);
    }
  }

  const campaignMap = new Map<string, unknown>();
  for (const c of campaigns || []) {
    campaignMap.set(c.id as string, c);
  }

  const pitchMap = new Map<string, unknown[]>();
  for (const p of pitches || []) {
    const lid = p.lead_id as string;
    const list = pitchMap.get(lid) || [];
    list.push(p);
    pitchMap.set(lid, list);
  }

  const enriched = leads.map((l) => ({
    ...l,
    latest_analysis: latestAnalysis.get(l.id as string) || null,
    latest_audit: latestAudit.get(l.id as string) || null,
    campaign: campaignMap.get(l.campaign_id as string) || null,
    pitches: pitchMap.get(l.id as string) || [],
  }));

  return NextResponse.json({ leads: enriched });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, leadCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, organisationId, user } = authRes.auth;
  const d = bodyRes.data;

  const websiteUrl = normalizeWebsiteUrl(d.website_url);
  const { data: lead, error } = await supabase
    .from('leads')
    .insert({
      organisation_id: organisationId,
      campaign_id: d.campaign_id,
      business_name: d.business_name,
      category: d.category,
      address: d.address,
      locality: d.locality,
      city: d.city,
      state: d.state,
      country: d.country,
      website_url: websiteUrl,
      normalized_domain: normalizeDomain(websiteUrl),
      public_phone: d.public_phone || null,
      normalized_phone: normalizePhone(d.public_phone),
      public_email: d.public_email || null,
      status: 'new',
      pipeline_stage: 'New',
      last_activity_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (error || !lead) {
    return apiError(error?.message || 'Failed to save lead.', 500);
  }

  await supabase.from('lead_sources').insert({
    organisation_id: organisationId,
    lead_id: lead.id,
    source_name: d.source_name,
    source_url: d.source_url || null,
    evidence_type: 'manual_entry',
  });

  await supabase.from('activities').insert({
    organisation_id: organisationId,
    campaign_id: d.campaign_id,
    lead_id: lead.id,
    activity_type: 'lead_created',
    description: `Saved lead "${d.business_name}" manually.`,
    actor_id: user.id,
  });

  return NextResponse.json({ lead }, { status: 201 });
}
