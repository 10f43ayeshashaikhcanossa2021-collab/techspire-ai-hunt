import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { DiscoveryService } from '@/lib/services/DiscoveryService';
import { discoveryRunSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, discoveryRunSchema);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const service = new DiscoveryService(authRes.auth.db);
    const summary = await service.runOverpassDiscovery({
      organisationId: authRes.auth.organisationId,
      campaignId: bodyRes.data.campaign_id,
      actorId: authRes.auth.user.id,
      locationOverride: bodyRes.data.location_override,
      categoryOverride: bodyRes.data.category_override,
      keywordsOverride: bodyRes.data.keywords_override,
      maxRecordsOverride: bodyRes.data.max_records_override,
    });

    return NextResponse.json({ summary });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Discovery run failed.',
      400
    );
  }
}
