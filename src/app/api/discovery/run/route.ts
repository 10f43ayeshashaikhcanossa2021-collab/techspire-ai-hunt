import { NextResponse } from 'next/server';
import { handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { DiscoveryService } from '@/lib/services/DiscoveryService';
import { discoveryRunSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, discoveryRunSchema);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const dbInfo =
      typeof authRes.auth.db.getDatabaseInfo === 'function'
        ? authRes.auth.db.getDatabaseInfo()
        : null;
    console.info('[POST /api/discovery/run] Starting discovery:', {
      uid: authRes.auth.user.id,
      emailVerified: authRes.auth.user.emailVerified,
      organisationId: authRes.auth.organisationId,
      campaignId: bodyRes.data.campaign_id,
      projectId: dbInfo?.projectId || null,
      databaseId: dbInfo?.databaseId || null,
    });

    const service = new DiscoveryService(authRes.auth.db);
    const summary = await service.runOverpassDiscovery({
      organisationId: authRes.auth.organisationId,
      campaignId: bodyRes.data.campaign_id,
      actorId: authRes.auth.user.id,
      locationOverride: bodyRes.data.location_override,
      categoryOverride: bodyRes.data.category_override,
      keywordsOverride: bodyRes.data.keywords_override,
      maxRecordsOverride: bodyRes.data.max_records_override,
      offset: bodyRes.data.offset,
    });

    return NextResponse.json({ summary });
  } catch (err) {
    return handleApiError('POST /api/discovery/run', err, 'Discovery run failed.', 400);
  }
}
