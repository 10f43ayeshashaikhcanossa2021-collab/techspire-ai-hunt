import { NextResponse } from 'next/server';
import { MANUAL_ACTIVITY_OPTIONS } from '@/lib/constants';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { manualActivitySchema } from '@/lib/validation/schemas';
import type { Activity, Lead } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { searchParams } = new URL(request.url);
  const leadId = searchParams.get('lead_id');

  try {
    const activities = await authRes.auth.db.listByOrg<Activity>(
      'activities',
      authRes.auth.organisationId,
      {
        where: leadId ? { lead_id: leadId } : undefined,
        orderBy: { field: 'created_at', direction: 'desc' },
      }
    );

    return NextResponse.json({ activities: activities.slice(0, 50) });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load activities.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, manualActivitySchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId, user } = authRes.auth;
  const d = bodyRes.data;

  try {
    const lead = await db.getDoc<Lead>('leads', d.lead_id);
    if (!lead || lead.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    const option = MANUAL_ACTIVITY_OPTIONS.find((o) => o.type === d.activity_type);
    const label = option?.label || d.activity_type.replace(/_/g, ' ');
    const description = (
      d.notes
        ? `${label} for "${lead.business_name}": ${d.notes}`
        : `${label} for "${lead.business_name}".`
    ).slice(0, 1200);

    const activity = await db.createDoc<Activity>(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: lead.campaign_id,
        lead_id: lead.id,
        activity_type: d.activity_type,
        description,
        actor_id: user.id,
      },
      { hasUpdatedAt: false }
    );

    const nextStage = d.next_stage || option?.defaultStage;
    const leadUpdates: Record<string, unknown> = {
      last_activity_at: new Date().toISOString(),
    };
    if (nextStage) {
      leadUpdates.pipeline_stage = nextStage;
    }

    await db.patchDoc('leads', lead.id, leadUpdates);

    return NextResponse.json({ activity }, { status: 201 });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Failed to record manual activity.',
      500
    );
  }
}
