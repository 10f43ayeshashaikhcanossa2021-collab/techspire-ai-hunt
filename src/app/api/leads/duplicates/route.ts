import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import type { DuplicateDecision } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  try {
    const decisions = await authRes.auth.db.listByOrg<DuplicateDecision>(
      'duplicate_decisions',
      authRes.auth.organisationId,
      {
        orderBy: { field: 'created_at', direction: 'desc' },
      }
    );

    return NextResponse.json({ decisions: decisions.slice(0, 50) });
  } catch (err) {
    return handleApiError('GET /api/leads/duplicates', err, 'Failed to load duplicates.');
  }
}
