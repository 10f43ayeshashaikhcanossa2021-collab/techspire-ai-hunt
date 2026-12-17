import { NextResponse } from 'next/server';
import { apiError, handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { cascadeDeleteLead } from '@/lib/server/cascadeDelete';
import { leadUpdateSchema } from '@/lib/validation/schemas';
import type {
  Activity,
  AiAnalysis,
  Campaign,
  Deal,
  Followup,
  Lead,
  LeadSource,
  SalesPitch,
  WebsiteAudit,
  WebsiteDiscoveryEvidence,
} from '@/types/domain';

interface EvidenceUnionDoc extends Partial<LeadSource>, Partial<WebsiteAudit> {
  id: string;
  organisation_id: string;
  lead_id: string;
  evidence_kind: 'source' | 'website_audit' | 'website_discovery';
  collected_at?: string;
  audited_at?: string;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const lead = await db.getDoc<Lead>('leads', id);
    if (!lead || lead.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    const [
      campaign,
      evidenceDocs,
      analyses,
      pitches,
      followups,
      deals,
      activities,
    ] = await Promise.all([
      db.getDoc<Campaign>('campaigns', lead.campaign_id),
      db.listByOrg<EvidenceUnionDoc>('research_evidence', organisationId, {
        where: { lead_id: id },
      }),
      db.listByOrg<AiAnalysis>('ai_reports', organisationId, {
        where: { lead_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<SalesPitch>('pitch_drafts', organisationId, {
        where: { lead_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Followup>('follow_ups', organisationId, {
        where: { lead_id: id },
        orderBy: { field: 'due_at', direction: 'asc' },
      }),
      db.listByOrg<Deal>('deals', organisationId, {
        where: { lead_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Activity>('activities', organisationId, {
        where: { lead_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
    ]);

    const sources = evidenceDocs
      .filter((e) => e.evidence_kind === 'source')
      .sort((a, b) => (b.collected_at || '').localeCompare(a.collected_at || ''));

    const audits = evidenceDocs
      .filter((e) => e.evidence_kind === 'website_audit')
      .sort((a, b) => (b.audited_at || '').localeCompare(a.audited_at || '')) as unknown as WebsiteAudit[];

    const websiteDiscoveries = evidenceDocs
      .filter((e) => e.evidence_kind === 'website_discovery')
      .sort((a, b) => (b.audited_at || '').localeCompare(a.audited_at || '')) as unknown as WebsiteDiscoveryEvidence[];

    return NextResponse.json({
      lead: {
        ...lead,
        campaign: campaign && campaign.organisation_id === organisationId ? campaign : null,
        sources,
        latest_audit: audits[0] || null,
        latest_website_discovery: websiteDiscoveries[0] || null,
        latest_analysis: analyses[0] || null,
        pitches,
      },
      audits,
      website_discoveries: websiteDiscoveries,
      analyses,
      pitches,
      followups,
      deals,
      activities: activities.slice(0, 25),
    });
  } catch (err) {
    return handleApiError('GET /api/leads/[id]', err, 'Failed to load lead.');
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, leadUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { db, organisationId, user } = authRes.auth;

  try {
    const existing = await db.getDoc<Lead>('leads', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    const lead = await db.patchDoc<Lead>('leads', id, {
      ...(bodyRes.data as Record<string, unknown>),
      last_activity_at: new Date().toISOString(),
    });

    if (
      bodyRes.data.pipeline_stage &&
      bodyRes.data.pipeline_stage !== existing.pipeline_stage
    ) {
      await db.createDoc(
        'activities',
        {
          organisation_id: organisationId,
          campaign_id: existing.campaign_id,
          lead_id: id,
          activity_type: 'stage_changed',
          description: `Moved "${existing.business_name}" from ${existing.pipeline_stage} to ${bodyRes.data.pipeline_stage}.`,
          actor_id: user.id,
        },
        { hasUpdatedAt: false }
      );
    }

    return NextResponse.json({ lead });
  } catch (err) {
    return handleApiError('PATCH /api/leads/[id]', err, 'Failed to update lead.');
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Lead>('leads', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    await cascadeDeleteLead(db, organisationId, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError('DELETE /api/leads/[id]', err, 'Failed to delete lead.');
  }
}
