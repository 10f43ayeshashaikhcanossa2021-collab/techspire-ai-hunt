import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { followupCreateSchema } from '@/lib/validation/schemas';
import type { Followup, Lead } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId } = authRes.auth;

  try {
    const [followups, leads] = await Promise.all([
      db.listByOrg<Followup>('follow_ups', organisationId, {
        orderBy: { field: 'due_at', direction: 'asc' },
      }),
      db.listByOrg<Lead>('leads', organisationId),
    ]);

    const leadMap = new Map<
      string,
      Pick<Lead, 'id' | 'business_name' | 'pipeline_stage' | 'public_phone' | 'website_url'>
    >();
    for (const l of leads) {
      leadMap.set(l.id, {
        id: l.id,
        business_name: l.business_name,
        pipeline_stage: l.pipeline_stage,
        public_phone: l.public_phone,
        website_url: l.website_url,
      });
    }

    const now = Date.now();
    const enriched = followups.map((f) => {
      const dueMs = new Date(f.due_at).getTime();
      const computedStatus: Followup['status'] =
        f.status === 'completed'
          ? 'completed'
          : dueMs < now
          ? 'overdue'
          : 'due';
      return {
        ...f,
        status: computedStatus,
        lead: leadMap.get(f.lead_id) || null,
      };
    });

    return NextResponse.json({ followups: enriched });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load follow-ups.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, followupCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, organisationId, user } = authRes.auth;

  try {
    const lead = await db.getDoc<Lead>('leads', bodyRes.data.lead_id);
    if (!lead || lead.organisation_id !== organisationId) {
      return apiError('Lead not found.', 404);
    }

    const dueMs = new Date(bodyRes.data.due_at).getTime();
    const initialStatus = dueMs < Date.now() ? 'overdue' : 'due';

    const followup = await db.createDoc<Followup>('follow_ups', {
      organisation_id: organisationId,
      lead_id: bodyRes.data.lead_id,
      due_at: bodyRes.data.due_at,
      status: initialStatus,
      assigned_to: user.id,
      notes: bodyRes.data.notes.slice(0, 1000),
    });

    await db.patchDoc('leads', bodyRes.data.lead_id, {
      next_followup_at: bodyRes.data.due_at,
    });

    return NextResponse.json({ followup }, { status: 201 });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to schedule follow-up.', 500);
  }
}
