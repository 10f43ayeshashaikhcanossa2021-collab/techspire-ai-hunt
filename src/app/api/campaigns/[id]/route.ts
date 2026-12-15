import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { cascadeDeleteCampaign } from '@/lib/server/cascadeDelete';
import { campaignUpdateSchema } from '@/lib/validation/schemas';
import type { Activity, Campaign, DiscoveryJob, Lead } from '@/types/domain';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const campaign = await db.getDoc<Campaign>('campaigns', id);
    if (!campaign || campaign.organisation_id !== organisationId) {
      return apiError('Campaign not found.', 404);
    }

    const [leads, jobs, activities] = await Promise.all([
      db.listByOrg<Lead>('leads', organisationId, {
        where: { campaign_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<DiscoveryJob>('research_jobs', organisationId, {
        where: { campaign_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Activity>('activities', organisationId, {
        where: { campaign_id: id },
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
    ]);

    return NextResponse.json({
      campaign,
      leads,
      jobs: jobs.slice(0, 10),
      activities: activities.slice(0, 15),
    });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load campaign.', 500);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, campaignUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { id } = await context.params;
  const { db, organisationId } = authRes.auth;

  try {
    const existing = await db.getDoc<Campaign>('campaigns', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Campaign not found.', 404);
    }

    const campaign = await db.patchDoc<Campaign>(
      'campaigns',
      id,
      bodyRes.data as Record<string, unknown>
    );
    return NextResponse.json({ campaign });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to update campaign.', 500);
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
    const existing = await db.getDoc<Campaign>('campaigns', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Campaign not found.', 404);
    }

    await cascadeDeleteCampaign(db, organisationId, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to delete campaign.', 500);
  }
}
