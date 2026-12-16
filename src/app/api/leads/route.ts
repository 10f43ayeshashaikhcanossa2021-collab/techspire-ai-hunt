import { NextResponse } from 'next/server';
import { apiError, handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import {
  normalizeDomain,
  normalizePhone,
  normalizeWebsiteUrl,
} from '@/lib/utils/normalization';
import { leadCreateSchema } from '@/lib/validation/schemas';
import type {
  AiAnalysis,
  Campaign,
  Lead,
  SalesPitch,
  WebsiteAudit,
} from '@/types/domain';

interface EvidenceDoc extends WebsiteAudit {
  evidence_kind: string;
}

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const campaignId = searchParams.get('campaign_id');
  const stage = searchParams.get('stage');
  const search = searchParams.get('search')?.trim().toLowerCase();

  try {
    let leads = await db.listByOrg<Lead>('leads', organisationId, {
      orderBy: { field: 'created_at', direction: 'desc' },
    });

    if (campaignId && campaignId !== 'all') {
      leads = leads.filter((l) => l.campaign_id === campaignId);
    }
    if (stage && stage !== 'all') {
      leads = leads.filter((l) => l.pipeline_stage === stage);
    }
    if (search) {
      leads = leads.filter(
        (l) =>
          l.business_name.toLowerCase().includes(search) ||
          l.category.toLowerCase().includes(search) ||
          l.city.toLowerCase().includes(search) ||
          (l.website_url || '').toLowerCase().includes(search)
      );
    }

    if (leads.length === 0) {
      return NextResponse.json({ leads: [] });
    }

    const leadIdSet = new Set(leads.map((l) => l.id));

    const [analyses, evidenceDocs, campaigns, pitches] = await Promise.all([
      db.listByOrg<AiAnalysis>('ai_reports', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<EvidenceDoc>('research_evidence', organisationId, {
        where: { evidence_kind: 'website_audit' },
        orderBy: { field: 'audited_at', direction: 'desc' },
      }),
      db.listByOrg<Campaign>('campaigns', organisationId),
      db.listByOrg<SalesPitch>('pitch_drafts', organisationId),
    ]);

    const latestAnalysis = new Map<string, AiAnalysis>();
    for (const a of analyses) {
      if (leadIdSet.has(a.lead_id) && !latestAnalysis.has(a.lead_id)) {
        latestAnalysis.set(a.lead_id, a);
      }
    }

    const latestAudit = new Map<string, WebsiteAudit>();
    for (const au of evidenceDocs) {
      if (leadIdSet.has(au.lead_id) && !latestAudit.has(au.lead_id)) {
        latestAudit.set(au.lead_id, au);
      }
    }

    const campaignMap = new Map<string, Pick<Campaign, 'id' | 'name' | 'location' | 'category' | 'services'>>();
    for (const c of campaigns) {
      campaignMap.set(c.id, {
        id: c.id,
        name: c.name,
        location: c.location,
        category: c.category,
        services: c.services,
      });
    }

    const pitchMap = new Map<string, SalesPitch[]>();
    for (const p of pitches) {
      if (!leadIdSet.has(p.lead_id)) continue;
      const list = pitchMap.get(p.lead_id) || [];
      list.push(p);
      pitchMap.set(p.lead_id, list);
    }

    const enriched = leads.map((l) => ({
      ...l,
      latest_analysis: latestAnalysis.get(l.id) || null,
      latest_audit: latestAudit.get(l.id) || null,
      campaign: campaignMap.get(l.campaign_id) || null,
      pitches: pitchMap.get(l.id) || [],
    }));

    return NextResponse.json({ leads: enriched });
  } catch (err) {
    return handleApiError('GET /api/leads', err, 'Failed to load leads.');
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, leadCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId, user } = authRes.auth;
  const d = bodyRes.data;

  try {
    const campaign = await db.getDoc<Campaign>('campaigns', d.campaign_id);
    if (!campaign || campaign.organisation_id !== organisationId) {
      return apiError('Target campaign not found in your organisation.', 404);
    }

    const websiteUrl = normalizeWebsiteUrl(d.website_url);
    const normalizedDomain = normalizeDomain(websiteUrl);
    const normalizedPhone = normalizePhone(d.public_phone);
    const nowIso = new Date().toISOString();

    const business = await db.createDoc(
      'businesses',
      {
        organisation_id: organisationId,
        campaign_id: d.campaign_id,
        business_name: d.business_name.slice(0, 200),
        category: d.category.slice(0, 120),
        address: d.address.slice(0, 300),
        locality: d.locality.slice(0, 120),
        city: d.city.slice(0, 120),
        state: d.state.slice(0, 120),
        country: d.country.slice(0, 100),
        website_url: websiteUrl ? websiteUrl.slice(0, 500) : null,
        normalized_domain: normalizedDomain,
        public_phone: d.public_phone ? d.public_phone.slice(0, 60) : null,
        normalized_phone: normalizedPhone,
        public_email: d.public_email ? d.public_email.slice(0, 160) : null,
        source_name: d.source_name.slice(0, 120),
        source_url: d.source_url ? d.source_url.slice(0, 500) : null,
        source_identifier: null,
        evidence_type: 'manual_entry',
      },
      { hasUpdatedAt: false }
    );

    const hasContactOrLocationEvidence = Boolean(
      websiteUrl || d.public_phone || d.public_email || d.address
    );

    const lead = await db.createDoc<Lead>('leads', {
      organisation_id: organisationId,
      campaign_id: d.campaign_id,
      business_id: business.id,
      business_name: d.business_name.slice(0, 200),
      category: d.category.slice(0, 120),
      address: d.address.slice(0, 300),
      locality: d.locality.slice(0, 120),
      city: d.city.slice(0, 120),
      state: d.state.slice(0, 120),
      country: d.country.slice(0, 100),
      website_url: websiteUrl ? websiteUrl.slice(0, 500) : null,
      normalized_domain: normalizedDomain,
      public_phone: d.public_phone ? d.public_phone.slice(0, 60) : null,
      normalized_phone: normalizedPhone,
      public_email: d.public_email ? d.public_email.slice(0, 160) : null,
      source_provider: 'manual_entry',
      source_record_id: null,
      source_url: d.source_url ? d.source_url.slice(0, 500) : null,
      source_verified_at: nowIso,
      latitude: null,
      longitude: null,
      verification_status: hasContactOrLocationEvidence
        ? 'source_listed'
        : 'insufficient_evidence',
      status: 'new',
      pipeline_stage: 'New',
      notes: '',
      owner_id: null,
      service_interest: '',
      deal_value: null,
      lost_reason: '',
      last_activity_at: nowIso,
      next_followup_at: null,
    });

    await db.createDoc(
      'research_evidence',
      {
        organisation_id: organisationId,
        lead_id: lead.id,
        business_id: business.id,
        evidence_kind: 'source',
        source_name: d.source_name.slice(0, 120),
        source_url: d.source_url ? d.source_url.slice(0, 500) : null,
        source_identifier: null,
        evidence_type: 'manual_entry',
        collected_at: nowIso,
      },
      { hasUpdatedAt: false }
    );

    await db.createDoc(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: d.campaign_id,
        lead_id: lead.id,
        activity_type: 'lead_created',
        description: `Saved lead "${d.business_name}" manually.`,
        actor_id: user.id,
      },
      { hasUpdatedAt: false }
    );

    return NextResponse.json({ lead }, { status: 201 });
  } catch (err) {
    return handleApiError('POST /api/leads', err, 'Failed to save lead.');
  }
}
