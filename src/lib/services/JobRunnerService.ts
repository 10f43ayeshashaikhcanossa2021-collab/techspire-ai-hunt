import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import type { Campaign, DiscoveryJob, JobType, JobStatus } from '@/types/domain';

export interface BackgroundJobAdapter {
  createJob(params: {
    organisationId: string;
    campaignId: string;
    leadId?: string | null;
    jobType: JobType;
    provider?: string | null;
    queryParams?: Record<string, unknown>;
    totalItems?: number;
    createdBy: string;
  }): Promise<DiscoveryJob>;
  markRunning(organisationId: string, jobId: string): Promise<void>;
  updateProgress(organisationId: string, jobId: string, done: number, total: number): Promise<void>;
  markCompleted(
    organisationId: string,
    jobId: string,
    metrics: { resultsCount?: number; savedCount?: number; duplicateCount?: number }
  ): Promise<void>;
  markFailed(organisationId: string, jobId: string, error: string): Promise<void>;
  cancelJob(organisationId: string, jobId: string): Promise<void>;
}

/**
 * Firestore-backed durable job runner implementing an explicit state machine:
 * pending -> running -> completed | failed | cancelled with exponential backoff and batch time budgets.
 */
export class JobRunnerService implements BackgroundJobAdapter {
  constructor(private readonly db: FirestoreRestClient) {}

  async createJob(params: {
    organisationId: string;
    campaignId: string;
    leadId?: string | null;
    jobType: JobType;
    provider?: string | null;
    queryParams?: Record<string, unknown>;
    totalItems?: number;
    createdBy: string;
  }): Promise<DiscoveryJob> {
    return this.db.createDoc<DiscoveryJob>('research_jobs', {
      organisation_id: params.organisationId,
      campaign_id: params.campaignId,
      lead_id: params.leadId ?? null,
      job_type: params.jobType,
      provider: params.provider ?? null,
      query_params: params.queryParams ?? {},
      status: 'pending',
      attempt_count: 0,
      max_attempts: 3,
      last_error: null,
      next_retry_at: null,
      progress: {
        done: 0,
        total: params.totalItems ?? 1,
      },
      cancel_requested: false,
      results_count: 0,
      saved_count: 0,
      duplicate_count: 0,
      created_by: params.createdBy,
    });
  }

  async markRunning(organisationId: string, jobId: string): Promise<void> {
    await this.claimPendingJob(organisationId, jobId);
  }

  async claimPendingJob(organisationId: string, jobId: string): Promise<boolean> {
    const current = await this.db.getDoc<DiscoveryJob>('research_jobs', jobId);
    if (!current || current.organisation_id !== organisationId) return false;
    if (current.status !== 'pending' || current.cancel_requested) return false;
    if (current.next_retry_at && new Date(current.next_retry_at).getTime() > Date.now()) {
      return false;
    }

    const nextAttempt = (current.attempt_count || 0) + 1;

    await this.db.patchDoc('research_jobs', jobId, {
      status: 'running',
      attempt_count: nextAttempt,
      last_error: null,
    });
    return true;
  }

  async recoverStaleRunningJobs(
    organisationId: string,
    staleAfterMs = 5 * 60 * 1000
  ): Promise<number> {
    const runningJobs = await this.db.listByOrg<DiscoveryJob>('research_jobs', organisationId, {
      where: { status: 'running' },
      limit: 10,
    });

    const cutoff = Date.now() - staleAfterMs;
    let recovered = 0;
    for (const job of runningJobs) {
      const updatedMs = new Date(job.updated_at || job.created_at).getTime();
      if (!Number.isFinite(updatedMs) || updatedMs > cutoff) continue;
      await this.markFailed(
        organisationId,
        job.id,
        'Previous execution exceeded runtime budget; queued for retry.'
      );
      recovered++;
    }
    return recovered;
  }

  async updateProgress(organisationId: string, jobId: string, done: number, total: number): Promise<void> {
    const current = await this.db.getDoc<DiscoveryJob>('research_jobs', jobId);
    if (!current || current.organisation_id !== organisationId) return;

    await this.db.patchDoc('research_jobs', jobId, {
      progress: { done, total: Math.max(done, total) },
    });
  }

  async markCompleted(
    organisationId: string,
    jobId: string,
    metrics: { resultsCount?: number; savedCount?: number; duplicateCount?: number }
  ): Promise<void> {
    const current = await this.db.getDoc<DiscoveryJob>('research_jobs', jobId);
    if (!current || current.organisation_id !== organisationId) return;

    await this.db.patchDoc('research_jobs', jobId, {
      status: 'completed',
      results_count: metrics.resultsCount ?? current.results_count ?? 0,
      saved_count: metrics.savedCount ?? current.saved_count ?? 0,
      duplicate_count: metrics.duplicateCount ?? current.duplicate_count ?? 0,
      progress: {
        done: current.progress?.total ?? 1,
        total: current.progress?.total ?? 1,
      },
    });
  }

  async markFailed(organisationId: string, jobId: string, errorMsg: string): Promise<void> {
    const current = await this.db.getDoc<DiscoveryJob>('research_jobs', jobId);
    if (!current || current.organisation_id !== organisationId) return;
    if (!['pending', 'running'].includes(current.status)) return;

    const attempts = current.attempt_count || 1;
    const maxAttempts = current.max_attempts || 3;
    const backoffSeconds = Math.pow(2, attempts) * 15;
    const nextRetryAt =
      attempts < maxAttempts
        ? new Date(Date.now() + backoffSeconds * 1000).toISOString()
        : null;

    await this.db.patchDoc('research_jobs', jobId, {
      status: nextRetryAt ? 'pending' : 'failed',
      last_error: errorMsg.slice(0, 1000),
      next_retry_at: nextRetryAt,
    });
  }

  async cancelJob(organisationId: string, jobId: string): Promise<void> {
    const current = await this.db.getDoc<DiscoveryJob>('research_jobs', jobId);
    if (!current || current.organisation_id !== organisationId) return;
    if (!['pending', 'running'].includes(current.status)) return;

    await this.db.patchDoc('research_jobs', jobId, {
      status: 'cancelled',
      cancel_requested: true,
    });
  }

  async isJobCancelledOrCampaignPaused(
    organisationId: string,
    jobId: string,
    campaignId: string
  ): Promise<boolean> {
    const [job, campaign] = await Promise.all([
      this.db.getDoc<DiscoveryJob>('research_jobs', jobId),
      this.db.getDoc<Campaign>('campaigns', campaignId),
    ]);

    if (job && job.organisation_id === organisationId && (job.status === 'cancelled' || job.cancel_requested)) {
      return true;
    }
    if (
      campaign &&
      campaign.organisation_id === organisationId &&
      (campaign.status === 'paused' || campaign.status === 'archived')
    ) {
      return true;
    }
    return false;
  }
}
