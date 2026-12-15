import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { proposalCreateSchema } from '@/lib/validation/schemas';
import type { Deal, Proposal } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  try {
    const proposals = await authRes.auth.db.listByOrg<Proposal>(
      'proposals',
      authRes.auth.organisationId,
      {
        orderBy: { field: 'created_at', direction: 'desc' },
      }
    );

    return NextResponse.json({ proposals });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load proposals.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, proposalCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId } = authRes.auth;

  try {
    const deal = await db.getDoc<Deal>('deals', bodyRes.data.deal_id);
    if (!deal || deal.organisation_id !== organisationId) {
      return apiError('Deal not found.', 404);
    }

    const proposal = await db.createDoc<Proposal>('proposals', {
      ...bodyRes.data,
      organisation_id: organisationId,
      document_url: bodyRes.data.document_url || null,
    });

    return NextResponse.json({ proposal }, { status: 201 });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to save proposal.', 500);
  }
}
