import { NextResponse } from 'next/server';
import { handleApiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { profileUpdateSchema } from '@/lib/validation/schemas';
import type { Organisation, Profile } from '@/types/domain';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { db, user, organisationId } = authRes.auth;

  try {
    const [profile, organisation] = await Promise.all([
      db.getDoc<Profile>('profiles', user.id),
      db.getDoc<Organisation>('organisations', organisationId),
    ]);

    return NextResponse.json({
      user: { id: user.id, email: user.email },
      profile,
      organisation,
    });
  } catch (err) {
    return handleApiError('GET /api/profile', err, 'Failed to load profile.');
  }
}

export async function PATCH(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, profileUpdateSchema);
  if (!bodyRes.ok) return bodyRes.response;

  const { db, user, organisationId } = authRes.auth;

  try {
    const [profile] = await Promise.all([
      db.patchDoc<Profile>('profiles', user.id, {
        display_name: bodyRes.data.display_name.slice(0, 120),
      }),
      db
        .patchDoc('users', user.id, {
          display_name: bodyRes.data.display_name.slice(0, 120),
        })
        .catch(() => null),
    ]);

    let organisation: Organisation | null = null;
    if (bodyRes.data.organisation_name) {
      organisation = await db.patchDoc<Organisation>(
        'organisations',
        organisationId,
        {
          name: bodyRes.data.organisation_name.slice(0, 120),
        }
      );
    } else {
      organisation = await db.getDoc<Organisation>('organisations', organisationId);
    }

    return NextResponse.json({ profile, organisation });
  } catch (err) {
    return handleApiError('PATCH /api/profile', err, 'Failed to update profile.');
  }
}
