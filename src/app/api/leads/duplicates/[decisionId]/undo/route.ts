import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { DeduplicationService } from '@/lib/services/DeduplicationService';

export async function POST(
  _request: Request,
  context: { params: Promise<{ decisionId: string }> }
) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { decisionId } = await context.params;
  try {
    const result = await DeduplicationService.undoDecision(
      authRes.auth.supabase,
      authRes.auth.organisationId,
      decisionId,
      authRes.auth.user.id
    );
    return NextResponse.json(result);
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Failed to undo duplicate merge.',
      400
    );
  }
}
