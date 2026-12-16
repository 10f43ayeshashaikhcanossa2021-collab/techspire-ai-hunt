import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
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
    return handleApiError('POST /api/discovery/jobs/[jobId]/cancel', err, 'Failed to cancel job.');
  }
}
