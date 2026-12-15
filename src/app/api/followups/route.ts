import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { followupCreateSchema } from '@/lib/validation/schemas';

export async function GET() {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, organisationId } = authRes.auth;

  const { data: followups, error } = await supabase
    .from('followups')
    .select('*')
    .eq('organisation_id', organisationId)
    .order('due_at', { ascending: true });

  if (error) return apiError(error.message, 500);

  const leadIds = Array.from(new Set((followups || []).map((f) => f.lead_id as string)));
  const leadMap = new Map<string, unknown>();

  if (leadIds.length > 0) {
    const { data: leads } = await supabase
      .from('leads')
      .select('id, business_name, pipeline_stage, public_phone, website_url')
      .eq('organisation_id', organisationId)
      .in('id', leadIds);
    for (const l of leads || []) {
      leadMap.set(l.id as string, l);
    }
  }

  const now = Date.now();
  const enriched = (followups || []).map((f) => {
    const dueMs = new Date(f.due_at as string).getTime();
    const computedStatus =
      f.status === 'completed'
        ? 'completed'
        : dueMs < now
        ? 'overdue'
        : 'due';
    return {
      ...f,
      status: computedStatus,
      lead: leadMap.get(f.lead_id as string) || null,
    };
  });

  return NextResponse.json({ followups: enriched });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, followupCreateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, organisationId, user } = authRes.auth;
  const dueMs = new Date(bodyRes.data.due_at).getTime();
  const initialStatus = dueMs < Date.now() ? 'overdue' : 'due';

  const { data: followup, error } = await supabase
    .from('followups')
    .insert({
      organisation_id: organisationId,
      lead_id: bodyRes.data.lead_id,
      due_at: bodyRes.data.due_at,
      status: initialStatus,
      assigned_to: user.id,
      notes: bodyRes.data.notes,
    })
    .select('*')
    .single();

  if (error || !followup) {
    return apiError(error?.message || 'Failed to schedule follow-up.', 500);
  }

  await supabase
    .from('leads')
    .update({ next_followup_at: bodyRes.data.due_at })
    .eq('id', bodyRes.data.lead_id)
    .eq('organisation_id', organisationId);

  return NextResponse.json({ followup }, { status: 201 });
}
