import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';

export async function GET() {
  const authRes = await requireApiAuth();
  if (!authRes.ok) return authRes.response;

  const { data, error } = await authRes.auth.supabase
    .from('duplicate_decisions')
    .select('*')
    .eq('organisation_id', authRes.auth.organisationId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return apiError(error.message, 500);
  return NextResponse.json({ decisions: data || [] });
}
