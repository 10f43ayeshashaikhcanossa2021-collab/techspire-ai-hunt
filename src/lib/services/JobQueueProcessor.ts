import type { ServerAuthContext } from '@/lib/firebase/server';
import { DiscoveryService } from '@/lib/services/DiscoveryService';
import { GeminiAnalysisService } from '@/lib/services/GeminiAnalysisService';
import { JobRunnerService } from '@/lib/services/JobRunnerService';
import { PipelineService } from '@/lib/services/PipelineService';
import { PitchGenerationService } from '@/lib/services/PitchGenerationService';
import { WebsiteResearchService } from '@/lib/services/WebsiteResearchService';
import type { Campaign, DiscoveryJob, PitchStyle } from '@/types/domain';

export interface JobTickResult {
  processed: Array<{ id: string; status: string; error?: string }>;
  skippedBackoffCount: number;
  recoveredStaleCount: number;
}

export async function processOrgPendingJobs(
  auth: ServerAuthContext
): Promise<JobTickResult> {
  const db = auth.db;
  const orgId = auth.organisationId;
  const actorId = auth.user.id;
  const runner = new JobRunnerService(db);

  const recoveredStaleCount = await runner.recoverStaleRunningJobs(orgId).catch(() => 0);

  const allPendingJobs = await db.listByOrg<DiscoveryJob>('research_jobs', orgId, {
    where: { status: 'pending' },
    orderBy: { field: 'created_at', direction: 'asc' },
  });

  const now = Date.now();
  const readyJobs: DiscoveryJob[] = [];
  let skippedBackoffCount = 0;

  for (const job of allPendingJobs) {
    if (job.next_retry_at && new Date(job.next_retry_at).getTime() > now) {
      skippedBackoffCount++;
      continue;
    }
    if (readyJobs.length < 5) {
      readyJobs.push(job);
    }
  }

  const processed: Array<{ id: string; status: string; error?: string }> = [];
  const startedAt = Date.now();

  for (const job of readyJobs) {
    if (Date.now() - startedAt > 45_000) {
      break;
    }

    const isPausedOrCancelled = await runner.isJobCancelledOrCampaignPaused(
      orgId,
      job.id,
      job.campaign_id
    );
    if (isPausedOrCancelled) {
      await runner.cancelJob(orgId, job.id);
      processed.push({ id: job.id, status: 'cancelled' });
      continue;
    }

    const claimed = await runner.claimPendingJob(orgId, job.id);
    if (!claimed) {
      continue;
    }

    try {
      const qp = (job.query_params || {}) as Record<string, unknown>;

      if (qp.pipeline === true) {
        const campaign = await db.getDoc<Campaign>('campaigns', job.campaign_id);
        if (!campaign || campaign.organisation_id !== orgId) {
          throw new Error('Parent campaign not found.');
        }
        const leadIds = Array.isArray(qp.leadIds)
          ? qp.leadIds.filter((v): v is string => typeof v === 'string')
          : undefined;
        const pipeline = new PipelineService(db);
        const batch = await pipeline.runBatch({
          organisationId: orgId,
          campaign,
          actorId,
          existingJobId: job.id,
          leadIds,
          timeBudgetMs: Math.max(10_000, 45_000 - (Date.now() - startedAt)),
        });
        processed.push({
          id: job.id,
          status: batch.cancelled ? 'cancelled' : 'completed',
        });
      } else if (job.job_type === 'discovery' || !job.job_type) {
        if (job.provider && job.provider !== 'overpass') {
          throw new Error(`Unsupported background discovery provider "${job.provider}".`);
        }
        const discovery = new DiscoveryService(db);
        await discovery.runOverpassDiscovery({
          organisationId: orgId,
          campaignId: job.campaign_id,
          actorId,
          locationOverride: typeof qp.location === 'string' ? qp.location : undefined,
          categoryOverride: typeof qp.category === 'string' ? qp.category : undefined,
          keywordsOverride: typeof qp.keywords === 'string' ? qp.keywords : undefined,
          maxRecordsOverride:
            typeof qp.maxRecords === 'number' ? qp.maxRecords : undefined,
          existingJobId: job.id,
        });
        processed.push({ id: job.id, status: 'completed' });
      } else if (job.job_type === 'website_research') {
        if (!job.lead_id) {
          throw new Error('website_research job is missing lead_id.');
        }
        const research = new WebsiteResearchService(db);
        await research.auditLeadWebsite({
          organisationId: orgId,
          leadId: job.lead_id,
          actorId,
        });
        await runner.markCompleted(orgId, job.id, {
          resultsCount: 1,
          savedCount: 1,
          duplicateCount: 0,
        });
        processed.push({ id: job.id, status: 'completed' });
      } else if (job.job_type === 'ai_analysis') {
        if (!job.lead_id) {
          throw new Error('ai_analysis job is missing lead_id.');
        }
        const analysis = new GeminiAnalysisService(db);
        await analysis.analyseLead({
          organisationId: orgId,
          leadId: job.lead_id,
          actorId,
        });
        await runner.markCompleted(orgId, job.id, {
          resultsCount: 1,
          savedCount: 1,
          duplicateCount: 0,
        });
        processed.push({ id: job.id, status: 'completed' });
      } else if (job.job_type === 'pitch_generation') {
        if (!job.lead_id) {
          throw new Error('pitch_generation job is missing lead_id.');
        }
        const styles = Array.isArray(qp.styles)
          ? (qp.styles.filter((s) =>
              s === 'short' || s === 'professional' || s === 'friendly'
            ) as PitchStyle[])
          : undefined;
        const pitchSvc = new PitchGenerationService(db);
        const pitches = await pitchSvc.generatePitchesForLead({
          organisationId: orgId,
          leadId: job.lead_id,
          actorId,
          styles,
        });
        await runner.markCompleted(orgId, job.id, {
          resultsCount: pitches.length,
          savedCount: pitches.length,
          duplicateCount: 0,
        });
        processed.push({ id: job.id, status: 'completed' });
      } else {
        throw new Error(`Unknown job_type "${String(job.job_type)}".`);
      }
    } catch (jobErr) {
      const errorMsg = jobErr instanceof Error ? jobErr.message : 'Job execution failed.';
      if (!errorMsg.includes('cancelled')) {
        await runner.markFailed(orgId, job.id, errorMsg);
      }
      processed.push({
        id: job.id,
        status: errorMsg.includes('cancelled') ? 'cancelled' : 'failed',
        error: errorMsg,
      });
    }
  }

  return { processed, skippedBackoffCount, recoveredStaleCount };
}
