import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import { GeminiAnalysisService } from '@/lib/services/GeminiAnalysisService';
import { JobRunnerService } from '@/lib/services/JobRunnerService';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { WebsiteResearchService } from '@/lib/services/WebsiteResearchService';
import type { Campaign, Lead } from '@/types/domain';

export interface PipelineLeadResult {
  leadId: string;
  businessName: string;
  status: 'success' | 'partial' | 'failed';
  auditDone: boolean;
  analysisDone: boolean;
  pitchesDone: boolean;
  error?: string;
}

export interface PipelineBatchResult {
  jobId: string;
  totalLeads: number;
  processedCount: number;
  remainingCount: number;
  continuationJobId: string | null;
  cancelled: boolean;
  results: PipelineLeadResult[];
}

export class PipelineService {
  constructor(private readonly db: FirestoreRestClient) {}

  async runBatch(params: {
    organisationId: string;
    campaign: Campaign;
    actorId: string;
    existingJobId?: string;
    leadIds?: string[];
    timeBudgetMs?: number;
  }): Promise<PipelineBatchResult> {
    const {
      organisationId,
      campaign,
      actorId,
      existingJobId,
      leadIds,
      timeBudgetMs = 45_000,
    } = params;

    const allCampaignLeads = await this.db.listByOrg<Lead>('leads', organisationId, {
      where: { campaign_id: campaign.id },
    });

    const targetLeads =
      leadIds && leadIds.length > 0
        ? allCampaignLeads.filter((l) => leadIds.includes(l.id))
        : allCampaignLeads.slice(0, 20);

    if (targetLeads.length === 0) {
      throw new Error('No leads found in this campaign. Discover or import leads first.');
    }

    const jobRunner = new JobRunnerService(this.db);
    const researchService = new WebsiteResearchService(this.db);
    const analysisService = new GeminiAnalysisService(this.db);
    const pitchService = new PitchGenerationService(this.db);

    const jobId =
      existingJobId ||
      (
        await jobRunner.createJob({
          organisationId,
          campaignId: campaign.id,
          jobType: 'website_research',
          provider: 'pipeline',
          queryParams: {
            pipeline: true,
            leadCount: targetLeads.length,
            leadIds: targetLeads.map((l) => l.id),
          },
          totalItems: targetLeads.length,
          createdBy: actorId,
        })
      ).id;

    if (!existingJobId) {
      await jobRunner.markRunning(organisationId, jobId);
    }

    const results: PipelineLeadResult[] = [];
    const startedAt = Date.now();
    let processedCount = 0;
    let cancelled = false;
    let continuationJobId: string | null = null;
    let remainingCount = 0;

    for (let idx = 0; idx < targetLeads.length; idx++) {
      const lead = targetLeads[idx];

      if (await jobRunner.isJobCancelledOrCampaignPaused(organisationId, jobId, campaign.id)) {
        await jobRunner.cancelJob(organisationId, jobId);
        cancelled = true;
        remainingCount = targetLeads.length - idx;
        break;
      }

      if (idx > 0 && Date.now() - startedAt >= timeBudgetMs) {
        const remainingIds = targetLeads.slice(idx).map((l) => l.id);
        remainingCount = remainingIds.length;
        const contJob = await jobRunner.createJob({
          organisationId,
          campaignId: campaign.id,
          jobType: 'website_research',
          provider: 'pipeline',
          queryParams: {
            pipeline: true,
            leadCount: remainingIds.length,
            leadIds: remainingIds,
          },
          totalItems: remainingIds.length,
          createdBy: actorId,
        });
        continuationJobId = contJob.id;
        break;
      }

      let auditDone = false;
      let analysisDone = false;
      let pitchesDone = false;
      let leadError: string | undefined;

      try {
        try {
          await researchService.auditLeadWebsite({
            organisationId,
            leadId: lead.id,
            actorId,
          });
          auditDone = true;
        } catch (auditErr) {
          leadError = `Audit notice: ${auditErr instanceof Error ? auditErr.message : 'Audit failed'}`;
        }

        try {
          await analysisService.analyseLead({
            organisationId,
            leadId: lead.id,
            actorId,
          });
          analysisDone = true;
        } catch (analysisErr) {
          leadError = leadError
            ? `${leadError} | Analysis notice: ${analysisErr instanceof Error ? analysisErr.message : 'Analysis failed'}`
            : `Analysis notice: ${analysisErr instanceof Error ? analysisErr.message : 'Analysis failed'}`;
        }

        try {
          await pitchService.generatePitchesForLead({
            organisationId,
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
        await jobRunner.updateProgress(organisationId, jobId, processedCount, targetLeads.length);

        results.push({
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
        await jobRunner.updateProgress(organisationId, jobId, processedCount, targetLeads.length);
        results.push({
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

    if (!cancelled) {
      await jobRunner.markCompleted(organisationId, jobId, {
        resultsCount: targetLeads.length,
        savedCount: processedCount,
        duplicateCount: 0,
      });
    }

    return {
      jobId,
      totalLeads: targetLeads.length,
      processedCount,
      remainingCount,
      continuationJobId,
      cancelled,
      results,
    };
  }
}
