import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';
import type { DiscoveryJob } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { searchParams } = new URL(request.url);
  const campaignId = searchParams.get('campaign_id');

  try {
    const jobs = await authRes.auth.db.listByOrg<DiscoveryJob>(
      'research_jobs',
      authRes.auth.organisationId,
      {
        where: campaignId ? { campaign_id: campaignId } : undefined,
        orderBy: { field: 'created_at', direction: 'desc' },
      }
    );

    return NextResponse.json({ jobs: jobs.slice(0, 50) });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load discovery jobs.', 500);
  }
}
