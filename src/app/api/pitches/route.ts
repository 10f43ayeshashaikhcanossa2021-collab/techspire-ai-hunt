import { NextResponse } from 'next/server';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { pitchGenerateSchema } from '@/lib/validation/schemas';
import type { Lead, SalesPitch, SalesPitchVersion } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, organisationId } = authRes.auth;
  const { searchParams } = new URL(request.url);
  const leadId = searchParams.get('lead_id');

  try {
    const pitches = await db.listByOrg<SalesPitch>('pitch_drafts', organisationId, {
      where: leadId ? { lead_id: leadId } : undefined,
      orderBy: { field: 'updated_at', direction: 'desc' },
    });

    if (pitches.length === 0) {
      return NextResponse.json({ pitches: [] });
    }

    const pitchIdSet = new Set(pitches.map((p) => p.id));
    const leadIdSet = new Set(pitches.map((p) => p.lead_id));

    const [versions, leads] = await Promise.all([
      db.listByOrg<SalesPitchVersion>('message_drafts', organisationId, {
        orderBy: { field: 'version_number', direction: 'desc' },
      }),
      db.listByOrg<Lead>('leads', organisationId),
    ]);

    const versionsByPitch = new Map<string, SalesPitchVersion[]>();
    for (const v of versions) {
      if (!pitchIdSet.has(v.pitch_id)) continue;
      const list = versionsByPitch.get(v.pitch_id) || [];
      list.push(v);
      versionsByPitch.set(v.pitch_id, list);
    }

    const leadMap = new Map<
      string,
      Pick<Lead, 'id' | 'business_name' | 'category' | 'city' | 'website_url' | 'public_phone' | 'public_email'>
    >();
    for (const l of leads) {
      if (!leadIdSet.has(l.id)) continue;
      leadMap.set(l.id, {
        id: l.id,
        business_name: l.business_name,
        category: l.category,
        city: l.city,
        website_url: l.website_url,
        public_phone: l.public_phone,
        public_email: l.public_email,
      });
    }

    const enriched = pitches.map((p) => ({
      ...p,
      versions: versionsByPitch.get(p.id) || [],
      lead: leadMap.get(p.lead_id) || null,
    }));

    return NextResponse.json({ pitches: enriched });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Failed to load pitches.', 500);
  }
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, pitchGenerateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const service = new PitchGenerationService(authRes.auth.db);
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
