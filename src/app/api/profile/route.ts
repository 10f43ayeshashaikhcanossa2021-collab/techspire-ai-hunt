import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { profileUpdateSchema } from '@/lib/validation/schemas';

export async function GET() {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { supabase, user, organisationId } = authRes.auth;

  const [{ data: profile }, { data: organisation }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase.from('organisations').select('*').eq('id', organisationId).single(),
  ]);

  return NextResponse.json({
    user: { id: user.id, email: user.email },
    profile,
    organisation,
  });
}

export async function PATCH(request: Request) {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, profileUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { supabase, user, organisationId } = authRes.auth;

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .update({ display_name: bodyRes.data.display_name })
    .eq('id', user.id)
    .eq('organisation_id', organisationId)
    .select('*')
    .single();

  if (profErr) return apiError(profErr.message, 500);

  let organisation = null;
  if (bodyRes.data.organisation_name) {
    const { data: orgData, error: orgErr } = await supabase
      .from('organisations')
      .update({ name: bodyRes.data.organisation_name })
      .eq('id', organisationId)
      .select('*')
      .single();
    if (orgErr) return apiError(orgErr.message, 500);
    organisation = orgData;
  } else {
    const { data: orgData } = await supabase
      .from('organisations')
      .select('*')
      .eq('id', organisationId)
      .single();
    organisation = orgData;
  }

  return NextResponse.json({ profile, organisation });
}
