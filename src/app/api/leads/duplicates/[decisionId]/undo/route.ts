import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { DeduplicationService } from '@/lib/services/DeduplicationService';

export async function POST(
  request: Request,
  context: { params: Promise<{ decisionId: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { decisionId } = await context.params;
  try {
    const result = await DeduplicationService.undoDecision(
      authRes.auth.db,
      authRes.auth.organisationId,
      decisionId,
      authRes.auth.user.id
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(
      'POST /api/leads/duplicates/[decisionId]/undo',
      err,
      'Failed to undo duplicate merge.',
      400
    );
  }
}
