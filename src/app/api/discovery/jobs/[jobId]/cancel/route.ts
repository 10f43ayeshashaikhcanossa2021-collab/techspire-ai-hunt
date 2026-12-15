import { NextResponse } from 'next/server';
import { apiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { JobRunnerService } from '@/lib/services/JobRunnerService';

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { jobId } = await context.params;
  try {
    const runner = new JobRunnerService(authRes.auth.db);
    await runner.cancelJob(authRes.auth.organisationId, jobId);
    return NextResponse.json({ cancelled: true });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Failed to cancel job.',
      500
    );
  }
}
