import { NextResponse } from 'next/server';
import { apiError, handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { PipelineService } from '@/lib/services/PipelineService';
import type { Campaign } from '@/types/domain';

export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const { id: campaignId } = await params;
  const db = authRes.auth.db;
  const orgId = authRes.auth.organisationId;
  const actorId = authRes.auth.user.id;

  try {
    const campaign = await db.getDoc<Campaign>('campaigns', campaignId);
    if (!campaign || campaign.organisation_id !== orgId) {
      return apiError('Campaign not found in your organisation.', 404);
    }

    if (campaign.status === 'paused' || campaign.status === 'archived') {
      return apiError(
        `Campaign "${campaign.name}" is ${campaign.status}. Resume the campaign before running the pipeline.`,
        400
      );
    }

    const pipeline = new PipelineService(db);
    const batch = await pipeline.runBatch({
      organisationId: orgId,
      campaign,
      actorId,
    });

    return NextResponse.json({
      success: !batch.cancelled,
      cancelled: batch.cancelled,
      job_id: batch.jobId,
      total_leads: batch.totalLeads,
      processed_count: batch.processedCount,
      remaining_count: batch.remainingCount,
      continuation_job_id: batch.continuationJobId,
      results: batch.results,
    });
  } catch (err) {
    return handleApiError('POST /api/campaigns/[id]/run-pipeline', err, 'Pipeline execution failed.', 400);
  }
}
