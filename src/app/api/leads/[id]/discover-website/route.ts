import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { WebsiteDiscoveryService } from '@/lib/services/WebsiteDiscoveryService';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  try {
    const service = new WebsiteDiscoveryService(authRes.auth.db);
    const result = await service.discoverAndVerifyForLead({
      organisationId: authRes.auth.organisationId,
      leadId: id,
      actorId: authRes.auth.user.id,
    });
    return NextResponse.json({
      lead: result.lead,
      discovery: result.discovery,
      evidence: result.evidence,
    });
  } catch (err) {
    return handleApiError(
      'POST /api/leads/[id]/discover-website',
      err,
      'Website discovery failed.',
      400
    );
  }
}
