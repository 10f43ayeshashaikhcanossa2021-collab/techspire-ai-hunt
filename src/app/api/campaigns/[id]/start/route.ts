import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import type { Campaign } from '@/types/domain';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  const { db, organisationId, user } = authRes.auth;

  try {
    const existing = await db.getDoc<Campaign>('campaigns', id);
    if (!existing || existing.organisation_id !== organisationId) {
      return apiError('Campaign not found.', 404);
    }

    const campaign = await db.patchDoc<Campaign>('campaigns', id, {
      status: 'active',
    });

    await db.createDoc(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: id,
        lead_id: null,
        activity_type: 'campaign_started',
        description: `Activated campaign "${campaign.name}".`,
        actor_id: user.id,
      },
      { hasUpdatedAt: false }
    );

    return NextResponse.json({ campaign });
  } catch (err) {
    return handleApiError('POST /api/campaigns/[id]/start', err, 'Failed to start campaign.');
  }
}
