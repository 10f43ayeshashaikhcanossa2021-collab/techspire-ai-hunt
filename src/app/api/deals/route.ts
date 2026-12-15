import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { dealCreateSchema } from '@/lib/validation/schemas';
import type { Deal, Lead, Proposal } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId } = authRes.auth;

  try {
    const [deals, proposals, leads] = await Promise.all([
      db.listByOrg<Deal>('deals', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Proposal>('proposals', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      db.listByOrg<Lead>('leads', organisationId),
    ]);

    const leadMap = new Map<string, Pick<Lead, 'id' | 'business_name' | 'category' | 'city'>>();
    for (const l of leads) {
      leadMap.set(l.id, {
        id: l.id,
        business_name: l.business_name,
        category: l.category,
        city: l.city,
      });
    }

    const proposalsByDeal = new Map<string, Proposal[]>();
    for (const p of proposals) {
      const list = proposalsByDeal.get(p.deal_id) || [];
      list.push(p);
      proposalsByDeal.set(p.deal_id, list);
    }

    const enriched = deals.map((d) => ({
      ...d,
      lead: leadMap.get(d.lead_id) || null,
      proposals: proposalsByDeal.get(d.id) || [],
    }));

    return NextResponse.json({ deals: enriched });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load deals.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, dealCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId, user } = authRes.auth;

  try {
    const lead = await db.getDoc<Lead>('leads', bodyRes.data.lead_id);
    if (!lead || lead.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    const deal = await db.createDoc<Deal>('deals', {
      organisation_id: organisationId,
      lead_id: bodyRes.data.lead_id,
      stage: bodyRes.data.stage,
      value: bodyRes.data.value,
      currency: bodyRes.data.currency,
      expected_close_date: bodyRes.data.expected_close_date || null,
      owner_id: user.id,
    });

    await db.createDoc(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: lead.campaign_id,
        lead_id: bodyRes.data.lead_id,
        activity_type: 'deal_created',
        description: `Created deal (${bodyRes.data.currency} ${bodyRes.data.value}) at stage "${bodyRes.data.stage}".`,
        actor_id: user.id,
      },
      { hasUpdatedAt: false }
    );

    return NextResponse.json({ deal }, { status: 201 });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to create deal.', 500);
  }
}
