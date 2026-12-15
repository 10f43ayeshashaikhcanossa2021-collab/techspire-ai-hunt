import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { WebsiteResearchService } from '@/lib/services/WebsiteResearchService';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  try {
    const service = new WebsiteResearchService(authRes.auth.db);
    const audit = await service.auditLeadWebsite({
      organisationId: authRes.auth.organisationId,
      leadId: id,
      actorId: authRes.auth.user.id,
    });
    return NextResponse.json({ audit });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Website audit failed.',
      400
    );
  }
}
