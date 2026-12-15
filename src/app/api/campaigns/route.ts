import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { campaignCreateSchema } from '@/lib/validation/schemas';
import type { Campaign, Lead } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');

  try {
    const [allCampaigns, leads] = await Promise.all([
      db.listByOrg<Campaign>('campaigns', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Pick<Lead, 'id' | 'campaign_id'>>('leads', organisationId),
    ]);

    const campaigns =
      status && status !== 'all'
        ? allCampaigns.filter((c) => c.status === status)
        : allCampaigns;

    const countMap = new Map<string, number>();
    for (const row of leads) {
      countMap.set(row.campaign_id, (countMap.get(row.campaign_id) || 0) + 1);
    }

    const enriched = campaigns.map((c) => ({
      ...c,
      lead_count: countMap.get(c.id) || 0,
    }));

    return NextResponse.json({ campaigns: enriched });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load campaigns.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, campaignCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId, user } = authRes.auth;

  try {
    const campaign = await db.createDoc<Campaign>('campaigns', {
      ...bodyRes.data,
      organisation_id: organisationId,
      created_by: user.id,
    });

    await db.createDoc(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: campaign.id,
        lead_id: null,
        activity_type: 'campaign_created',
        description: `Created campaign "${campaign.name}" targeting ${campaign.category} in ${campaign.location}.`,
        actor_id: user.id,
      },
      { hasUpdatedAt: false }
    );

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to create campaign.', 500);
  }
}
