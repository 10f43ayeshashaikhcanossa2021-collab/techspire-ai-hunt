import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { GeminiAnalysisService } from '@/lib/services/GeminiAnalysisService';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  try {
    const service = new GeminiAnalysisService(authRes.auth.db);
    const analysis = await service.analyseLead({
      organisationId: authRes.auth.organisationId,
      leadId: id,
      actorId: authRes.auth.user.id,
    });
    return NextResponse.json({ analysis });
  } catch (err) {
    return handleApiError('POST /api/leads/[id]/analyse', err, 'AI analysis failed.', 400);
  }
}
