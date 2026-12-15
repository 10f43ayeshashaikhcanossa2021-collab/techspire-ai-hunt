import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { pitchGenerateSchema } from '@/lib/validation/schemas';

export async function GET(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const leadId = searchParams.get('lead_id');

  let query = supabase
    .from('sales_pitches')
    .select('*')
    .eq('organisation_id', organisationId)
    .order('updated_at', { ascending: false });

  if (leadId) query = query.eq('lead_id', leadId);

  const { data: pitches, error } = await query;
  if (error) return apiError(error.message, 500);

  const pitchIds = (pitches || []).map((p) => p.id as string);
  const leadIds = Array.from(new Set((pitches || []).map((p) => p.lead_id as string)));

  const [{ data: versions }, { data: leads }] = await Promise.all([
    pitchIds.length > 0
      ? supabase
          .from('sales_pitch_versions')
          .select('*')
          .eq('organisation_id', organisationId)
          .in('pitch_id', pitchIds)
          .order('version_number', { ascending: false })
      : Promise.resolve({ data: [] }),
    leadIds.length > 0
      ? supabase
          .from('leads')
          .select('id, business_name, category, city, website_url, public_phone, public_email')
          .eq('organisation_id', organisationId)
          .in('id', leadIds)
      : Promise.resolve({ data: [] }),
  ]);

  const versionsByPitch = new Map<string, unknown[]>();
  for (const v of versions || []) {
    const pid = v.pitch_id as string;
    const list = versionsByPitch.get(pid) || [];
    list.push(v);
    versionsByPitch.set(pid, list);
  }

  const leadMap = new Map<string, unknown>();
  for (const l of leads || []) {
    leadMap.set(l.id as string, l);
  }

  const enriched = (pitches || []).map((p) => ({
    ...p,
    versions: versionsByPitch.get(p.id as string) || [],
    lead: leadMap.get(p.lead_id as string) || null,
  }));

  return NextResponse.json({ pitches: enriched });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, pitchGenerateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const service = new PitchGenerationService(authRes.auth.supabase);
    const pitches = await service.generatePitchesForLead({
      organisationId: authRes.auth.organisationId,
      leadId: bodyRes.data.lead_id,
      actorId: authRes.auth.user.id,
      styles: bodyRes.data.styles,
    });
    return NextResponse.json({ pitches }, { status: 201 });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Failed to generate sales pitches.',
      400
    );
  }
}
