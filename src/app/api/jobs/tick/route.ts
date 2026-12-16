import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { processOrgPendingJobs } from '@/lib/services/JobQueueProcessor';

export const maxDuration = 60;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization') || '';

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      schedule: 'daily',
      message:
        'Daily cron acknowledged. User-scoped Firestore REST jobs execute on demand via authenticated user sessions.',
    });
  }

  if (authHeader.startsWith('Bearer ')) {
    const authRes = await requireApiAuth(request);
    if (!authRes.ok) return authRes.response;

    try {
      const { processed, skippedBackoffCount, recoveredStaleCount } =
        await processOrgPendingJobs(authRes.auth);
      return NextResponse.json({
        success: true,
        processed_count: processed.length,
        skipped_backoff_count: skippedBackoffCount,
        recovered_stale_count: recoveredStaleCount,
        processed,
      });
    } catch (err) {
      return handleApiError('GET /api/jobs/tick', err, 'Job tick failed.');
    }
  }

  if (cronSecret) {
    return apiError('Unauthorized cron request.', 401);
  }

  return NextResponse.json({
    ok: true,
    skipped: true,
    schedule: 'daily',
    message:
      'No user session provided. Use POST /api/jobs/tick with user Bearer token or configure CRON_SECRET.',
  });
}

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  try {
    const { processed, skippedBackoffCount, recoveredStaleCount } =
      await processOrgPendingJobs(authRes.auth);
    return NextResponse.json({
      success: true,
      processed_count: processed.length,
      skipped_backoff_count: skippedBackoffCount,
      recovered_stale_count: recoveredStaleCount,
      processed,
    });
  } catch (err) {
    return handleApiError('POST /api/jobs/tick', err, 'Job tick failed.');
  }
}
