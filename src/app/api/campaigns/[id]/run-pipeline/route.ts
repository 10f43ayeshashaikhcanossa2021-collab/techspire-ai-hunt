import { NextResponse } from 'next/server';
import { requireApiAuth, apiError } from '@/lib/server/apiHelpers';
import { JobRunnerService } from '@/lib/services/JobRunnerService';
import { WebsiteResearchService } from '@/lib/services/WebsiteResearchService';
import { GeminiAnalysisService } from '@/lib/services/GeminiAnalysisService';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import type { Campaign, Lead } from '@/types/domain';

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

    // Fetch leads for this campaign
    const leads = await db.listByOrg<Lead>('leads', orgId, {
      where: { campaign_id: campaignId },
      limit: 20,
    });

    if (leads.length === 0) {
      return apiError('No leads found in this campaign. Discover or import leads first.', 400);
    }

    const jobRunner = new JobRunnerService(db);
    const researchService = new WebsiteResearchService(db);
    const analysisService = new GeminiAnalysisService(db);
    const pitchService = new PitchGenerationService(db);

    const job = await jobRunner.createJob({
      organisationId: orgId,
      campaignId: campaign.id,
      jobType: 'discovery',
      queryParams: { pipeline: true, leadCount: leads.length },
      totalItems: leads.length,
      createdBy: actorId,
    });

    await jobRunner.markRunning(orgId, job.id);

    const leadResults: Array<{
      leadId: string;
      businessName: string;
      status: 'success' | 'partial' | 'failed';
      auditDone: boolean;
      analysisDone: boolean;
      pitchesDone: boolean;
      error?: string;
    }> = [];

    let processedCount = 0;

    for (const lead of leads) {
      // Check cancellation or paused campaign mid-run
      const isStopped = await jobRunner.isJobCancelledOrCampaignPaused(orgId, job.id, campaign.id);
      if (isStopped) {
        await jobRunner.cancelJob(orgId, job.id);
        break;
      }

      let auditDone = false;
      let analysisDone = false;
      let pitchesDone = false;
      let leadError: string | undefined;

      // Per-lead isolation: One lead error never breaks the entire batch!
      try {
        // 1. Website Research
        try {
          await researchService.auditLeadWebsite({
            organisationId: orgId,
            leadId: lead.id,
            actorId,
          });
          auditDone = true;
        } catch (auditErr) {
          leadError = `Audit notice: ${auditErr instanceof Error ? auditErr.message : 'Audit failed'}`;
        }

        // 2. AI Analysis & Scoring
        try {
          await analysisService.analyseLead({
            organisationId: orgId,
            leadId: lead.id,
            actorId,
          });
          analysisDone = true;
        } catch (analysisErr) {
          leadError = leadError
            ? `${leadError} | Analysis notice: ${analysisErr instanceof Error ? analysisErr.message : 'Analysis failed'}`
            : `Analysis notice: ${analysisErr instanceof Error ? analysisErr.message : 'Analysis failed'}`;
        }

        // 3. AI Pitch Generation
        try {
          await pitchService.generatePitchesForLead({
            organisationId: orgId,
            leadId: lead.id,
            actorId,
            styles: ['short', 'professional', 'friendly'],
          });
          pitchesDone = true;
        } catch (pitchErr) {
          leadError = leadError
            ? `${leadError} | Pitch notice: ${pitchErr instanceof Error ? pitchErr.message : 'Pitch failed'}`
            : `Pitch notice: ${pitchErr instanceof Error ? pitchErr.message : 'Pitch failed'}`;
        }

        processedCount++;
        await jobRunner.updateProgress(orgId, job.id, processedCount, leads.length);

        leadResults.push({
          leadId: lead.id,
          businessName: lead.business_name,
          status: auditDone && analysisDone && pitchesDone ? 'success' : 'partial',
          auditDone,
          analysisDone,
          pitchesDone,
          error: leadError,
        });
      } catch (fatalLeadErr) {
        processedCount++;
        await jobRunner.updateProgress(orgId, job.id, processedCount, leads.length);
        leadResults.push({
          leadId: lead.id,
          businessName: lead.business_name,
          status: 'failed',
          auditDone,
          analysisDone,
          pitchesDone,
          error: fatalLeadErr instanceof Error ? fatalLeadErr.message : 'Failed',
        });
      }
    }

    await jobRunner.markCompleted(orgId, job.id, {
      resultsCount: leads.length,
      savedCount: processedCount,
      duplicateCount: 0,
    });

    return NextResponse.json({
      success: true,
      job_id: job.id,
      total_leads: leads.length,
      processed_count: processedCount,
      results: leadResults,
    });
  } catch (err) {
    return apiError(err instanceof Error ? err.message : 'Pipeline execution failed.', 500);
  }
}
